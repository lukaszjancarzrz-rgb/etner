import { Camera, Eye, EyeSlash, FilePdf, ImageSquare, NotePencil, PaperPlaneRight, Trash, X } from '@phosphor-icons/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { fmtWhen, useIsAdmin, useMe, useNames } from '../../core/data.js';
import { outbox } from '../../core/outbox.js';
import { resizePhoto } from '../../core/photo.js';
import { useEntities, type Rec } from '../../core/store.js';
import { Empty, NewMark, SectionTitle, Textarea } from '../../core/ui/bits.js';
import { freshEntry } from '../../core/badges.js';
import { Button } from '../../core/ui/button.js';
import { cn } from '../../core/ui/cn.js';
import { toast } from '../../core/ui/toast.js';
import { createVia, tmpId, updateVia, withoutEchoes } from '../../core/write.js';
import { Viewer } from './Viewer.js';

// telefon 3 kolumny: przy mniejszych kafelkach „oko” (dla klienta) zasłaniałoby środek zdjęcia
const ZDJ = 6; // tyle kafelków zdjęć we wpisie bez rozwijania (5 miniatur + „+N”): telefon 2 rzędy, komputer 1
import { Avatar } from '../../core/ui/avatar.js';
import { Select } from '../../core/ui/select.js';
import { TYP_LABEL, typOptions } from '../paszport/model.js';

export const fileUrl = (a: Rec, v: 'thumb' | 'view' | 'orig') => a._src ?? `/api/attachments/${a.id}/file?v=${v}`;

/** Przycisk otwierający plik (PDF, Word, Excel); też w zakresie prac. */
export const DocLink = ({ a }: { a: Rec }) => (
  <a href={fileUrl(a, 'orig')} target="_blank" rel="noreferrer" className="inline-flex h-11 max-w-full min-w-0 items-center gap-2 rounded-[4px] border border-line px-4 text-sm font-semibold"><FilePdf className="h-5 w-5 shrink-0" aria-hidden /><span className="truncate">{a.nazwa}</span></a>
);

