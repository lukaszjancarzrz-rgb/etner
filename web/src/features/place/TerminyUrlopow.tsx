import { cn } from '../../core/ui/cn.js';
import { SectionTitle } from '../../core/ui/bits.js';
import { fmtDni } from '../zlecenia/jobs.js';
import { okres } from './fmt.js';
import type { Nieobecnosc, Przygotowane } from './model.js';

const RODZAJ: Partial<Record<Nieobecnosc, string>> = { naZadanie: 'na żądanie', okolicznosciowy: 'okolicznościowy', bezplatny: 'bezpłatny' };

/** Kto kiedy miał urlop: terminy z harmonogramu przy każdej osobie, wykorzystane i zaplanowane. */
export function TerminyUrlopow({ P, rok }: { P: Przygotowane; rok: string }) {
  const terminyRoku = P.terminyUrlopow(rok);
  // osoby z limitem urlopu oraz każdy, kto miał urlop (też bez danych w Płacach)
  const osoby = [...P.urlopyRoku(rok).values()].map((u) => ({ u, nazwa: P.nazwa(u.personId), terminy: terminyRoku.get(u.personId) ?? [] })).filter((o) => o.u.limit > 0 || o.terminy.length);
  return (
    <section className="grid gap-2" aria-label="Terminy urlopów">
      <SectionTitle>Terminy urlopów {rok}</SectionTitle>
      <p className="text-sm text-ink-2">{osoby.length ? 'Przerywana ramka = urlop dopiero zaplanowany. Bez L4.' : 'Brak urlopów w harmonogramie w tym roku.'}</p>
      {osoby.length > 0 && (
        <ul className="divide-y divide-rule rounded-[4px] border border-line bg-card">
          {osoby.map(({ u, nazwa, terminy }) => {
            const plan = terminy.reduce((s, t) => s + (t.plan && (t.rodzaj === 'wypoczynkowy' || t.rodzaj === 'naZadanie') ? t.dni : 0), 0);
            return (
              <li key={u.personId} className="grid gap-2 px-4 py-3 desk:grid-cols-[17rem_minmax(0,1fr)] desk:gap-4">
                <div>
                  <h3 className="font-bold">{nazwa}</h3>
                  <p className="text-sm tabular-nums text-ink-2">Wykorzystane: {fmtDni(u.wykorzystany - plan)}{plan > 0 && `, zaplanowane: ${fmtDni(plan)}`}</p>
                </div>
                {terminy.length > 0 && (
                  <ul aria-label={`Terminy urlopów: ${nazwa}`} className="flex flex-wrap content-center gap-2">
                    {terminy.map((t) => (
                      <li key={`${t.od}|${t.rodzaj}`} className={cn('rounded-[4px] border px-2.5 py-1.5 text-sm tabular-nums', t.plan ? 'border-dashed border-ink-2' : 'border-line bg-bg/60')}>
                        <span className="font-bold whitespace-nowrap">{okres(t.od, t.do)}</span> <span className="whitespace-nowrap text-ink-2">{[fmtDni(t.dni), RODZAJ[t.rodzaj], t.plan && 'zaplanowany'].filter(Boolean).join(', ')}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
