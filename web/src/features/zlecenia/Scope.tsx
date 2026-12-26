import { ArrowDown, ArrowUp, Eye, FilePdf, ListNumbers, PencilSimple, Plus, Trash, X } from '@phosphor-icons/react';
import { useMemo, useState } from 'react';
import { useIsAdmin, useMe } from '../../core/data.js';
import { outbox } from '../../core/outbox.js';
import { store, useEntities, type Rec } from '../../core/store.js';
import { Empty, NewMark, SectionTitle, Textarea } from '../../core/ui/bits.js';
import { freshScope } from '../../core/badges.js';
import { Button } from '../../core/ui/button.js';
import { Dialog, Sheet } from '../../core/ui/sheet.js';
import { toast } from '../../core/ui/toast.js';
import { createVia, tmpId, withoutEchoes } from '../../core/write.js';
import { DocLink, fileUrl, usePicker, type Picked } from '../dziennik/Diary.js';
import { Viewer } from '../dziennik/Viewer.js';

const fail = (t: string) => (e: Error) => toast(t, { body: e.message, tone: 'error' });
/** Tymczasowe miniatury z lokalnych plików, do czasu aż przyjdą prawdziwe z serwera. */
const tmpAtts = (ownerId: string, files: Picked[]) => {
  const now = new Date().toISOString();
  return files.map((f, i) => ({ entity: 'attachments', rec: { id: `${ownerId}-p${i}-${now}`, ownerType: 'scope', ownerId, rodzaj: f.img ? 'zdjecie' : 'plik', nazwa: f.name, _src: f.url, createdAt: now } }));
};

