import { ArrowCounterClockwise, Clock } from '@phosphor-icons/react';
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FocusEvent } from 'react';
import { api } from '../../core/api.js';
import { fmtWhen } from '../../core/data.js';
import { Empty, SectionTitle } from '../../core/ui/bits.js';
import { Button } from '../../core/ui/button.js';
import { cn } from '../../core/ui/cn.js';
import { Input } from '../../core/ui/input.js';
import { toast } from '../../core/ui/toast.js';
import { parseZl } from '../leady/model.js';
import { useDane } from './dane.js';
import { kw, lb, MIES, MIES_PELNE, parseH, poprzedniMiesiac, zlText } from './fmt.js';
import { useDesk } from '../../core/layout/status.js';
import { Select } from '../../core/ui/select.js';
import { fmtMinuty } from '@etner/shared';
import { MIESIACE, minutyCzasu, przygotuj } from './model.js';
import { zapiszZCofnij, type Zmiana } from './zapis.js';

type PoleProps = { value: string; szkic?: string; setSzkic: (t?: string) => void; label: string; hi?: boolean };
const wartosc = ({ value, szkic, setSzkic }: PoleProps) => ({ value: szkic ?? value, onChange: (e: ChangeEvent<HTMLInputElement>) => setSzkic(e.target.value === value ? undefined : e.target.value), onFocus: (e: FocusEvent<HTMLInputElement>) => e.currentTarget.select() });
const ZMIENIONE = 'border-2 border-new bg-new/10 font-bold';

/** Komputer: pole w komórce tabeli; zmiana czeka na „Zapisz” w pasku. Enter przechodzi do osoby poniżej, Esc cofa zmianę w polu. */
function Komorka({ pos, ...p }: PoleProps & { pos: string }) {
  return (
    <Input aria-label={p.label} data-g={pos} inputMode="decimal" {...wartosc(p)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') return p.setSzkic(undefined);
        if (e.key !== 'Enter') return;
        e.preventDefault();
        const [r, c] = pos.split('-').map(Number) as [number, number];
        const next = e.currentTarget.closest('table')?.querySelector<HTMLInputElement>(`[data-g="${r + 1}-${c}"]`);
        if (next) next.focus(); else e.currentTarget.blur();
      }}
      className={cn('h-11 w-[4.75rem] px-2 text-right text-sm desk:h-8', p.hi && 'border-action bg-action/8 font-bold', p.szkic !== undefined && ZMIENIONE)} />
  );
}

/** Telefon: pole z „Zapisz” / „Anuluj” pod spodem, gdy jest niezapisana zmiana. */
function PoleZapis({ onZapisz, ...p }: PoleProps & { onZapisz: () => void }) {
  const zmienione = p.szkic !== undefined;
  return (
    <>
      <Input aria-label={p.label} inputMode="decimal" {...wartosc(p)} onKeyDown={(e) => { if (e.key === 'Enter' && zmienione) { e.preventDefault(); onZapisz(); } }}
        className={cn('h-12 w-full px-3 text-right text-base', p.hi && 'border-action bg-action/8 font-bold', zmienione && ZMIENIONE)} />
      {zmienione && (
        <div role="group" aria-label={`Niezapisana zmiana: ${p.label}`} className="col-span-full flex flex-wrap items-center justify-end gap-2">
          <span className="mr-auto text-sm text-ink-2">Niezapisane · było: <b className="text-ink">{p.value || 'puste'}</b></span>
          <Button variant="secondary" size="sm" className="h-11" onClick={() => p.setSzkic(undefined)}>Anuluj</Button>
          <Button size="sm" className="h-11" onClick={onZapisz}>Zapisz</Button>
        </div>
      )}
    </>
  );
}

