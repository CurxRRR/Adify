import { app, BrowserWindow } from 'electron';
import path from 'node:path';

app.commandLine.appendSwitch('use-fake-device-for-media-stream');
app.commandLine.appendSwitch('use-fake-ui-for-media-stream');
app.setPath('userData', path.resolve('work/gesture-smoke-profile'));
void app.whenReady().then(async () => {
const window = new BrowserWindow({ show: false, width: 1440, height: 900, webPreferences: { contextIsolation: true, sandbox: true } });
const timeout = setTimeout(() => { console.error('Gesture smoke timed out'); app.exit(1); }, 45000);
try {
  await window.loadFile(path.resolve('dist-electron/renderer/index.html'));
  const result = await window.webContents.executeJavaScript(`(async () => {
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    const button = text => [...document.querySelectorAll('button')].find(el => el.textContent.trim() === text);
    for (let i = 0; i < 50 && !button('设置'); i++) await wait(100);
    button('设置').click(); await wait(100);
    button('手势控制').click(); await wait(150);
    button('开启摄像头').click();
    for (let i = 0; i < 300; i++) {
      await wait(100);
      const error = document.querySelector('dialog [role="alert"]');
      if (error) throw new Error(error.textContent);
      if (document.querySelector('dialog output')?.textContent.includes('请将')) break;
      if (i === 299) throw new Error('Recognizer never became ready');
    }
    await wait(1000);
    const video = document.querySelector('dialog video');
    const track = video.srcObject.getVideoTracks()[0];
    if (track.readyState !== 'live') throw new Error('Camera not live');
    button('停止摄像头').click(); await wait(100);
    if (track.readyState !== 'ended' || video.srcObject) throw new Error('Camera leaked after stop');
    button('开启摄像头').click();
    for (let i = 0; i < 100 && !video.srcObject; i++) await wait(100);
    const nextTrack = video.srcObject.getVideoTracks()[0];
    document.querySelector('[aria-label="关闭手势窗口"]').click(); await wait(150);
    if (nextTrack.readyState !== 'ended' || document.querySelector('dialog')) throw new Error('Camera leaked after close');
    return 'PASS: local worker/model load, fake camera, stop, restart and close cleanup';
  })()`);
  console.log(result); clearTimeout(timeout); app.exit(0);
} catch (error) { console.error(error); clearTimeout(timeout); app.exit(1); }
});