/** Zakres prac: numerowane punkty z tekstem, zdjęciami i plikami (PDF, Word, Excel). Admin dodaje, poprawia, usuwa i przesuwa; pracownik czyta. */
export function Scope({ jobId, disabled, since }: { jobId: string; disabled?: boolean; since?: string }) {
  const me = useMe();
  const all = useEntities('job_scope_items');
  const atts = useEntities('attachments');
  const admin = useIsAdmin();
  const items = useMemo(() => withoutEchoes(all.filter((p) => p.jobId === jobId), ['jobId', 'tekst'])
    .sort((a, b) => a.kolejnosc - b.kolejnosc || a.createdAt.localeCompare(b.createdAt)), [all, jobId]);
  const byItem = useMemo(() => {
    const ids = new Set(items.map((p) => p.id));
    const m = new Map<string, Rec[]>();
    for (const a of atts) if (a.ownerType === 'scope' && ids.has(a.ownerId)) m.set(a.ownerId, [...(m.get(a.ownerId) ?? []), a]);
    for (const l of m.values()) l.sort((a, b) => b.rodzaj.localeCompare(a.rodzaj) || a.createdAt.localeCompare(b.createdAt)); // najpierw zdjęcia, potem pliki
    return m;
  }, [atts, items]);
  const photos = useMemo(() => items.flatMap((p) => (byItem.get(p.id) ?? []).filter((a) => a.rodzaj === 'zdjecie')), [items, byItem]);
  const [view, setView] = useState<number | null>(null);
  const [form, setForm] = useState<Rec | 'new' | null>(null);

  function move(i: number, d: -1 | 1) {
    const ids = items.map((p) => p.id);
    [ids[i], ids[i + d]] = [ids[i + d]!, ids[i]!];
    void outbox.enqueue({
      kind: 'zakres', url: `/api/jobs/${jobId}/scope/order`, method: 'POST', body: { ids },
      optimistic: (s) => ids.forEach((id, k) => { const r = s.get('job_scope_items', id); if (r && r.kolejnosc !== k + 1) s.put('job_scope_items', { ...r, kolejnosc: k + 1 }); }),
    }).catch(fail('Kolejność nie została zapisana'));
  }

  const busy = items.some((p) => p._tmp);
  return (
    <section className="grid gap-3" aria-label="Zakres prac">
      <div className="flex items-center justify-between gap-3">
        <SectionTitle count={items.length} className="flex-1">Zakres prac</SectionTitle>
        {admin && !disabled && <Button size="sm" variant="secondary" onClick={() => setForm('new')}><Plus className="h-5 w-5" weight="bold" />Dodaj punkt</Button>}
      </div>
      {!items.length && <Empty icon={ListNumbers} title="Zakres prac nie jest jeszcze opisany" hint={admin ? 'Dodaj punkty: co zrobić, z czego, gdzie. Do punktu możesz dołączyć zdjęcia i pliki.' : 'Biuro dopisze, co jest do zrobienia.'} />}
      {items.length > 0 && (
        <ol className="grid gap-2">
          {items.map((p, i) => {
            const files = byItem.get(p.id) ?? [];
            const imgs = files.filter((a) => a.rodzaj === 'zdjecie');
            const docs = files.filter((a) => a.rodzaj !== 'zdjecie');
            return (
              <li key={p.id} className="grid grid-cols-[2rem_minmax(0,1fr)] gap-x-3 rounded-[4px] border border-line bg-card p-4">
                <span className="grid h-8 w-8 place-items-center rounded-[4px] bg-action/12 font-bold tabular-nums text-action" aria-hidden>{i + 1}</span>
                <div className="min-w-0">
                  {since && freshScope(p, me?.id, since) && <p className="pt-1"><NewMark sr={`punkt ${i + 1} nowy lub zmieniony od ostatniej wizyty`} /></p>}
                  <p className="max-w-[70ch] pt-1 whitespace-pre-wrap">{p.tekst}</p>
                  {p._tmp && <p className="mt-1 text-sm text-ink-2">wysyłanie…</p>}
                  {imgs.length > 0 && (
                    <ul className="mt-3 grid grid-cols-3 gap-2 min-[560px]:grid-cols-4 desk:grid-cols-6">
                      {imgs.map((a) => (
                        <li key={a.id} className="relative">
                          <button type="button" onClick={() => setView(photos.indexOf(a))} className="block w-full overflow-hidden rounded-[4px] bg-line/50" aria-label={`Zdjęcie do punktu ${i + 1}, powiększ`}>
                            <img src={fileUrl(a, 'thumb')} alt="" loading="lazy" decoding="async" width={160} height={160} className="aspect-square h-auto w-full object-cover" />
                          </button>
                          {admin && a.dlaKlienta && <span className="pointer-events-none absolute bottom-1 left-1 grid h-6 w-6 place-items-center rounded-full bg-ok text-ok-ink" title="Widoczne dla klienta"><Eye className="h-3.5 w-3.5" weight="bold" /></span>}
                        </li>
                      ))}
                    </ul>
                  )}
                  {docs.length > 0 && <ul className="mt-3 grid gap-2" aria-label={`Pliki do punktu ${i + 1}`}>{docs.map((a) => <li key={a.id} className="min-w-0"><DocLink a={a} /></li>)}</ul>}
                  {admin && !disabled && !p._tmp && (
                    <div className="mt-3 flex flex-wrap items-center gap-1 border-t border-line pt-2">
                      <Button variant="ghost" size="sm" onClick={() => setForm(p)}><PencilSimple className="h-4 w-4" />Edytuj</Button>
                      <span className="ml-auto flex gap-1">
                        <Button variant="ghost" size="sm" className="w-10 px-0" aria-label={`Przesuń wyżej punkt ${i + 1}`} disabled={i === 0 || busy} onClick={() => move(i, -1)}><ArrowUp className="h-5 w-5 shrink-0" /></Button>
                        <Button variant="ghost" size="sm" className="w-10 px-0" aria-label={`Przesuń niżej punkt ${i + 1}`} disabled={i === items.length - 1 || busy} onClick={() => move(i, 1)}><ArrowDown className="h-5 w-5 shrink-0" /></Button>
                      </span>
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {form && <ScopeForm jobId={jobId} item={form === 'new' ? undefined : form} next={(items.at(-1)?.kolejnosc ?? 0) + 1} atts={form === 'new' ? [] : (byItem.get(form.id) ?? []).filter((a) => !a._tmp)} onClose={() => setForm(null)} />}
      {view !== null && photos[view] && <Viewer photos={photos} index={view} onIndex={setView} onClose={() => setView(null)} admin={admin} />}
    </section>
  );
}

function ScopeForm({ jobId, item, next, atts, onClose }: { jobId: string; item?: Rec; next: number; atts: Rec[]; onClose: () => void }) {
  const me = useMe();
  const [tekst, setTekst] = useState<string>(item?.tekst ?? '');
  const { files, setFiles, busy, previews, buttons, onPaste } = usePicker();
  const [err, setErr] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [gone, setGone] = useState<string[]>([]); // istniejące zdjęcia i pliki do usunięcia przy zapisie
  const kept = atts.filter((a) => !gone.includes(a.id));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const t = tekst.trim();
    if (!t) return setErr('Wpisz treść punktu');
    if (t.length > 5000) return setErr('Tekst jest za długi (najwyżej 5000 znaków)');
    if (item && t === item.tekst && !files.length && !gone.length) return onClose();
    const sent = files;
    const blobs = sent.map((f) => f.file);
    const done = () => { for (const f of sent) URL.revokeObjectURL(f.url); };
    const failed = (title: string) => (x: Error) => { done(); fail(title)(x); }; // podglądy zwalniamy też po odrzuceniu
    if (!item) {
      const id = tmpId();
      void createVia('job_scope_items', { kind: 'zakres', url: `/api/jobs/${jobId}/scope`, method: 'POST', body: { tekst: t }, files: blobs, zachowaj: () => true },
        { id, jobId, tekst: t, kolejnosc: next, createdBy: me?.id }, tmpAtts(id, sent)).then(done, failed('Punkt nie został zapisany'));
    } else {
      const extra = tmpAtts(item.id, sent);
      void outbox.enqueue({
        kind: 'zakres', url: `/api/scope/${item.id}`, method: 'PUT', body: { ...(t !== item.tekst && { tekst: t }), ...(gone.length && { removePhotos: gone }) }, files: blobs, zachowaj: () => true,
        optimistic: (s) => {
          const r = s.get('job_scope_items', item.id);
          if (r) s.put('job_scope_items', { ...r, tekst: t });
          for (const id of gone) s.remove('attachments', id);
          for (const x of extra) s.put(x.entity, { ...x.rec, _tmp: true });
        },
      }).then(() => { for (const x of extra) store.remove(x.entity, x.rec.id); done(); }, failed('Zmiana punktu nie została zapisana'));
    }
    setFiles([]); // podglądy żyją dalej w miniaturach tymczasowych
    onClose();
  }

  function remove() {
    if (!confirm) return setConfirm(true);
    void outbox.enqueue({ kind: 'zakres', url: `/api/scope/${item!.id}`, method: 'DELETE', optimistic: (s) => s.remove('job_scope_items', item!.id) }).catch(fail('Nie usunięto punktu'));
    onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <Sheet title={item ? 'Punkt zakresu prac' : 'Nowy punkt zakresu'} description={`${item ? 'Popraw tekst, dodaj lub usuń zdjęcia i pliki.' : 'Tekst i opcjonalnie zdjęcia lub pliki.'} Zdjęcie możesz też wkleić ze schowka (Ctrl+V).`}>
        <form onSubmit={submit} onPaste={onPaste} noValidate className="grid gap-4">
          <div className="grid gap-2">
            <label htmlFor="zakres-tekst" className="text-sm font-semibold">Co do zrobienia</label>
            <Textarea id="zakres-tekst" value={tekst} onChange={(e) => { setTekst(e.target.value); setErr(''); }} placeholder="np. Centrala na poddaszu, kanały 160 mm do sypialni" aria-invalid={!!err} aria-describedby={err ? 'zakres-tekst-e' : undefined} autoFocus />
            {err && <p id="zakres-tekst-e" role="alert" className="text-sm text-danger">{err}</p>}
          </div>
          {kept.length > 0 && (
            <ul className="flex flex-wrap gap-2" aria-label="Załączniki w punkcie">
              {kept.map((a, i) => (
                <li key={a.id} className="relative">
                  {a.rodzaj === 'zdjecie' ? <img src={fileUrl(a, 'thumb')} alt={`Zdjęcie ${i + 1}`} width={72} height={72} className="h-18 w-18 rounded-[4px] object-cover" />
                    : <span title={a.nazwa} className="grid h-18 w-28 place-items-center content-center gap-1 rounded-[4px] border border-line px-2 text-xs"><FilePdf className="h-6 w-6" aria-hidden /><span className="w-full truncate text-center">{a.nazwa}</span></span>}
                  <button type="button" aria-label={a.rodzaj === 'zdjecie' ? `Usuń zdjęcie ${i + 1}` : `Usuń plik ${a.nazwa}`} onClick={() => setGone((g) => [...g, a.id])}
                    className="absolute -top-2 -right-2 grid h-8 w-8 place-items-center rounded-[4px] border border-line bg-card shadow-sm"><X className="h-4 w-4" weight="bold" /></button>
                </li>
              ))}
            </ul>
          )}
          {gone.length > 0 && <p className="text-sm text-ink-2">Do usunięcia po zapisie: {gone.length}. <button type="button" className="font-semibold text-action" onClick={() => setGone([])}>Przywróć</button></p>}
          {previews}
          <div className="flex flex-wrap gap-2">{buttons}</div>
          <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
            {item && (
              <Button variant={confirm ? 'danger' : 'ghost'} size="sm" onClick={remove} className={confirm ? undefined : 'text-danger'}>
                <Trash className="h-4 w-4" />{confirm ? 'Na pewno usunąć punkt i załączniki?' : 'Usuń punkt'}
              </Button>
            )}
            <Button type="submit" className="ml-auto" disabled={busy}>Zapisz</Button>
          </div>
        </form>
      </Sheet>
    </Dialog>
  );
}