/** Dziennik zlecenia (lub leada): formularz wpisu, wpisy od najnowszego, miniatury i podgląd. */
/** `since`: „ostatnio widziane” z otwarcia karty zlecenia; cudze wpisy nowsze mają znacznik „nowe”. */
export function Diary({ ownerType, ownerId, highlight, disabled, since }: { ownerType: 'job' | 'lead'; ownerId: string; highlight?: string; disabled?: boolean; since?: string }) {
  const all = useEntities('diary_entries');
  const atts = useEntities('attachments');
  const admin = useIsAdmin();
  const names = useNames();
  const entries = useMemo(() => withoutEchoes(all.filter((e) => e.ownerType === ownerType && e.ownerId === ownerId), ['authorId', 'tekst']).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)), [all, ownerType, ownerId]);
  const byEntry = useMemo(() => {
    const ids = new Set(entries.map((e) => e.id));
    const m = new Map<string, Rec[]>();
    for (const a of atts) if (a.ownerType === 'entry' && ids.has(a.ownerId)) m.set(a.ownerId, [...(m.get(a.ownerId) ?? []), a]);
    for (const l of m.values()) l.sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
    return m;
  }, [atts, entries]);
  const photos = useMemo(() => entries.flatMap((e) => (byEntry.get(e.id) ?? []).filter((a) => a.rodzaj === 'zdjecie')), [entries, byEntry]);
  const [view, setView] = useState<number | null>(null);
  const [rozwiniete, setRozwiniete] = useState<Set<string>>(new Set()); // wpisy z rozwiniętymi zdjęciami (domyślnie „folder”: kilka miniatur i +N)
  const przelacz = (id: string) => setRozwiniete((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const [flash, setFlash] = useState<string | undefined>();
  const me = useMe();
  const canDelete = (e: Rec) => admin || (!!me && e.authorId === me.id); // serwer sprawdza to samo

  // ~wpis z powiadomienia: przewiń i podświetl
  const found = highlight && entries.some((e) => e.id === highlight);
  useEffect(() => {
    if (!found) return;
    const el = () => document.getElementById(`e-${highlight}`);
    el()?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    setFlash(highlight);
    // Długa karta (zakres, zdjęcia) potrafi przerwać płynne przewijanie; wtedy dociągamy wpis od razu.
    const again = setTimeout(() => {
      // widoczny = środek wpisu nie jest przycięty (też przez panel karty obok tabeli na komputerze, który przewija się sam)
      const e = el(), r = e?.getBoundingClientRect();
      if (e && r && !e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(r.height / 2, 24)))) e.scrollIntoView({ block: 'center' });
    }, 700);
    const t = setTimeout(() => setFlash(undefined), 2500);
    return () => { clearTimeout(t); clearTimeout(again); };
  }, [found, highlight]);

  return (
    <section className="@container grid gap-3" aria-label="Dziennik">
      <SectionTitle count={entries.length}>Dziennik</SectionTitle>
      {!disabled && <EntryForm ownerType={ownerType} ownerId={ownerId} />}
      {!entries.length && <Empty icon={NotePencil} title="Brak wpisów" hint="Zapisz, co zrobiono na miejscu, i dodaj zdjęcia. Biuro dostanie powiadomienie." />}
      <ol className="grid gap-3">
        {entries.map((e) => {
          const files = byEntry.get(e.id) ?? [];
          const imgs = files.filter((a) => a.rodzaj === 'zdjecie');
          const docs = files.filter((a) => a.rodzaj !== 'zdjecie');
          // właściciel 2026-12-07: przy wielu zdjęciach wpis pokazuje 5 miniatur i kafelek „+N” (folder), reszta po kliknięciu
          const zwin = imgs.length > ZDJ && !rozwiniete.has(e.id);
          const widoczne = zwin ? imgs.slice(0, ZDJ - 1) : imgs;
          return (
            <li key={e.id} id={`e-${e.id}`} className={cn('scroll-mt-24 rounded-[4px] border bg-card p-4 transition-[box-shadow,border-color] duration-300', flash === e.id ? 'border-ok ring-4 ring-ok/25' : 'border-line')}>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <p className="flex items-center gap-2 font-semibold">{e.authorId && <Avatar userId={e.authorId} size="sm" />}{e.authorId ? names(e.authorId) : 'Wpis systemowy'}{since && freshEntry(e, me?.id, since) && <NewMark sr="nowy wpis od ostatniej wizyty" />}</p>
                <p className="text-sm text-ink-2">{e._tmp ? 'wysyłanie…' : fmtWhen(e.createdAt)}</p>
              </div>
              {e.tekst && <p className={cn('mt-1.5 max-w-[70ch] whitespace-pre-wrap', !e.authorId && 'text-ink-2')}>{e.tekst}</p>}
              {imgs.length > 0 && (
                <ul className="mt-3 grid grid-cols-3 gap-2 @min-[30rem]:grid-cols-6 @min-[40rem]:grid-cols-8" aria-label={`Zdjęcia: ${imgs.length}`}>
                  {widoczne.map((a) => (
                    <li key={a.id} className="relative">
                      <button type="button" onClick={() => setView(photos.indexOf(a))} className="block w-full overflow-hidden rounded-[4px] bg-line/50" aria-label={`Zdjęcie ${a.nazwa ?? ''}, powiększ`}>
                        <img src={fileUrl(a, 'thumb')} alt="" loading="lazy" decoding="async" width={160} height={160} className="aspect-square h-auto w-full object-cover" />
                      </button>
                      {admin && (ownerType === 'job' && !a._tmp ? <PhotoToggle a={a} />
                        : a.dlaKlienta && <span className="pointer-events-none absolute bottom-1 left-1 grid h-6 w-6 place-items-center rounded-full bg-ok text-ok-ink" title="Widoczne dla klienta"><Eye className="h-3.5 w-3.5" weight="bold" /></span>)}
                    </li>
                  ))}
                  {zwin && (
                    <li><button type="button" onClick={() => przelacz(e.id)}
                      className="grid aspect-square w-full place-items-center rounded-[4px] border border-line bg-bg text-lg font-extrabold text-action hover:bg-action/8"><span aria-hidden>+{imgs.length - widoczne.length}</span><span className="sr-only">Pokaż wszystkie zdjęcia ({imgs.length})</span></button></li>
                  )}
                </ul>
              )}
              {imgs.length > ZDJ && !zwin && <button type="button" onClick={() => przelacz(e.id)} className="mt-2 text-sm font-semibold text-action hover:underline">Zwiń zdjęcia</button>}
              {docs.map((a) => (
                <div key={a.id} className="mt-2 flex flex-wrap items-center gap-2">
                  <DocLink a={a} />
                  {ownerType === 'job' && !a._tmp && <DocControls a={a} admin={admin} mine={a.authorId === me?.id} />}
                </div>
              ))}
              {/* R69: klient nie widzi wpisów dziennika, tylko zdjęcia i pliki („W paszporcie dla klienta” przy nich) */}
              {!e._tmp && canDelete(e) && (
                <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-2">
                  <DeleteEntry id={e.id} files={files.length} />
                </div>
              )}
            </li>
          );
        })}
      </ol>
      {view !== null && photos[view] && <Viewer photos={photos} index={view} onIndex={setView} onClose={() => setView(null)} admin={admin} />}
    </section>
  );
}

