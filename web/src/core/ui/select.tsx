import * as S from '@radix-ui/react-select';
import { CaretDown, Check } from '@phosphor-icons/react';
import { useRef, useState } from 'react';
import { BackClose, repeatedTap } from '../back.js';
import { cn } from './cn.js';

/** `count`: czerwony znacznik z liczbą (jak w menu), też w polu po wybraniu. */
export type Option = { value: string; label: string; count?: number };

export function Select({ value, onValueChange, options, placeholder, id, className, 'aria-label': label, 'aria-describedby': describedBy, 'aria-invalid': invalid }: {
  'aria-label'?: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean; value?: string; onValueChange: (v: string) => void; options: Option[]; placeholder?: string; id?: string; className?: string;
}) {
  const [open, setOpen] = useState(false);
  const since = useRef(performance.now());
  return (
    <S.Root value={value} onValueChange={onValueChange} open={open} onOpenChange={(o) => setOpen(o && !repeatedTap(since.current))}>
      {open && <BackClose onClose={() => setOpen(false)} />}
      <S.Trigger id={id} aria-label={label} aria-describedby={describedBy} aria-invalid={invalid || undefined} className={cn('flex h-12 w-full items-center justify-between gap-2 rounded-[4px] border border-field bg-card px-3 text-left text-base hover:border-ink-2 focus:border-action focus:outline-none focus:ring-2 focus:ring-action/25 data-[placeholder]:text-ink-3 aria-invalid:border-danger', className)}>
        <S.Value placeholder={placeholder} />
        <S.Icon><CaretDown className="h-4 w-4 text-ink-2" /></S.Icon>
      </S.Trigger>
      <S.Portal>
        <S.Content position="popper" sideOffset={6} className="z-50 max-h-[min(60dvh,var(--radix-select-content-available-height))] min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-[4px] border border-line bg-card shadow-overlay">
          <S.Viewport className="p-1">
            {options.map((o) => (
              <S.Item key={o.value} value={o.value} className="flex h-11 cursor-pointer items-center justify-between gap-3 rounded-[3px] px-3 outline-none data-[highlighted]:bg-action/10 data-[state=checked]:font-semibold">
                <S.ItemText>{o.count ? <span className="inline-flex items-center gap-2">{o.label}<span aria-hidden className="min-w-[22px] rounded-[3px] bg-new px-1.5 py-0.5 text-center text-xs font-bold leading-4 tabular-nums text-white">{o.count > 99 ? '99+' : o.count}</span><span className="sr-only">: {o.count}</span></span> : o.label}</S.ItemText>
                <S.ItemIndicator><Check className="h-4 w-4 text-action" /></S.ItemIndicator>
              </S.Item>
            ))}
          </S.Viewport>
        </S.Content>
      </S.Portal>
    </S.Root>
  );
}
