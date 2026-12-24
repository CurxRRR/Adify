'use client';

import { useState } from 'react';
import { ChevronDown, ChevronUp, ExternalLink, LoaderCircle, type LucideIcon } from 'lucide-react';

export function GenerationSelector({ methods, active, disabled, language, onSelect, onLaunch, launching }: {
  methods: readonly { id: string; name: string; icon: LucideIcon }[];
  active: string; disabled: boolean; language: 'zh' | 'en'; onSelect: (id: string) => void;
  onLaunch?: (id: 'rhino' | 'blender') => void; launching: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const current = methods.find(method => method.id === active) || methods[0];
  const others = methods.filter(method => method.id !== current.id);
  const zh = language === 'zh';
  const launchId = current.id === 'blender' || current.id === 'rhino' ? current.id : undefined;
  return <div className="shrink-0 border-b border-[var(--line)]" data-testid="generation-selector">
    <button type="button" className="flex min-h-12 w-full items-center gap-2.5 bg-[var(--signal-soft)] px-3.5 text-left text-[var(--signal)] disabled:opacity-50" aria-label={zh ? '切换生成方式' : 'Switch generation method'} aria-expanded={expanded} aria-controls="other-generation-methods" disabled={disabled} onClick={() => setExpanded(value => !value)} data-active-method={current.id}>
      <current.icon size={16} /><span className="flex min-w-0 flex-1 items-baseline gap-2"><span className="text-sm font-medium">{current.name}</span><span className="text-[9px] text-[var(--muted-text)]">{zh ? '当前生成方式' : 'Current method'}</span></span>
      <span className="text-[9px] text-[var(--muted-text)]">{expanded ? zh ? '收起' : 'Less' : zh ? '切换' : 'Switch'}</span>{expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
    </button>
    {expanded && <div id="other-generation-methods" className="border-t border-[var(--line)] bg-[var(--workspace)] p-2">
      <p className="mb-2 px-1 text-[9px] text-[var(--soft-text)]">{zh ? '其他生成方式' : 'Other generation methods'}</p>
      <div className="grid grid-cols-2 gap-1">{others.map(method => <button type="button" key={method.id} disabled={disabled} onClick={() => { onSelect(method.id); setExpanded(false); }} aria-label={`${zh ? '生成方式' : 'Generation method'} ${method.name}`} className="flex h-9 min-w-0 items-center gap-2 border border-[var(--line)] bg-[var(--panel)] px-3 text-xs text-[var(--muted-text)] hover:border-[var(--signal-border)] hover:bg-[var(--signal-soft)] hover:text-[var(--signal)] disabled:opacity-50"><method.icon size={13} /><span className="truncate">{method.name}</span></button>)}</div>
      {launchId && onLaunch && <button type="button" disabled={disabled || launching} onClick={() => onLaunch(launchId)} aria-label={`${zh ? '启动' : 'Launch'} ${current.name}`} className="mt-2 flex h-8 w-full items-center justify-center gap-2 border border-[var(--line)] text-[10px] text-[var(--muted-text)] hover:text-[var(--signal)] disabled:opacity-50">{launching ? <LoaderCircle size={12} className="animate-spin" /> : <ExternalLink size={12} />}{zh ? '打开' : 'Open'} {current.name}</button>}
    </div>}
  </div>;
}
