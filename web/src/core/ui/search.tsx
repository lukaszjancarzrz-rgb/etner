import { MagnifyingGlass, X } from '@phosphor-icons/react';
import { startTransition, useState } from 'react';
import { Input } from './input.js';

/** Wpisana litera widać od razu, a filtrowanie długiej listy idzie w tle (następna litera je przerywa). Tekst zmienia tylko użytkownik: `value` = początkowy. */
function useSzukany(value: string, onChange: (v: string) => void): [string, (v: string) => void] {
  const [v, setV] = useState(value);
  return [v, (x) => { setV(x); startTransition(() => onChange(x)); }];
}

/** Samo pole szukania (ikonę i etykietę daje ekran: Zlecenia, Leady, Klienci). */
export function SearchInput({ value, onChange, placeholder, className }: { value: string; onChange: (v: string) => void; placeholder: string; className?: string }) {
  const [v, set] = useSzukany(value, onChange);
  return <Input type="search" value={v} onChange={(e) => set(e.target.value)} placeholder={placeholder} className={className} />;
}

/** Pole wyszukiwania z ikoną i czyszczeniem (Narzędzia, Rzeczy nietypowe). */
export function Search({ value, onChange, label, placeholder }: { value: string; onChange: (v: string) => void; label: string; placeholder: string }) {
  const [v, set] = useSzukany(value, onChange);
  return (
    <div className="relative">
      <MagnifyingGlass className="pointer-events-none absolute top-1/2 left-3 h-5 w-5 -translate-y-1/2 text-ink-2" aria-hidden />
      <Input type="search" aria-label={label} value={v} onChange={(e) => set(e.target.value)} placeholder={placeholder} className="pr-12 pl-10 [&::-webkit-search-cancel-button]:hidden" />
      {v && <button type="button" onClick={() => set('')} aria-label="Wyczyść wyszukiwanie" className="absolute top-1/2 right-1 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-[4px] text-ink-2 hover:bg-ink/6"><X className="h-5 w-5" /></button>}
    </div>
  );
}
