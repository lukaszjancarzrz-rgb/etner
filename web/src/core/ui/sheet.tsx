import * as D from '@radix-ui/react-dialog';
import { X } from '@phosphor-icons/react';
import { useRef, type ReactNode } from 'react';
import { BackClose } from '../back.js';
import { cn } from './cn.js';

export const Dialog = D.Root;
export const DialogTrigger = D.Trigger;
export const DialogClose = D.Close;

/** Okno: na telefonie arkusz od dołu, na komputerze wyśrodkowane. */
export function Sheet({ title, description, children, className }: { title: string; description?: string; children: ReactNode; className?: string }) {
  const x = useRef<HTMLButtonElement>(null);
  return (
    <D.Portal>
      <D.Overlay className="fixed inset-0 z-40 bg-[#0a2240]/50" />
      <D.Content
        className={cn(
          'fixed inset-x-0 bottom-0 z-50 max-h-[92dvh] overflow-y-auto rounded-t-[6px] border border-line bg-card p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-overlay',
          'desk:inset-auto desk:top-1/2 desk:left-1/2 desk:w-[min(36rem,92vw)] desk:-translate-x-1/2 desk:-translate-y-1/2 desk:rounded-[6px]',
          className,
        )}
      >
        <BackClose onClose={() => x.current?.click()} />
        <div className="mb-4 flex items-start justify-between gap-4">
          <div>
            <D.Title className="text-xl font-extrabold desk:text-[1.5rem]">{title}</D.Title>
            {description ? <D.Description className="mt-1 text-sm text-ink-2">{description}</D.Description> : <D.Description className="sr-only">{title}</D.Description>}
          </div>
          <D.Close ref={x} className="grid h-11 w-11 place-items-center -mt-2 -mr-2 rounded-[4px] text-ink-2 hover:bg-ink/6 hover:text-ink" aria-label="Zamknij"><X className="h-5 w-5" /></D.Close>
        </div>
        {children}
      </D.Content>
    </D.Portal>
  );
}
