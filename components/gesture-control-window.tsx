'use client';

import { useEffect, useRef, useState } from 'react';
import { Camera, Hand, X } from 'lucide-react';
import { createGestureController, emitGestureCommand, type HandSample } from '@/lib/gesture-control';

export function GestureControlWindow({ onClose, language }: { onClose: () => void; language: 'zh' | 'en' }) {
  const zh = language === 'zh';
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [enabled, setEnabled] = useState(false);
  const [status, setStatus] = useState('idle');
  const [error, setError] = useState('');
  const [sample, setSample] = useState<HandSample>();
  useEffect(() => {
    if (!enabled) return;
    let disposed = false, busy = false, ready = false;
    let stream: MediaStream | undefined, worker: Worker | undefined;
    let timer: ReturnType<typeof setInterval> | undefined;
    let startupTimer: ReturnType<typeof setTimeout> | undefined;
    let lastFrame = -1;
    const control = createGestureController();
    const release = () => {
      clearInterval(timer); clearTimeout(startupTimer); worker?.terminate(); stream?.getTracks().forEach(track => track.stop());
      if (video.current) video.current.srcObject = null;
    };
    const fail = (message: string) => {
      if (disposed) return;
      release(); setError(message); setStatus('error'); setEnabled(false);
    };
    const start = async () => {
      setStatus('loading'); setError(''); setSample(undefined);
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error(zh ? '此环境不支持摄像头，请使用桌面应用或 localhost。' : 'Use the desktop app or localhost for camera access.');
        stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' }, audio: false });
        if (disposed) { release(); return; }
        const element = video.current;
        if (!element) { release(); return; }
        element.srcObject = stream;
        await element.play();
        if (disposed) { release(); return; }
        stream.getVideoTracks()[0].onended = () => fail(zh ? '摄像头已断开，请重新开启。' : 'Camera disconnected. Please restart.');
        worker = new Worker(new URL('./gesture-worker.js', document.baseURI));
        worker.onerror = () => fail(zh ? '识别引擎加载失败，请运行 npm run gestures:prepare 后重启。' : 'Recognition failed to load. Run npm run gestures:prepare and restart.');
        worker.onmessage = event => {
          if (disposed) return;
          const data = event.data;
          if (data.type === 'error') { fail(data.message); return; }
          if (data.type === 'ready') { clearTimeout(startupTimer); ready = true; setStatus('running'); return; }
          if (data.type !== 'result') return;
          busy = false;
          if (document.hidden) { control(undefined, performance.now()); return; }
          setSample(data.sample);
          const command = control(data.sample, performance.now());
          if (command) emitGestureCommand(command);
          const ctx = canvas.current?.getContext('2d');
          if (ctx) {
            ctx.clearRect(0, 0, 640, 480);
            ctx.fillStyle = '#b5e853';
            for (const point of data.landmarks || []) {
              ctx.beginPath(); ctx.arc((1 - point.x) * 640, point.y * 480, 4, 0, Math.PI * 2); ctx.fill();
            }
          }
        };
        worker.postMessage({ type: 'init', base: new URL('./gesture-runtime/', document.baseURI).href });
        startupTimer = setTimeout(() => fail(zh ? '识别引擎启动超时，请重试。' : 'Recognizer startup timed out. Please retry.'), 30000);
        timer = setInterval(() => {
          if (disposed || busy || !ready || document.hidden || element.readyState < 2 || element.currentTime === lastFrame) return;
          busy = true; lastFrame = element.currentTime;
          void createImageBitmap(element).then(frame => {
            if (disposed) { frame.close(); return; }
            worker?.postMessage({ type: 'frame', frame, timestamp: performance.now() }, [frame]);
          }).catch(error => fail(String(error)));
        }, 80);
      } catch (error) {
        const name = error instanceof Error ? error.name : '';
        fail(name === 'NotAllowedError' ? (zh ? '摄像头权限被拒绝，请在系统或浏览器设置中允许。' : 'Camera permission denied. Allow access in system or browser settings.')
          : name === 'NotFoundError' ? (zh ? '未找到摄像头，请连接后重试。' : 'No camera found. Connect one and retry.')
          : error instanceof Error ? error.message : String(error));
      }
    };
    void start();
    return () => { disposed = true; release(); };
  }, [enabled, zh]);
  useEffect(() => {
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);
  const names: Record<string, string> = zh
    ? { Open_Palm: '张掌 · 移动旋转', Closed_Fist: '握拳 · 停止', Thumb_Up: '拇指向上 · 放大', Thumb_Down: '拇指向下 · 缩小' }
    : { Open_Palm: 'Palm · move to rotate', Closed_Fist: 'Fist · stop', Thumb_Up: 'Thumb up · zoom in', Thumb_Down: 'Thumb down · zoom out' };
  return <dialog open aria-modal="false" aria-label={zh ? '手势控制' : 'Gesture control'} className="fixed top-auto left-auto m-0 right-5 bottom-5 z-[80] w-[340px] max-w-[calc(100vw-40px)] overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--popover)] text-[var(--text)] shadow-2xl">
    <header className="flex items-center justify-between border-b border-[var(--line)] px-4 py-3">
      <span className="flex items-center gap-2 text-sm font-medium"><Hand className="size-4" />{zh ? '手势控制' : 'Gesture control'}</span>
      <button type="button" onClick={onClose} aria-label={zh ? '关闭手势窗口' : 'Close gesture window'} className="rounded p-1 hover:bg-[var(--raised)]"><X className="size-4" /></button>
    </header>
    <div className="relative aspect-[4/3] bg-black">
      <video ref={video} autoPlay muted playsInline className="size-full -scale-x-100 object-fill" />
      <canvas ref={canvas} width={640} height={480} className={`absolute inset-0 size-full ${enabled ? '' : 'hidden'}`} />
      {!enabled && <div className="absolute inset-0 flex items-center justify-center text-sm text-white/60"><Camera className="mr-2 size-5" />{zh ? '摄像头未开启' : 'Camera is off'}</div>}
    </div>
    <div className="space-y-3 p-4 text-xs">
      <output className="text-[var(--primary)]">{enabled ? status === 'loading' ? (zh ? '正在启动摄像头和识别引擎…' : 'Starting camera and recognizer…') : sample && sample.score >= 0.7 ? `${names[sample.name] || (zh ? '未绑定手势' : 'Unassigned gesture')} · ${Math.round(sample.score * 100)}%` : (zh ? '请将一只手放入画面' : 'Place one hand in view') : (zh ? '已停止' : 'Stopped')}</output>
      {error && <p role="alert" className="text-[var(--danger)]">{error}</p>}
      <p className="leading-6 text-[var(--muted-text)]">{zh ? '张掌移动：旋转　👍：放大　👎：缩小\n握拳 / 移出画面：停止。保持手势片刻后生效。' : 'Move an open palm to rotate. 👍 zooms in; 👎 zooms out. Make a fist or leave the frame to stop. Hold briefly to activate.'}</p>
      <button type="button" onClick={() => { setEnabled(value => !value); setError(''); }} className="w-full rounded-md bg-[var(--primary)] px-3 py-2 font-medium text-black">{enabled ? (zh ? '停止摄像头' : 'Stop camera') : (zh ? '开启摄像头' : 'Start camera')}</button>
      <p className="text-[10px] text-[var(--muted-text)]">{zh ? '仅控制 Adify 主预览；画面在本机处理，不录制、不上传。' : 'Controls the Adify main preview. Processed locally; never recorded or uploaded.'}</p>
    </div>
  </dialog>;
}