/** Usunięcie wpisu z jego zdjęciami: drugi klik potwierdza; przez kolejkę offline, inne urządzenia dostają usunięcie z synchronizacji. */
function DeleteEntry({ id, files }: { id: string; files: number }) {
  const [ask, setAsk] = useState(false);
  const remove = () => void outbox.enqueue({
    kind: 'dziennik', url: `/api/diary/${id}`, method: 'DELETE',
    optimistic: (s) => { s.remove('diary_entries', id); for (const a of s.all('attachments')) if (a.ownerType === 'entry' && a.ownerId === id) s.remove('attachments', a.id); },
  }).catch((x: Error) => toast('Nie usunięto wpisu', { body: x.message, tone: 'error' }));
  if (!ask) return <Button variant="ghost" size="sm" className="ml-auto text-danger" onClick={() => setAsk(true)}><Trash className="h-4 w-4" />Usuń wpis</Button>;
  return (
    <span className="ml-auto flex flex-wrap items-center justify-end gap-2" role="group" aria-label="Potwierdź usunięcie wpisu">
      <Button variant="ghost" size="sm" onClick={() => setAsk(false)}>Anuluj</Button>
      <Button variant="danger" size="sm" onClick={remove} autoFocus><Trash className="h-4 w-4" />{files ? `Usunąć wpis i ${files === 1 ? 'załącznik' : `załączniki (${files})`}?` : 'Na pewno usunąć wpis?'}</Button>
    </span>
  );
}

/** „W paszporcie dla klienta” (admin) wprost przy zdjęciu dziennika zlecenia; PATCH przez kolejkę jak w podglądzie. */
const patchAttachment = (a: Rec, p: Record<string, unknown>) => void updateVia('attachments', a.id, p, { kind: 'dziennik', url: `/api/attachments/${a.id}`, method: 'PATCH', body: p })
  .catch((x: Error) => toast('Nie zapisano', { body: x.message, tone: 'error' }));

/** Przełącznik na miniaturze: duże pole dotyku w rogu, widoczna ikonka (oko – w paszporcie, przekreślone – tylko wewnętrzne). */
function PhotoToggle({ a }: { a: Rec }) {
  const on = !!a.dlaKlienta;
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={`W paszporcie dla klienta: ${a.nazwa ?? 'zdjęcie'}`} title={on ? 'W paszporcie dla klienta' : 'Tylko wewnętrzne – dodaj do paszportu'}
      onClick={() => patchAttachment(a, { dlaKlienta: !on })} className="group absolute bottom-0 left-0 grid h-11 w-11 place-items-center">
      <span className={cn('grid h-7 w-7 place-items-center rounded-[4px] shadow-sm transition-colors duration-200', on ? 'bg-ok text-ok-ink' : 'bg-card/90 text-ink-2 group-hover:text-ink')}>
        {on ? <Eye className="h-4 w-4" weight="bold" aria-hidden /> : <EyeSlash className="h-4 w-4" aria-hidden />}
      </span>
    </button>
  );
}

