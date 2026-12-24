/* oxlint-disable next/no-img-element -- Local and clipboard images also render in the offline Electron shell. */
'use client';

import { useRef, useState } from 'react';
import { Blend, ImagePlus, Upload, WandSparkles } from 'lucide-react';
import {
  makePart,
  resolveParts,
  type Model,
  type Part,
  type Vec3,
} from '@/lib/primitive-model';
import {
  transferFeatures,
  type ReferenceFeatures,
  type Transfer,
} from '@/lib/primitive-reference';
import { primitiveNames as kindNames } from '@/lib/primitive-model';

type Props = {
  model: Model;
  ids: string[];
  source: ReferenceFeatures | null;
  busy: boolean;
  onFile: (file: File) => void;
  onApply: (
    model: Model,
    title: string,
    description: string,
    ids: string[],
    source: ReferenceFeatures,
  ) => Promise<boolean>;
};

export function PrimitiveReferencePanel({
  model,
  ids,
  source,
  busy,
  onFile,
  onApply,
}: Props) {
  const picker = useRef<HTMLInputElement>(null);
  const [modes, setModes] = useState<Transfer[]>(['color', 'proportion']);
  const [strength, setStrength] = useState(65);
  const [pattern, setPattern] = useState(false);
  const [error, setError] = useState('');
  const targets = model.parts.filter((p) => ids.includes(p.id));
  function apply() {
    if (!source || !targets.length) return;
    const lookup = new Map(resolveParts(model.parts).map((p) => [p.id, p]));
    const additions: Part[] = [];
    const parts = model.parts.map((p) =>
      targets.includes(p)
        ? transferFeatures(p, lookup.get(p.id)!, source, modes, strength / 100)
        : p,
    );
    const result = new Map(resolveParts(parts).map((p) => [p.id, p]));
    if (source.orientation && pattern) {
      const vertical = source.orientation === 'vertical';
      for (const target of targets) {
        const [w, h, d] = result.get(target.id)!.size;
        const n = Math.max(2, Math.round((source.repeats * strength) / 100));
        for (let i = 0; i < n; i++) {
          const step = (i + 0.5) / n - 0.5;
          const size: Vec3 = vertical
            ? [w / (n * 4), h * 0.8, d * 0.035]
            : [w * 0.8, h / (n * 4), d * 0.035];
          const position: Vec3 = vertical
            ? [step * w * 0.8, 0, d / 2]
            : [0, step * h * 0.8, d / 2];
          additions.push(
            makePart('box', {
              name: target.name + ' · 纹条 ' + (i + 1),
              size,
              position,
              color: source.color,
              relation: { type: 'attach', parentId: target.id },
            }),
          );
        }
      }
    }
    const notes = modes.map(
      (mode) =>
        ({
          color: '主色 ' + source.color,
          proportion: '轮廓宽高比 ' + source.aspect.toFixed(2),
          shape: '素体形态 ' + kindNames[source.silhouette],
        })[mode],
    );
    if (additions.length) notes.push(additions.length + ' 根纹条');
    void onApply(
      { ...model, parts: [...parts, ...additions] },
      '融合参考特征',
      '从「' +
        source.name +
        '」提取' +
        notes.join('、') +
        '，以 ' +
        strength +
        '% 融合到' +
        targets.map((p) => '「' + p.name + '」').join('、') +
        '。',
      ids,
      source,
    );
  }
  return (
    <div className="ps-reference-panel">
      <h3>参考图融合</h3>
      <p>
        选中要修改的素体，再贴入参考图。可以只借用颜色，也可以改变轮廓和比例。
      </p>
      <input
        type="file"
        accept="image/*"
        ref={picker}
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onFile(file);
          e.target.value = '';
        }}
      />
      <button
        className="ps-drop"
        onClick={() => picker.current?.click()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const file = e.dataTransfer.files[0];
          if (file) onFile(file);
        }}
      >
        {source ? (
          <img alt={source.name} src={source.thumbnail} />
        ) : (
          <ImagePlus />
        )}
        <strong>
          {busy ? '正在读取像素…' : source ? '更换参考图' : '粘贴或选择图片'}
        </strong>
        <small>{source?.name || '拖入图片或按 Ctrl / ⌘ + V'}</small>
      </button>
      {source && (
        <>
          <div className="ps-section-title">
            <WandSparkles />
            提取结果
          </div>
          {(['color', 'proportion', 'shape'] as const).map((mode) => (
            <label className="ps-check" key={mode}>
              <input
                type="checkbox"
                checked={modes.includes(mode)}
                onChange={(e) =>
                  setModes(
                    e.target.checked
                      ? [...modes, mode]
                      : modes.filter((v) => v !== mode),
                  )
                }
              />
              <span>
                {
                  { color: '主色', proportion: '宽高比', shape: '近似轮廓' }[
                    mode
                  ]
                }
              </span>
              <b>
                {mode === 'color' ? (
                  <>
                    <i style={{ background: source.color }} />
                    {source.color}
                  </>
                ) : mode === 'proportion' ? (
                  source.aspect.toFixed(2) + ' : 1'
                ) : (
                  kindNames[source.silhouette]
                )}
              </b>
            </label>
          ))}
          {source.orientation && (
            <label className="ps-check">
              <input
                type="checkbox"
                checked={pattern}
                onChange={(e) => setPattern(e.target.checked)}
              />
              重建条纹
              <b>
                {source.orientation === 'horizontal' ? '横向' : '纵向'} ×{' '}
                {source.repeats}
              </b>
            </label>
          )}
          <label className="ps-strength">
            <span>
              融合强度<b>{strength}%</b>
            </span>
            <input
              aria-label="融合强度"
              type="range"
              min="1"
              max="100"
              value={strength}
              onChange={(e) => setStrength(Number(e.target.value))}
            />
          </label>
          {modes.includes('shape') && strength < 50 && (
            <p>形态在强度达到 50% 时切换。</p>
          )}
          {error && <p role="alert">{error}</p>}
          <button
            className="ps-primary"
            disabled={
              busy ||
              !targets.length ||
              (!modes.length && !(source.orientation && pattern))
            }
            onClick={() => {
              try {
                setError('');
                apply();
              } catch (e) {
                setError(e instanceof Error ? e.message : String(e));
              }
            }}
          >
            <Blend />
            {targets.length ? '融合到选中部件' : '先选择目标部件'}
          </button>
        </>
      )}
      {!source && (
        <div className="ps-reference-note">
          <Upload />
          在本机分析像素，不上传图片。
        </div>
      )}
    </div>
  );
}