/** Wcześniejsze godziny z dziennika zmian; „Wstaw” wpisuje je do pola (do potwierdzenia). */
function Poprzednie({ personId, miesiac, nazwa, onPick }: { personId: string; miesiac: string; nazwa: string; onPick: (t: string) => void }) {
  const [lista, setLista] = useState<{ at: string; godziny: number }[] | null>(null);
  const pokaz = () => { if (lista) return setLista(null); api<{ at: string; godziny: number }[]>(`/api/payroll/months/${personId}/${miesiac}/historia`).then(setLista, (e: Error) => toast('Nie pobrano historii', { body: e.message, tone: 'error' })); };
  return (
    <div className="text-sm">
      <button type="button" onClick={pokaz} aria-expanded={!!lista} aria-label={`Poprzednie godziny: ${nazwa}`} className="min-h-11 font-semibold text-action">{lista ? 'Ukryj poprzednie godziny' : 'Poprzednie godziny'}</button>
      {lista && (lista.length ? (
        <ul className="grid gap-1">{lista.map((h) => {
          const t = String(h.godziny).replace('.', ',');
          return <li key={h.at} className="flex items-center justify-between gap-2"><span><b>{t} h</b> <span className="text-ink-2">do {fmtWhen(h.at)}</span></span>
            <Button variant="secondary" size="sm" className="h-11" aria-label={`Wstaw poprzednie godziny ${t}: ${nazwa}`} onClick={() => { onPick(t); setLista(null); }}>Wstaw</Button></li>;
        })}</ul>
      ) : <p className="text-ink-2">Brak wcześniejszych wartości w tym miesiącu.</p>)}
    </div>
  );
}

const th = 'px-1.5 py-2 text-right font-cond font-semibold text-ink-2';

