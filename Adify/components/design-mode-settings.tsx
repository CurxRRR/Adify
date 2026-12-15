'use client';

import { SlidersHorizontal, RotateCcw } from 'lucide-react';
import { Popover, PopoverContent, PopoverDescription, PopoverTitle, PopoverTrigger } from '@/components/ui/popover';
import { availableDesignModes, designPresetOptions, resolveDesignPreset } from '@/bridge/design-modes.mjs';

export function DesignModeSettings({ mode, overrides, disabled, theme, onModeChange, onPresetChange }: {
  mode: string; overrides: DesignPresetOverrides; disabled: boolean; theme: 'dark' | 'light';
  onModeChange: (value: string) => void; onPresetChange: (value: DesignPresetOverrides) => void;
}) {
  const preset = resolveDesignPreset(mode, overrides);
  const defaults = availableDesignModes.find(item => item.id === mode);
  const customized = defaults && Object.entries(overrides).some(([key, value]) => defaults[key as keyof typeof defaults] !== value);
  const fields = { units: 'Working units', detail: 'Detail level', symmetry: 'Symmetry' };
  return <div className="flex h-6 shrink-0 items-center border border-t-0 border-[var(--line)] bg-[var(--panel)] text-[10px] text-[var(--muted-text)]">
    <label className="flex h-full min-w-0 items-center gap-2 px-2"><SlidersHorizontal className="size-3.5 shrink-0 text-[var(--signal)]" /><span className="shrink-0">Mode Settings</span>
      <select aria-label="Design mode" value={mode} disabled={disabled} onChange={event => onModeChange(event.target.value)} className="h-full min-w-0 max-w-44 bg-[var(--panel)] pr-1 text-[11px] text-[var(--signal)] outline-[var(--primary)] disabled:opacity-50"><option value="" disabled>Select Mode</option>{availableDesignModes.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select>
    </label>
    {mode === 'interface' ? <span className="border-l border-[var(--line)] px-2 text-[var(--signal)]">2D · UI Canvas</span> : <Popover>
      <PopoverTrigger disabled={!preset} aria-label="Design presets" className="flex h-full items-center gap-1.5 border-l border-[var(--line)] px-2 hover:bg-[var(--signal-soft)] disabled:opacity-40"><span>{customized ? 'Custom' : 'Presets'}</span>{preset && <span className="text-[var(--signal)]">{preset.units}</span>}</PopoverTrigger>
      <PopoverContent align="start" sideOffset={8} className={`theme-${theme} w-[340px] max-w-[calc(100vw-24px)] max-h-[75vh] overflow-y-auto rounded-none border border-[var(--line)] bg-[var(--panel)] p-4 text-[var(--text)] shadow-[var(--shadow)]`} aria-label="Design presets" data-testid="design-presets">
        <div className="flex items-center justify-between gap-2"><PopoverTitle className="text-xs text-[var(--signal)]">{preset?.label}</PopoverTitle><span className="border border-[var(--line)] px-1.5 py-0.5 text-[9px] text-[var(--soft-text)]">{customized ? 'Custom preset' : 'Default preset'}</span></div>
        <PopoverDescription className="text-[10px] leading-4 text-[var(--muted-text)]">Defaults for new requests. Explicit dimensions and instructions take priority.</PopoverDescription>
        {preset && <>
          <div className="grid grid-cols-[110px_minmax(0,1fr)] items-center gap-x-3 gap-y-2 border-y border-[var(--line)] py-3">
            {(Object.keys(fields) as (keyof typeof fields)[]).map(key => <label key={key} className="col-span-2 grid grid-cols-subgrid items-center gap-x-3 text-[10px]"><span className="text-[var(--muted-text)]">{fields[key]}</span><select aria-label={fields[key]} disabled={disabled} value={preset[key]} onChange={event => onPresetChange({ ...overrides, [key]: event.target.value })} className="h-8 min-w-0 border border-[var(--line)] bg-[var(--workspace)] px-2 text-[11px] outline-[var(--primary)] disabled:opacity-50">{designPresetOptions[key].map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>)}
          </div>
          <div className="space-y-2"><p className="text-[9px] uppercase tracking-wider text-[var(--soft-text)]">Geometry strategy</p><p className="text-xs" data-preset-geometry>{preset.geometry}</p><div className="flex flex-wrap gap-1">{preset.focus.map((item: string) => <span key={item} className="border border-[var(--signal-border)] bg-[var(--signal-soft)] px-1.5 py-1 text-[9px] text-[var(--signal)]">{item}</span>)}</div></div>
          <p className="text-[10px] leading-4 text-[var(--muted-text)]">{preset.workflow}</p>
          <button type="button" disabled={disabled || !customized} onClick={() => onPresetChange({})} className="mt-1 flex h-8 items-center justify-center gap-2 border border-[var(--line)] text-[10px] hover:bg-[var(--signal-soft)] disabled:opacity-40"><RotateCcw size={12} />Reset to defaults</button>
        </>}
      </PopoverContent>
    </Popover>}
  </div>;
}
