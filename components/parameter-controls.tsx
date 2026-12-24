'use client';
import { RotateCcw, X } from 'lucide-react';
import { num } from '@/lib/design-study';
import { factorFor, unitFor, type Driver } from '@/lib/design-drivers';
import { inScope, type ParameterEdit } from '@/lib/parameter-set';

type Props = {
  drivers: Driver[];
  originals: Driver[];
  active: Driver;
  scope: string[];
  edits: ParameterEdit[];
  scale?: number;
  onActivate: (id: string) => void;
  onEdit: (d: Driver, text: string | null, factor: number) => void;
  onRemove: (e: ParameterEdit) => void;
  disabled: boolean;
};
const section = (d: Driver) => d.section ?? '基础形体';
const precise = (v: number) => Number(v.toPrecision(7));
export function ParameterControls({
  drivers,
  originals,
  active,
  scope,
  edits,
  scale,
  onActivate,
  onEdit,
  onRemove,
  disabled,
}: Props) {
  const sections = [...new Set(drivers.map(section))];
  const grouped = drivers.some((d) => d.section);
  const shown = grouped
    ? drivers.filter((d) => section(d) === section(active))
    : [active];
  const entry = (d: Driver) =>
    edits.find((e) => e.id === d.id && inScope(e.scope, scope));
  return (
    <>
      <label className="ds-field">
        主参数 · {drivers.length}
        <select
          aria-label="主参数"
          value={active.id}
          onChange={(e) => onActivate(e.target.value)}
        >
          {sections.map((s) => (
            <optgroup key={s} label={s}>
              {drivers
                .filter((d) => section(d) === s)
                .map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.label}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
      </label>
      {sections.length > 1 && (
        <fieldset className="ds-sections" aria-label="参数分组">
          {sections.map((s) => {
            const items = drivers.filter((d) => section(d) === s);
            return (
              <button
                key={s}
                type="button"
                aria-pressed={section(active) === s}
                onClick={() => onActivate(items[0].id)}
              >
                {s}
                {items.some(entry) && <i aria-label="已调整" />}
              </button>
            );
          })}
        </fieldset>
      )}
      <fieldset
        className="ds-adjustments"
        aria-label={section(active)}
        disabled={disabled}
      >
        {shown.map((d) => {
          const primary = active.id === d.id;
          const original = originals.find((x) => x.id === d.id) ?? d;
          const edit = entry(d),
            factor = factorFor(d, scale);
          const text =
            edit && edit.factor === factor
              ? edit.text
              : String(precise(d.value * factor));
          const min = d.min * factor,
            max = d.max * factor;
          const invalid =
            !text.trim() ||
            !Number.isFinite(+text) ||
            +text < min - 1e-8 ||
            +text > max + 1e-8 ||
            (!!d.repeat && !Number.isInteger(+text));
          const slider = invalid ? d.value * factor : +text;
          const progress = max > min ? (slider - min) / (max - min) : 0;
          const activate = () => onActivate(d.id);
          const description =
            d.label +
            ' · ' +
            num(min) +
            ' – ' +
            num(max) +
            ' ' +
            unitFor(d, scale) +
            ' · 原值 ' +
            num(original.value * factor);
          return (
            <div
              key={d.id}
              className="ds-adjust"
              data-driver={d.id}
              data-active={primary}
              data-modified={!!edit}
              title={description}
            >
              <div>
                <button
                  type="button"
                  className="ds-driver-name"
                  onClick={activate}
                  aria-pressed={primary}
                >
                  {d.label}
                </button>
                <input
                  type="number"
                  step={d.repeat ? (d.step ?? 1) : 'any'}
                  min={min}
                  max={max}
                  aria-label={primary ? '主参数数值' : d.label + '数值'}
                  aria-invalid={invalid}
                  value={text}
                  onFocus={activate}
                  onChange={(e) => onEdit(d, e.target.value, factor)}
                />
                <span>{unitFor(d, scale)}</span>
                <button
                  type="button"
                  className="ds-reset"
                  onClick={() => onEdit(d, null, factor)}
                  title={'还原 ' + d.label}
                  aria-label={primary ? '重置主参数' : '重置' + d.label}
                >
                  <RotateCcw />
                </button>
              </div>
              <input
                type="range"
                aria-label={primary ? '调节主参数' : '调节' + d.label}
                style={{
                  backgroundSize:
                    Math.min(100, Math.max(0, 100 * progress)) +
                    '% 3px, 100% 3px',
                }}
                min={min}
                max={max}
                step={d.repeat ? (d.step ?? 1) : 'any'}
                onFocus={activate}
                value={slider}
                onChange={(e) =>
                  onEdit(
                    d,
                    String(
                      Math.max(min, Math.min(max, precise(+e.target.value))),
                    ),
                    factor,
                  )
                }
              />
              <div className="ds-ends">
                <span>{num(min)}</span>
                <span>原值 {num(original.value * factor)}</span>
                <span>{num(max)}</span>
              </div>
            </div>
          );
        })}
      </fieldset>
      {edits.length > 0 && (
        <div className="ds-pending" aria-label="待保存参数">
          {edits.map((e, i) => (
            <button
              type="button"
              key={i}
              aria-label={'撤回' + e.label}
              title="撤回本项"
              onClick={() => onRemove(e)}
            >
              {e.label} <X />
            </button>
          ))}
        </div>
      )}
    </>
  );
}
