import { fmtZl, SPOSOB_LABEL, type Sposob } from '@etner/shared';
import { CaretDown, CaretRight, Coins, PencilSimple } from '@phosphor-icons/react';
import { useMemo, useState } from 'react';
import { fmtDay, matches } from '../../core/data.js';
import { useDesk } from '../../core/layout/status.js';
import { useEntities, type Rec } from '../../core/store.js';
import { Empty } from '../../core/ui/bits.js';
import { Button } from '../../core/ui/button.js';
import { CatTab } from '../../core/ui/category.js';
import { Table, Td, Th, Tr, useSort } from '../../core/ui/table.js';
import { TitleCount } from '../../core/layout/TopBar.js';
import { miesiacWiersza, rozliczoneBezPrzychodu, sumaMiesiaca, wOkresie } from './model.js';
import { RevenueForm } from './RevenueForm.js';
import Rozliczenie from './Rozliczenie.js';
import { Dialog, Sheet } from '../../core/ui/sheet.js';

export type Filtry = { q: string; okres: string; filtr: string };

/** Przychody wybranego okresu: tabela (komputer) albo karty (telefon), suma netto, zlecenia „Rozliczone” bez przychodu. */
export function Przychody({ q, okres, filtr }: Filtry) {
  const desk = useDesk();
  const revenues = useEntities('revenues');
  const jobs = useEntities('jobs');
  const clients = useEntities('clients');
  const sites = useEntities('sites');
  const [form, setForm] = useState<{ revenue?: Rec; prefill?: Partial<Rec> } | null>(null);
  const [podglad, setPodglad] = useState<Rec | null>(null); // klik w przychód: podgląd; edycja – ołówek (właściciel 2026-12-12)
  const [open, setOpen] = useState(false);
  const numer = useMemo(() => new Map(jobs.map((j) => [j.id, j.numer as string])), [jobs]);

  const list = useMemo(() => revenues
    .filter((r) => !r.deletedAt && wOkresie(r, okres) && (!filtr || r.kategoria === filtr) && (!q || matches(q, r.klient, r.miejscowosc, r.opis, r.nrFaktury, r.jobId && numer.get(r.jobId))))
    .sort((a, b) => String(b.dzien ?? b.innyMiesiac).localeCompare(String(a.dzien ?? a.innyMiesiac))), [revenues, okres, filtr, q, numer]);
  const { rows, by } = useSort(list, {
    kat: (r) => r.kategoria, nr: (r) => numer.get(r.jobId), klient: (r) => r.klient, miejsc: (r) => r.miejscowosc, sposob: (r) => SPOSOB_LABEL[r.sposob as Sposob],
    kwota: (r) => r.kwotaGr, netto: (r) => r.nettoGr, faktura: (r) => r.nrFaktury, mat: (r) => r.materialyGr, mies: (r) => miesiacWiersza(r),
  });
  const bez = useMemo(() => rozliczoneBezPrzychodu(jobs, revenues), [jobs, revenues]);
  const prefill = (j: Rec): Partial<Rec> => {
    const site = sites.find((s) => s.id === j.siteId);
    return { jobId: j.id, kategoria: j.kategoria, klient: clients.find((c) => c.id === j.clientId)?.nazwa ?? '', miejscowosc: site?.miejscowosc ?? '', opis: '' };
  };
  const suma = sumaMiesiaca(list, okres);
  const zlecenie = (r: Rec) => (r.jobId && numer.get(r.jobId) ? <a href={`#zl/${r.jobId}`} className="font-semibold text-action hover:underline">{numer.get(r.jobId)}</a> : <span className="text-ink-2">—</span>);

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <TitleCount n={list.length} />
      {bez.length > 0 && (
        <div className="rounded-[4px] border border-line bg-card">
          <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-11 w-full items-center gap-2 px-3 text-left text-sm font-semibold">
            {open ? <CaretDown className="h-4 w-4" aria-hidden /> : <CaretRight className="h-4 w-4" aria-hidden />}Rozliczone bez przychodu: {bez.length}
          </button>
          {open && (
            <ul className="divide-y divide-rule border-t border-line">
              {bez.map((j) => (
                <li key={j.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                  <span><a href={`#zl/${j.id}`} className="font-semibold text-action hover:underline">{j.numer}</a> <span className="text-ink-2">{prefill(j).klient}{prefill(j).miejscowosc ? `, ${prefill(j).miejscowosc}` : ''}</span></span>
                  <Button size="sm" variant="secondary" onClick={() => setForm({ prefill: prefill(j) })}>Dodaj przychód</Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {!rows.length ? <Empty icon={Coins} title="Brak przychodów w tym okresie" hint="Dodaj przychód przyciskiem u góry albo ze zlecenia „Rozliczone”." /> : desk ? (
        <Table aria-label="Przychody">
          <thead><tr>
            <Th sort={by('kat')} className="w-14" pad="pl-2 pr-2.5">Br.</Th><Th sort={by('nr')} className="w-[7rem]">Zlecenie</Th><Th sort={by('klient')} className="w-[15rem]">Klient</Th><Th sort={by('miejsc')} className="w-[9rem]">Miejscowość</Th>
            <Th sort={by('sposob')} className="w-[9.5rem]">Sposób</Th><Th sort={by('kwota')} num className="w-[7.5rem]">Kwota</Th><Th sort={by('netto')} num className="w-[7.5rem]">Netto</Th><Th sort={by('mat')} num className="w-[7.5rem]" title="Materiały – szacunek">Materiały</Th>
            <Th sort={by('faktura')} className="w-[12rem]">Nr faktury</Th><Th sort={by('mies')} className="w-[6rem]">Miesiąc</Th><Th className="w-12"><span className="sr-only">Edycja</span></Th>
          </tr></thead>
          <tbody>{rows.map((r) => (
            <Tr key={r.id} onOpen={r._tmp ? undefined : () => setPodglad(r)}>
              <Td pad="pr-2.5 py-1.5">{r.kategoria ? <CatTab name={r.kategoria} flush /> : null}</Td>
              <Td>{zlecenie(r)}</Td><Td title={r.opis}>{r.klient}</Td><Td>{r.miejscowosc}</Td><Td className="text-sm text-ink-2">{SPOSOB_LABEL[r.sposob as Sposob]}</Td>
              <Td num>{fmtZl(r.kwotaGr)}</Td><Td num className="font-semibold">{fmtZl(r.nettoGr)}</Td><Td num className="text-ink-2">{r.materialyGr != null ? fmtZl(r.materialyGr) : '—'}</Td><Td>{r.nrFaktury}</Td><Td>{miesiacWiersza(r)}</Td>
              <Td pad="px-1 py-1">{!r._tmp && <Olowek r={r} onClick={() => setForm({ revenue: r })} />}</Td>
            </Tr>))}
          </tbody>
        </Table>
      ) : (
        <ul className="grid grid-cols-[minmax(0,1fr)] gap-3">{rows.map((r) => (
          <li key={r.id} className="rounded-[4px] border border-line bg-card">
            <button type="button" disabled={!!r._tmp} onClick={() => setPodglad(r)} className="grid w-full grid-cols-[minmax(0,1fr)] gap-1 px-4 py-3 text-left">
              <span className="flex items-start justify-between gap-3">
                <span className="min-w-0"><span className="block truncate font-extrabold">{r.klient || 'Przychód'}</span><span className="block truncate text-sm text-ink-2">{[r.miejscowosc, r.opis].filter(Boolean).join(' · ')}</span></span>
                <span className="shrink-0 text-right tabular-nums"><span className="block font-extrabold">{fmtZl(r.nettoGr)}</span><span className="block text-xs text-ink-2">netto</span></span>
              </span>
              <span className="flex flex-wrap items-center gap-x-3 text-sm text-ink-2">{r.kategoria && <CatTab name={r.kategoria} />}<span>{SPOSOB_LABEL[r.sposob as Sposob]}</span>{r.dzien && <span>{fmtDay(r.dzien)}</span>}{r.nrFaktury && <span>{r.nrFaktury}</span>}{r.materialyGr != null && <span>materiały {fmtZl(r.materialyGr)}</span>}</span>
            </button>
            <div className="flex items-center justify-between gap-2 pr-1 pb-1 pl-4">
              {r.jobId && numer.get(r.jobId) ? <a href={`#zl/${r.jobId}`} className="inline-flex min-h-11 items-center text-sm font-semibold text-action">Zlecenie {numer.get(r.jobId)}</a> : <span />}
              {!r._tmp && <Olowek r={r} onClick={() => setForm({ revenue: r })} />}
            </div>
          </li>))}
        </ul>
      )}
      <p className="text-right text-lg font-extrabold tabular-nums">Razem netto: {fmtZl(suma)}</p>
      {form && <RevenueForm {...form} onClose={() => setForm(null)} />}
      {podglad && <Podglad r={revenues.find((x) => x.id === podglad.id) ?? podglad} numer={podglad.jobId ? numer.get(podglad.jobId) : undefined}
        onEdit={() => { setForm({ revenue: revenues.find((x) => x.id === podglad.id) ?? podglad }); setPodglad(null); }} onClose={() => setPodglad(null)} />}
    </div>
  );
}

function Olowek({ r, onClick, className }: { r: Rec; onClick: () => void; className?: string }) {
  return (
    <button type="button" aria-label={`Edytuj przychód: ${r.klient || r.nrFaktury || fmtZl(r.nettoGr)}`} onClick={onClick}
      className={`grid h-11 w-11 place-items-center rounded-[3px] text-ink-2 hover:bg-action/10 hover:text-action focus-visible:outline-2 focus-visible:outline-action desk:h-8 desk:w-8 ${className ?? ''}`}>
      <PencilSimple className="h-5 w-5 desk:h-4 desk:w-4" aria-hidden />
    </button>
  );
}

/** Podgląd przychodu: dane i – przy zleceniu – rozliczenie zlecenia (przychody, materiały, robocizna, wynik). */
function Podglad({ r, numer, onEdit, onClose }: { r: Rec; numer?: string; onEdit: () => void; onClose: () => void }) {
  const pola: [string, string][] = ([
    ['Sposób', SPOSOB_LABEL[r.sposob as Sposob]], ['Kwota', fmtZl(r.kwotaGr)], ['Netto', fmtZl(r.nettoGr)], ['VAT', fmtZl(r.vatGr ?? 0)],
    ['Data', r.dzien ? fmtDay(r.dzien) : ''], ['Miesiąc', miesiacWiersza(r) ?? ''], ['Nr faktury', r.nrFaktury], ['Materiały', r.materialyGr != null ? fmtZl(r.materialyGr) : ''],
    ['Branża', r.kategoria], ['Miejscowość', r.miejscowosc], ['Opis', r.opis], ['Uwagi', r.uwagi],
  ] as [string, string | null | undefined][]).filter(([, v]) => !!v) as [string, string][];
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <Sheet title={r.klient || 'Przychód'} className="desk:w-[min(680px,92vw)]">
        <div className="grid gap-4">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm min-[560px]:grid-cols-3">
            {pola.map(([k, v]) => <div key={k} className="min-w-0"><dt className="text-ink-2">{k}</dt><dd className="font-semibold break-words">{v}</dd></div>)}
          </dl>
          {r.jobId ? <>
            <Rozliczenie jobId={r.jobId} />
            {numer && <a href={`#zl/${r.jobId}`} className="font-semibold text-action hover:underline">Karta zlecenia {numer}</a>}
          </> : <p className="text-sm text-ink-2">Przychód bez zlecenia – wynik zlecenia (materiały, robocizna) liczy się po powiązaniu ze zleceniem w edycji.</p>}
          <div className="flex justify-end gap-3 border-t border-line pt-4">
            <Button variant="secondary" onClick={onClose}>Zamknij</Button>
            <Button onClick={onEdit}><PencilSimple className="h-5 w-5" aria-hidden />Edytuj</Button>
          </div>
        </div>
      </Sheet>
    </Dialog>
  );
}