/** Godziny do wypłaty (wpisywane ręcznie raz w miesiącu) i koszt umowy: obliczony, z możliwością nadpisania w miesiącu. */
export function Godziny({ rok }: { rok: string }) {
  const d = useDane();
  const P = useMemo(() => przygotuj(d), [d]);
  const czasMin = useMemo(() => minutyCzasu(d.czas), [d.czas]);
  /** Godziny z Czasomierza (C6): tylko podpowiedź, wstawienie przyciskiem. */
  const zCzasu = (id: string, m: string) => czasMin.get(`${id}|${m}`) ?? 0;
  const czasH = (id: string, m: string) => String(Math.round(zCzasu(id, m) / 60 * 100) / 100).replace('.', ',');
  // niezapisane zmiany (tekst z pól), klucz `osoba|RRRR-MM|h` (godziny) albo `…|k` (koszt umowy); zostają przy zmianie miesiąca i roku
  const [szkice, setSzkice] = useState<Record<string, string>>({});
  const bez = (s: Record<string, string>, klucze: string[]) => Object.fromEntries(Object.entries(s).filter(([k]) => !klucze.includes(k)));
  const setSzkic = (k: string, t?: string) => setSzkice((s) => (t === undefined ? bez(s, [k]) : { ...s, [k]: t }));
  const pole = (k: string) => ({ value: zapisane(k), szkic: szkice[k], setSzkic: (t?: string) => setSzkic(k, t) });
  const czesci = (k: string) => k.split('|') as [string, string, 'h' | 'k'];
  /** Tekst zapisanej wartości pola. */
  const zapisane = (k: string) => { const [id, m, co] = czesci(k), h = P.mies.get(`${id}|${m}`)?.godziny; return co === 'k' ? zlText(P.kosztUmowy(id, m)) : h != null ? String(h).replace('.', ',') : ''; };
  const opis = (k: string) => { const [id, m, co] = czesci(k); return `${P.nazwa(id)}, ${MIES_PELNE[Number(m.slice(5)) - 1]!.toLowerCase()} ${m.slice(0, 4)}${co === 'k' ? ', koszt umowy (zł)' : ''}: ${zapisane(k) || 'puste'} → ${szkice[k]?.trim() || (co === 'k' ? 'obliczony' : 'puste')}`; };
  const doZapisu = Object.keys(szkice);
  /** Zapis potwierdzonych pól; błędna wartość w którymkolwiek = nic się nie zapisuje. */
  const zapisz = (klucze: string[]) => {
    const zmiany = new Map<string, Zmiana>();
    for (const k of klucze) {
      const [id, m, co] = czesci(k), t = szkice[k]!;
      const patch: Zmiana['patch'] = {};
      if (co === 'h') {
        const h = parseH(t);
        if (h === 'error') return toast(`Nie zapisano: ${P.nazwa(id)}`, { body: 'Wpisz godziny, np. 168 albo 160,5 (do 744)', tone: 'error' });
        patch.godziny = h;
      } else {
        const z = t.trim() ? parseZl(t) : { gr: null };
        if ('error' in z) return toast(`Nie zapisano: ${P.nazwa(id)}`, { body: z.error, tone: 'error' });
        if (P.mies.get(`${id}|${m}`)?.kosztUmowyGr == null && z.gr === P.kosztUmowy(id, m)) continue; // ta sama kwota inaczej zapisana – bez zamrażania
        patch.kosztUmowyGr = z.gr;
      }
      const w = `${id}|${m}`;
      zmiany.set(w, { personId: id, miesiac: m, patch: { ...zmiany.get(w)?.patch, ...patch } });
    }
    if (zmiany.size) zapiszZCofnij([...zmiany.values()], klucze.length === 1 ? opis(klucze[0]!) : `Zmienionych pól: ${klucze.length}`);
    setSzkice((s) => bez(s, klucze));
  };
  const obliczony = (id: string, m: string) => { setSzkic(`${id}|${m}|k`); zapiszZCofnij([{ personId: id, miesiac: m, patch: { kosztUmowyGr: null } }], `${P.nazwa(id)}: przywrócono obliczony koszt umowy`); };
  const niezapisane = useRef(false);
  niezapisane.current = doZapisu.length > 0;
  useEffect(() => () => { if (niezapisane.current) toast('Godziny niezapisane', { body: 'Zmiany bez „Zapisz” zostały pominięte.', tone: 'error' }); }, []);
  const desk = useDesk();
  const u = P.urlopyRoku(rok);
  const [mi, setMi] = useState(() => { const p = poprzedniMiesiac(d.dzis); return p.startsWith(rok) ? Number(p.slice(5)) - 1 : 0; });
  if (!P.lista.length) return <Empty title="Brak pracowników w Płacach" hint="Dodaj dane umowy w zakładce Pracownicy." icon={Clock} />;
  // telefon: jeden miesiąc naraz, karta na osobę z dużymi polami (tabela 12 miesięcy nie mieści się na ekranie)
  if (!desk) {
    const mm = `${rok}-${MIESIACE[mi]}`;
    const m = P.mies;
    return (
      <section className="grid gap-3" aria-label="Godziny">
        <div className="w-52"><Select aria-label="Miesiąc" value={String(mi)} onValueChange={(v) => setMi(Number(v))} options={MIES_PELNE.map((n, i) => ({ value: String(i), label: n }))} /></div>
        <p className="text-sm text-ink-2">Wpisz godziny do wypłaty i naciśnij „Zapisz”. Koszt umowy liczy się sam; wpisz kwotę tylko, gdy w tym miesiącu była inna.</p>
        <ul className="grid gap-2">
          {P.lista.map((o) => {
            const id = o.personId as string, rec = m.get(`${id}|${mm}`), nad = rec?.kosztUmowyGr != null, dni = u.get(id)?.dniPracy[mi] ?? 0;
            return (
              <li key={id} className="grid gap-2 rounded-[4px] border border-line bg-card p-4">
                <p className="flex items-baseline justify-between gap-2"><span className="font-bold">{P.nazwa(id)}</span><span className="text-sm text-ink-2">{dni ? `${lb(dni)} dni w harmonogramie` : 'brak dni w harmonogramie'}</span></p>
                <div className="grid grid-cols-[minmax(0,1fr)_8rem] items-center gap-3"><span aria-hidden>Godziny</span>
                  <PoleZapis {...pole(`${id}|${mm}|h`)} label={`Godziny ${P.nazwa(id)}, ${MIES_PELNE[mi]} ${rok}`} onZapisz={() => zapisz([`${id}|${mm}|h`])} /></div>
                {zCzasu(id, mm) > 0 && <p className="flex items-center justify-between gap-2 text-sm text-ink-2"><span>Czasomierz: <b className="text-ink">{fmtMinuty(zCzasu(id, mm))}</b></span>
                  <Button variant="secondary" size="sm" onClick={() => setSzkic(`${id}|${mm}|h`, czasH(id, mm))} aria-label={`Wstaw godziny z czasomierza: ${P.nazwa(id)}, ${MIES_PELNE[mi]} ${rok}`}>Wstaw</Button></p>}
                <Poprzednie key={mm} personId={id} miesiac={mm} nazwa={P.nazwa(id)} onPick={(t) => setSzkic(`${id}|${mm}|h`, t)} />
                <div className="grid grid-cols-[minmax(0,1fr)_auto_8rem] items-center gap-2"><span>Koszt umowy (zł)</span>
                  {nad ? <Button variant="ghost" size="sm" aria-label={`Przywróć obliczony koszt umowy: ${P.nazwa(id)}`} className="h-11 w-11 px-0" onClick={() => obliczony(id, mm)}><ArrowCounterClockwise className="h-5 w-5" /></Button> : <span />}
                  <PoleZapis {...pole(`${id}|${mm}|k`)} hi={nad} label={`Koszt umowy ${P.nazwa(id)}, ${MIES_PELNE[mi]} ${rok}`} onZapisz={() => zapisz([`${id}|${mm}|k`])} /></div>
              </li>
            );
          })}
        </ul>
        <p className="rounded-[4px] border border-ink bg-bg/60 p-4 font-bold tabular-nums">Razem w {MIES_PELNE[mi]!.toLowerCase()}: {lb(P.lista.reduce((s, o) => s + Number(m.get(`${o.personId}|${mm}`)?.godziny ?? 0), 0))} h</p>
      </section>
    );
  }
  const mies = (id: string, i: number) => P.mies.get(`${id}|${rok}-${MIESIACE[i]}`);
  const sumaMies = (f: (id: string) => number) => P.lista.reduce((s, o) => s + f(o.personId as string), 0);
  const Glowa = ({ razem }: { razem: string }) => (
    <thead><tr className="border-b-2 border-ink">
      <th scope="col" className="sticky left-0 z-10 bg-card px-2.5 py-2 text-left font-cond font-semibold text-ink-2">Osoba</th>
      {MIES.map((m) => <th key={m} scope="col" className={th}>{m}</th>)}
      <th scope="col" className={cn(th, 'px-2.5')}>{razem}</th>
    </tr></thead>
  );
  return (
    <div className="grid gap-6">
      <section className="grid gap-2" aria-label="Godziny">
        <SectionTitle>Godziny do wypłaty w {rok}</SectionTitle>
        <p className="text-sm text-ink-2">Wpisz godziny (Enter – osoba niżej, Tab – następny miesiąc) i naciśnij „Zapisz” na dole. Szare: dni pracy z harmonogramu, tylko podpowiedź. ⏱ godziny z Czasomierza – kliknij, aby wstawić.</p>
        <div className="overflow-x-auto rounded-[4px] border border-line bg-card">
          <table className="w-full text-sm tabular-nums">
            <Glowa razem="Razem" />
            <tbody>
              {P.lista.map((o, r) => {
                const id = o.personId as string;
                return (
                  <tr key={id} className="border-b border-rule">
                    <th scope="row" className="sticky left-0 z-10 bg-card px-2.5 py-1 text-left font-semibold whitespace-nowrap">{P.nazwa(id)}</th>
                    {MIES.map((m, i) => (
                      <td key={m} className="px-1 py-1 text-right">
                        <Komorka {...pole(`${id}|${rok}-${MIESIACE[i]}|h`)} label={`Godziny ${P.nazwa(id)}, ${m} ${rok}`} pos={`${r}-${i}`} />
                        <span className="block text-xs text-ink-2" title="dni pracy w harmonogramie">{u.get(id)?.dniPracy[i] ? `${lb(u.get(id)!.dniPracy[i])} dni` : '—'}</span>
                        {zCzasu(id, `${rok}-${MIESIACE[i]}`) > 0 && <button type="button" onClick={() => setSzkic(`${id}|${rok}-${MIESIACE[i]}|h`, czasH(id, `${rok}-${MIESIACE[i]}`))} title={`Czasomierz: ${fmtMinuty(zCzasu(id, `${rok}-${MIESIACE[i]}`))} – kliknij, aby wstawić`}
                          aria-label={`Wstaw godziny z czasomierza: ${P.nazwa(id)}, ${m} ${rok}`} className="block w-full text-right text-xs font-semibold text-action hover:underline">⏱ {lb(Math.round(zCzasu(id, `${rok}-${MIESIACE[i]}`) / 60 * 10) / 10)} h</button>}
                      </td>
                    ))}
                    <td className="px-2.5 py-1 text-right font-bold">{lb(MIESIACE.reduce((s, _, i) => s + Number(mies(id, i)?.godziny ?? 0), 0))}</td>
                  </tr>
                );
              })}
              <tr className="border-t-2 border-ink bg-bg/60 font-bold">
                <th scope="row" className="sticky left-0 bg-bg px-2.5 py-1.5 text-left">RAZEM</th>
                {MIES.map((m, i) => <td key={m} className="px-1.5 py-1.5 text-right">{lb(sumaMies((id) => Number(mies(id, i)?.godziny ?? 0)))}</td>)}
                <td className="px-2.5 py-1.5 text-right">{lb(MIESIACE.reduce((s, _, i) => s + sumaMies((id) => Number(mies(id, i)?.godziny ?? 0)), 0))}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="grid gap-2" aria-label="Koszt umowy">
        <SectionTitle>Koszt umowy w {rok} (zł)</SectionTitle>
        <p className="text-sm text-ink-2">Liczony z danych umowy (zakładka Pracownicy). Wpisz własną kwotę, żeby ją nadpisać w danym miesiącu; wyróżnione pole = kwota nadpisana, strzałka przywraca obliczoną.</p>
        <div className="overflow-x-auto rounded-[4px] border border-line bg-card">
          <table className="w-full text-sm tabular-nums">
            <Glowa razem="Razem" />
            <tbody>
              {P.lista.map((o, r) => {
                const id = o.personId as string;
                return (
                  <tr key={id} className="border-b border-rule">
                    <th scope="row" className="sticky left-0 z-10 bg-card px-2.5 py-1 text-left font-semibold whitespace-nowrap">{P.nazwa(id)}</th>
                    {MIES.map((m, i) => {
                      const mm = `${rok}-${MIESIACE[i]}`, nad = mies(id, i)?.kosztUmowyGr != null;
                      return (
                        <td key={m} className="px-1 py-1 text-right">
                          <div className="flex items-center justify-end gap-0.5">
                            {nad && <Button variant="ghost" size="sm" aria-label={`Przywróć obliczony koszt umowy: ${P.nazwa(id)}, ${m}`} className="h-11 w-8 shrink-0 px-0 desk:h-8" onClick={() => obliczony(id, mm)}><ArrowCounterClockwise className="h-4 w-4" /></Button>}
                            <Komorka {...pole(`${id}|${mm}|k`)} hi={nad} label={`Koszt umowy ${P.nazwa(id)}, ${m} ${rok}`} pos={`${r}-${i}`} />
                          </div>
                        </td>
                      );
                    })}
                    <td className="px-2.5 py-1 text-right font-bold">{kw(MIESIACE.reduce((s, _, i) => s + P.kosztUmowy(id, `${rok}-${MIESIACE[i]}`), 0))}</td>
                  </tr>
                );
              })}
              <tr className="border-t-2 border-ink bg-bg/60 font-bold">
                <th scope="row" className="sticky left-0 bg-bg px-2.5 py-1.5 text-left">RAZEM</th>
                {MIES.map((m, i) => <td key={m} className="px-1.5 py-1.5 text-right">{kw(sumaMies((id) => P.kosztUmowy(id, `${rok}-${MIESIACE[i]}`)))}</td>)}
                <td className="px-2.5 py-1.5 text-right">{kw(MIESIACE.reduce((s, _, i) => s + sumaMies((id) => P.kosztUmowy(id, `${rok}-${MIESIACE[i]}`)), 0))}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {doZapisu.length > 0 && (
        <div role="region" aria-label="Niezapisane zmiany" className="sticky bottom-4 z-20 flex items-center gap-3 rounded-[4px] border-2 border-new bg-card px-4 py-3 shadow-overlay">
          <div className="mr-auto min-w-0 text-sm"><b>Niezapisane zmiany: {doZapisu.length}</b>
            <ul className="text-ink-2">{doZapisu.slice(0, 4).map((k) => <li key={k}>{opis(k)}</li>)}{doZapisu.length > 4 && <li>i {doZapisu.length - 4} więcej</li>}</ul></div>
          <Button variant="secondary" onClick={() => setSzkice({})}>Anuluj</Button>
          <Button onClick={() => zapisz(doZapisu)}>Zapisz</Button>
        </div>
      )}
    </div>
  );
}