/** Plik z dziennika zlecenia w teczce paszportu (P4): typ dokumentu (admin albo autor; faktura tylko admin) i „W paszporcie dla klienta” (admin). */
function DocControls({ a, admin, mine }: { a: Rec; admin: boolean; mine: boolean }) {
  const patch = (p: Record<string, unknown>) => patchAttachment(a, p);
  const typEdit = admin || (mine && a.typDok !== 'faktura');
  return (
    <>
      {typEdit ? <div className="w-44"><Select aria-label={`Typ dokumentu: ${a.nazwa}`} value={a.typDok ?? undefined} placeholder="Typ dokumentu" onValueChange={(typDok) => patch({ typDok, ...(typDok === 'faktura' && { dlaKlienta: false }) })} options={typOptions(admin)} className="h-10 text-sm" /></div>
        : a.typDok && <span className="text-sm text-ink-2">{TYP_LABEL[a.typDok]}</span>}
      {admin && a.typDok !== 'faktura' && <KlientToggle on={!!a.dlaKlienta} onChange={(dlaKlienta) => patch({ dlaKlienta })} label="W paszporcie dla klienta" />}
    </>
  );
}

export function KlientToggle({ on, onChange, dark, label = 'W paszporcie dla klienta' }: { on: boolean; onChange: (v: boolean) => void; dark?: boolean; label?: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)}
      className={cn('inline-flex h-10 items-center gap-2 rounded-[4px] px-3 text-sm font-semibold transition-colors duration-200', on ? (dark ? 'bg-ok text-ok-ink' : 'bg-ok/12 text-ok') : dark ? 'text-white/85 hover:bg-white/10' : 'text-ink-2 hover:bg-ink/5')}>
      {on ? <Eye className="h-5 w-5" weight="bold" aria-hidden /> : <EyeSlash className="h-5 w-5" aria-hidden />}
      {label}
    </button>
  );
}

export type Picked = { file: Blob; name: string; url: string; img: boolean };

/** Wybór zdjęć (aparat / galeria): zmniejszone przed wysłaniem, podglądy zwalniane przy wyjściu. Też w zakresie prac. */
export function usePicker(opts: { pdf?: boolean; img?: boolean } = {}) {
  const [files, setFiles] = useState<Picked[]>([]);
  const [busy, setBusy] = useState(false);
  const cam = useRef<HTMLInputElement>(null);
  const gal = useRef<HTMLInputElement>(null);
  const doc = useRef<HTMLInputElement>(null);
  const current = useRef<Picked[]>([]);
  current.current = files;
  // podglądy niewysłanych plików zwalniamy przy wyjściu z karty
  useEffect(() => () => { for (const f of current.current) URL.revokeObjectURL(f.url); }, []);

  async function add(list: FileList | File[] | null) {
    if (!list?.length) return;
    setBusy(true);
    try {
      const out: Picked[] = [];
      for (const f of [...list]) {
        const b = await resizePhoto(f);
        out.push({ file: b, name: f.name, url: URL.createObjectURL(b), img: b.type.startsWith('image/') });
      }
      setFiles((x) => [...x, ...out].slice(0, 50)); // limit 50 plików na wpis (właściciel 2026-12-07)
    } finally { setBusy(false); }
  }

  /** Wklejenie zdjęcia ze schowka (Ctrl+V) – podpinane na formularzu. */
  const onPaste = (e: React.ClipboardEvent) => {
    const imgs = [...e.clipboardData.files].filter((f) => f.type.startsWith('image/'));
    if (!imgs.length) return; // zwykły tekst wkleja się normalnie
    e.preventDefault();
    void add(imgs);
  };

  const previews = files.length > 0 && (
    <ul className="flex flex-wrap gap-2" aria-label="Wybrane pliki">
      {files.map((f, i) => (
        <li key={f.url} className="relative">
          {f.img ? <img src={f.url} alt={f.name} width={72} height={72} className="h-18 w-18 rounded-[4px] object-cover" />
            : <span className="grid h-18 w-18 place-items-center rounded-[4px] border border-line text-xs"><FilePdf className="h-6 w-6" /></span>}
          <button type="button" aria-label={`Usuń ${f.name}`} onClick={() => { URL.revokeObjectURL(f.url); setFiles((x) => x.filter((_, k) => k !== i)); }}
            className="absolute -top-2 -right-2 grid h-8 w-8 place-items-center rounded-[4px] border border-line bg-card shadow-sm"><X className="h-4 w-4" weight="bold" /></button>
        </li>
      ))}
    </ul>
  );
  const buttons = (
    <>
      <input ref={cam} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-hidden data-camera onChange={(e) => { void add(e.target.files); e.target.value = ''; }} />
      {/* image/* only: mixing in PDF makes Android open the file manager instead of the gallery */}
      <input ref={gal} type="file" accept="image/*" multiple className="sr-only" tabIndex={-1} aria-hidden data-gallery onChange={(e) => { void add(e.target.files); e.target.value = ''; }} />
      {opts.pdf !== false && <input ref={doc} type="file" accept="application/pdf,.pdf,.doc,.docx,.xls,.xlsx,application/msword,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" multiple className="sr-only" tabIndex={-1} aria-hidden data-file onChange={(e) => { void add(e.target.files); e.target.value = ''; }} />}
      {opts.img !== false && <Button variant="secondary" size="sm" onClick={() => cam.current?.click()}><Camera className="h-5 w-5" />Aparat</Button>}
      {opts.img !== false && <Button variant="secondary" size="sm" onClick={() => gal.current?.click()}><ImageSquare className="h-5 w-5" />Galeria</Button>}
      {opts.pdf !== false && <Button variant="secondary" size="sm" onClick={() => doc.current?.click()}><FilePdf className="h-5 w-5" />Plik (PDF, Word, Excel)</Button>}
    </>
  );
  return { files, setFiles, busy, previews, buttons, onPaste };
}

