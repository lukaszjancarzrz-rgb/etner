import { fmtZl, rozbij, SPOSOBY, SPOSOB_LABEL, type Sposob } from '@etner/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../core/api.js';
import { outbox } from '../../core/outbox.js';
import { today, useDict } from '../../core/data.js';
import { store, useEntities, type Rec } from '../../core/store.js';
import { Combobox } from '../../core/ui/combobox.js';
import { prefillZlecenia } from './przychodZeZlecenia.js';
import { Segmented, Textarea } from '../../core/ui/bits.js';
import { Button } from '../../core/ui/button.js';
import { cn } from '../../core/ui/cn.js';
import { Field, Input } from '../../core/ui/input.js';
import { Select } from '../../core/ui/select.js';
import { Dialog, Sheet } from '../../core/ui/sheet.js';
import { toast } from '../../core/ui/toast.js';
import { createVia, tmpId, updateVia } from '../../core/write.js';
import { parseZl } from '../leady/model.js';

const zlText = (gr: number | null | undefined) => (gr == null ? '' : fmtZl(gr).replace(/\s?zł$/, ''));
const NONE = '-';

/** Przychód: nowy (z `prefill`, np. ze zlecenia) albo edycja. Kwota brutto przy fakturze VAT, bez VAT przy „bez faktury” i zwrocie; netto i VAT na żywo. */
export function RevenueForm({ revenue, prefill, fromJob, onClose }: { revenue?: Rec; prefill?: Partial<Rec>; fromJob?: boolean; onClose: () => void }) {
  const kategorie = useDict('kategoria');
  const src: Partial<Rec> = revenue ?? prefill ?? {};
  const [f, setF] = useState({
    kwota: zlText(src.kwotaGr), sposob: (revenue?.sposob ?? 'bez') as Sposob, dzien: (revenue ? revenue.dzien : today()) ?? '', innyMiesiac: revenue?.innyMiesiac ?? '',
    nrFaktury: revenue?.nrFaktury ?? '', materialy: zlText(revenue?.materialyGr), kategoria: src.kategoria ?? '', klient: src.klient ?? '', miejscowosc: src.miejscowosc ?? '',
    opis: src.opis ?? '', uwagi: revenue?.uwagi ?? '', jobId: (src.jobId as string | null | undefined) ?? '',
  });
  const jobs = useEntities('jobs'), clients = useEntities('clients'), sites = useEntities('sites'), revenues = useEntities('revenues');
  const jobOpts = useMemo(() => {
    const kl = new Map(clients.map((c) => [c.id, c.nazwa as string])), mi = new Map(sites.map((x) => [x.id, x.miejscowosc as string]));
    return [{ value: NONE, label: 'Bez zlecenia' }, ...[...jobs].sort((a, b) => String(b.numer).localeCompare(String(a.numer), 'pl', { numeric: true }))
      .map((j) => ({ value: j.id as string, label: [j.numer, kl.get(j.clientId), mi.get(j.siteId)].filter(Boolean).join(' · ') }))];
  }, [jobs, clients, sites]);
  // to zlecenie ma już inny przychód (np. gotówka + faktura – wtedy w porządku, ale łatwo o pomyłkę)
  const inny = f.jobId && revenues.some((r) => !r.deletedAt && r.jobId === f.jobId && r.id !== revenue?.id);
  /** Wybór zlecenia: puste pola (klient, miejscowość, branża, opis) uzupełniane z niego, wpisane zostają. */
  const wybierzZlecenie = (v: string) => {
    if (v === NONE) return set({ jobId: '' });
    const job = store.get('jobs', v);
    const p = job ? prefillZlecenia(job) : {};
    setF((x) => ({ ...x, jobId: v, klient: x.klient || (p.klient as string) || '', miejscowosc: x.miejscowosc || (p.miejscowosc as string) || '', kategoria: x.kategoria || (p.kategoria as string) || '', opis: x.opis || (p.opis as string) || '' }));
  };
  const touched = useRef(!!revenue);
  const [err, setErr] = useState<Record<string, string>>({});
  const [confirm, setConfirm] = useState(false);
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  // domyślny sposób z ustawień, dopóki nikt go nie wybrał
  useEffect(() => {
    if (revenue) return;
    api<{ domyslnySposob: Sposob }>('/api/settings/finanse').then((s) => setF((x) => (touched.current ? x : { ...x, sposob: s.domyslnySposob })), () => {});
  }, [revenue]);

  const kw = f.kwota.trim() ? parseZl(f.kwota) : null;
  // nowy przychód z fakturą: druga część bez faktury (właściciel 2026-12-07) – zapisywana jako osobny przychód „Bez faktury”
  const [bez, setBez] = useState('');
  const zFaktura = !revenue && (f.sposob === 'vat8' || f.sposob === 'vat23');
  const podzial = kw && 'gr' in kw ? rozbij(kw.gr, f.sposob) : null;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const er: Record<string, string> = {};
    if (!kw) er.kwota = 'Wpisz kwotę'; else if ('error' in kw) er.kwota = kw.error;
    let materialyGr: number | null = null;
    if (f.materialy.trim()) { const m = parseZl(f.materialy); if ('error' in m) er.materialy = m.error; else materialyGr = m.gr; }
    if (!f.dzien && !f.innyMiesiac) er.dzien = 'Podaj datę zakończenia albo inny miesiąc';
    const kwBez = zFaktura && bez.trim() ? parseZl(bez) : null;
    if (kwBez && 'error' in kwBez) er.bez = kwBez.error;
    setErr(er);
    if (Object.keys(er).length || !kw || 'error' in kw) return;
    const body = {
      jobId: f.jobId || null, kategoria: f.kategoria || null, klient: f.klient.trim(), miejscowosc: f.miejscowosc.trim(), opis: f.opis.trim(),
      sposob: f.sposob, kwotaGr: kw.gr, dzien: f.dzien || null, innyMiesiac: f.innyMiesiac || null, nrFaktury: f.nrFaktury.trim(), materialyGr, uwagi: f.uwagi.trim(),
    };
    const bezGr = kwBez && 'gr' in kwBez ? kwBez.gr : 0; // oba przychody w jednym zapisie: albo oba, albo żaden
    const fail = (x: Error) => toast('Przychód nie został zapisany', { body: x.message, tone: 'error' });
    const opt = { ...body, ...podzial, miesiac: body.innyMiesiac || body.dzien?.slice(0, 7) };
    void (revenue
      ? updateVia('revenues', revenue.id, opt, { kind: 'przychod', url: `/api/revenues/${revenue.id}`, method: 'PUT', body })
      : createVia('revenues', { kind: 'przychod', url: '/api/revenues', method: 'POST', body: { ...body, ...(bezGr && { bezFakturyGr: bezGr }) }, zachowaj: () => true }, opt,
        bezGr ? [{ entity: 'revenues', rec: { ...body, id: tmpId(), sposob: 'bez', kwotaGr: bezGr, nrFaktury: '', materialyGr: null, ...rozbij(bezGr, 'bez'), miesiac: opt.miesiac, createdAt: new Date().toISOString() } }] : [])).catch(fail);
    onClose();
  }
  function remove() {
    if (!confirm) return setConfirm(true);
    void outbox.enqueue({ kind: 'przychod', url: `/api/revenues/${revenue!.id}`, method: 'DELETE', optimistic: (s) => s.remove('revenues', revenue!.id) })
      .catch((x: Error) => toast('Nie usunięto przychodu', { body: x.message, tone: 'error' }));
    onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <Sheet title={revenue ? 'Przychód' : fromJob ? 'Przychód ze zlecenia' : 'Nowy przychód'} className="desk:w-[min(640px,92vw)]">
        <form onSubmit={submit} noValidate className="grid gap-4">
          <Field label={f.sposob === 'vat8' || f.sposob === 'vat23' ? 'Kwota brutto (zł)' : 'Kwota (zł)'} error={err.kwota}
            hint={podzial ? undefined : 'Przy fakturze VAT wpisz kwotę brutto.'}>
            {(id, d) => <Input id={id} aria-describedby={d} aria-invalid={!!err.kwota} inputMode="decimal" value={f.kwota} onChange={(e) => set({ kwota: e.target.value })} placeholder="np. 12 000" autoFocus />}
          </Field>
          <Segmented label="Sposób rozliczenia" value={f.sposob} onChange={(sposob) => { touched.current = true; set({ sposob }); }} options={SPOSOBY.map((v) => ({ v, label: SPOSOB_LABEL[v] }))} className="[&>button]:h-auto [&>button]:min-h-11 [&>button]:whitespace-normal [&>button]:py-1" />
          <p className={cn('text-sm font-semibold tabular-nums', !podzial && 'text-ink-2')} role="status">{podzial ? `Netto ${fmtZl(podzial.nettoGr)} · VAT ${fmtZl(podzial.vatGr)}` : 'Netto … · VAT …'}</p>
          {zFaktura && <Field label="Część bez faktury (zł, opcjonalnie)" error={err.bez} hint="Gdy część zlecenia jest rozliczona bez faktury – zapisze się jako drugi przychód „Bez faktury” przy tym samym zleceniu.">
            {(id, d) => <Input id={id} aria-describedby={d} aria-invalid={!!err.bez} inputMode="decimal" value={bez} onChange={(e) => setBez(e.target.value)} placeholder="np. 3 000" />}
          </Field>}
          <div className="grid gap-4 min-[560px]:grid-cols-2">
            <Field label="Data zakończenia" error={err.dzien}>{(id, d) => <Input id={id} aria-describedby={d} aria-invalid={!!err.dzien} type="date" value={f.dzien} onChange={(e) => set({ dzien: e.target.value })} />}</Field>
            <Field label="Inny miesiąc (opcjonalnie)" hint="Gdy przychód liczy się do innego miesiąca niż data.">{(id, d) => <Input id={id} aria-describedby={d} type="month" value={f.innyMiesiac} onChange={(e) => set({ innyMiesiac: e.target.value })} />}</Field>
            <Field label="Nr faktury">{(id) => <Input id={id} value={f.nrFaktury} onChange={(e) => set({ nrFaktury: e.target.value })} />}</Field>
            <Field label="Materiały (szacunek, zł)" error={err.materialy}>{(id, d) => <Input id={id} aria-describedby={d} aria-invalid={!!err.materialy} inputMode="decimal" value={f.materialy} onChange={(e) => set({ materialy: e.target.value })} />}</Field>
            <Field label="Branża">{(id) => <Select id={id} value={f.kategoria || NONE} onValueChange={(v) => set({ kategoria: v === NONE ? '' : v })} options={[{ value: NONE, label: 'Bez branży' }, ...kategorie.map((x) => ({ value: x.wartosc as string, label: x.wartosc as string }))]} />}</Field>
            <Field label="Klient">{(id) => <Input id={id} value={f.klient} onChange={(e) => set({ klient: e.target.value })} />}</Field>
            <Field label="Miejscowość">{(id) => <Input id={id} value={f.miejscowosc} onChange={(e) => set({ miejscowosc: e.target.value })} />}</Field>
            <Field label="Opis">{(id) => <Input id={id} value={f.opis} onChange={(e) => set({ opis: e.target.value })} />}</Field>
          </div>
          <Field label="Zlecenie" hint={inny ? 'To zlecenie ma już inny przychód – sprawdź, czy to nie dubel (gotówka + faktura to dwa przychody, to w porządku).' : 'Powiązanie liczy wynik zlecenia (przychód − materiały − robocizna).'}>
            {(id, d) => <span aria-describedby={d}><Combobox id={id} value={f.jobId || NONE} onValueChange={wybierzZlecenie} options={jobOpts} placeholder="Bez zlecenia" search="Numer, klient, miejscowość" empty="Nie ma takiego zlecenia." /></span>}
          </Field>
          <Field label="Uwagi">{(id) => <Textarea id={id} value={f.uwagi} onChange={(e) => set({ uwagi: e.target.value })} />}</Field>
          <div className="flex flex-wrap justify-between gap-3 border-t border-line pt-4">
            {revenue ? <Button variant={confirm ? 'danger' : 'ghost'} onClick={remove} className={cn(!confirm && 'text-danger')}>{confirm ? 'Na pewno usunąć?' : 'Usuń przychód'}</Button> : <span />}
            <div className="flex gap-3"><Button variant="secondary" onClick={onClose}>{fromJob ? 'Pomiń' : 'Anuluj'}</Button><Button type="submit">Zapisz przychód</Button></div>
          </div>
        </form>
      </Sheet>
    </Dialog>
  );
}