function EntryForm({ ownerType, ownerId }: { ownerType: 'job' | 'lead'; ownerId: string }) {
  const [tekst, setTekst] = useState('');
  const { files, setFiles, busy, previews, buttons, onPaste } = usePicker();
  const [err, setErr] = useState('');
  const alive = useRef(true);
  const pusty = useRef(true);
  pusty.current = !tekst && !files.length;
  const me = useMe();
  useEffect(() => () => { alive.current = false; }, []);
  useEffect(() => { if (files.length) setErr(''); }, [files.length]);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const t = tekst.trim();
    if (!t && !files.length) return setErr('Wpisz tekst albo dodaj zdjęcie.');
    if (t.length > 5000) return setErr('Wpis jest za długi (najwyżej 5000 znaków).');
    const entryTmp = tmpId();
    const sent = files;
    const now = new Date().toISOString();
    // odrzucony wpis wraca do formularza z tekstem i zdjęciami; gdy ekran już zamknięty albo pisany jest następny wpis – na listę „Nie wysłano”
    const wraca = () => alive.current && pusty.current;
    // Podgląd od razu z lokalnych plików; prawdziwe miniatury przychodzą z serwera.
    const extra = sent.map((f, i) => ({ entity: 'attachments', rec: { id: `${entryTmp}-${i}`, ownerType: 'entry', ownerId: entryTmp, rodzaj: f.img ? 'zdjecie' : 'plik', nazwa: f.name, _src: f.url, createdAt: now } }));
    void createVia('diary_entries', { kind: 'dziennik', url: '/api/diary', method: 'POST', body: { owner_type: ownerType, owner_id: ownerId, tekst: t }, files: sent.map((f) => f.file), zachowaj: () => !wraca() },
      { id: entryTmp, ownerType, ownerId, tekst: t, authorId: me?.id }, extra).then(() => { for (const f of sent) URL.revokeObjectURL(f.url); }, (x: Error) => {
      if (wraca()) { setTekst(t); setFiles(sent); setErr(x.message); }
      else toast('Wpis nie został zapisany', { body: `${x.message} Treść i zdjęcia czekają u góry ekranu: „Nie wysłano”.`, tone: 'error' });
    });
    setTekst('');
    setFiles([]);
    setErr('');
  }

  return (
    <form onSubmit={submit} onPaste={onPaste} className="grid gap-3 rounded-[4px] border border-line bg-card p-4" noValidate>
      <label htmlFor={`dz-${ownerId}`} className="sr-only">Nowy wpis</label>
      <Textarea id={`dz-${ownerId}`} value={tekst} onChange={(e) => setTekst(e.target.value)} placeholder="Co zrobiono, czego brakuje, uwagi z budowy (zdjęcie możesz wkleić: Ctrl+V)" aria-invalid={!!err} aria-describedby={err ? `dz-${ownerId}-e` : undefined} className="min-h-20" />
      {previews}
      {err && <p id={`dz-${ownerId}-e`} role="alert" className="text-sm text-danger">{err}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {buttons}
        <Button type="submit" size="sm" className="ml-auto" disabled={busy}><PaperPlaneRight className="h-5 w-5" weight="fill" />Dodaj wpis</Button>
      </div>
    </form>
  );
}
