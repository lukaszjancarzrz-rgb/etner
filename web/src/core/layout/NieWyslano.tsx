import { ArrowClockwise, DownloadSimple, Trash, WarningCircle } from '@phosphor-icons/react';
import { fmtZl, godzinaPl } from '@etner/shared';
import { useEffect, useMemo, useState } from 'react';
import { fmtDay, fmtWhen } from '../data.js';
import { outbox, type Odrzucony } from '../outbox.js';
import { store } from '../store.js';
import { Button } from '../ui/button.js';
import { cn } from '../ui/cn.js';
import { Dialog, Sheet } from '../ui/sheet.js';
import { toast } from '../ui/toast.js';
import { useOdrzucone } from './status.js';

const CO: Record<string, string> = {
  dziennik: 'Wpis w dzienniku', zakres: 'Zakres prac', paszport: 'Paszport', przychod: 'Przychód', koszt: 'Koszt', zlecenie: 'Zlecenie', lead: 'Lead', klient: 'Klient',
  'czas-start': 'Start pracy', 'czas-stop': 'Stop pracy', 'czas-reczny': 'Wpis godzin', 'czas-edit': 'Poprawka godzin', zadania: 'Zadanie', zakupy: 'Zakup', harmonogram: 'Harmonogram', 'na-jutro': 'Na jutro',
};
/** To, co wpisał użytkownik: do odczytania i skopiowania. */
function tresc(b: Record<string, any>): string {
  const godz = b.od && b.do ? `${fmtDay(String(b.dzien ?? b.od).slice(0, 10))}, ${godzinaPl(b.od)} – ${godzinaPl(b.do)}` : b.dzien ? fmtDay(b.dzien) : '';
  const kwota = b.kwotaGr ?? b.nettoGr;
  return [godz, kwota != null && fmtZl(kwota), b.tekst, b.temat, b.co, b.nazwa, b.klient, b.kontrahent, Array.isArray(b.czynnosci) && b.czynnosci.join(', '), b.opis, b.komentarz, b.uwagi, b.bezFakturyGr && `bez faktury: ${fmtZl(b.bezFakturyGr)}`]
    .filter((x) => typeof x === 'string' && x).join('\n');
}

/** Pliki czekające w telefonie: miniatury; dotknięcie zapisuje plik (np. zdjęcie z aparatu, którego nie ma w galerii). */
function Pliki({ files }: { files: Blob[] }) {
  const urls = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  useEffect(() => () => { for (const u of urls) URL.revokeObjectURL(u); }, [urls]);
  return (
    <ul className="flex flex-wrap gap-2" aria-label="Pliki">
      {files.map((f, i) => {
        const nazwa = f instanceof File ? f.name : `plik-${i + 1}.jpg`;
        return (
          <li key={i}><a href={urls[i]} download={nazwa} aria-label={`Zapisz plik ${nazwa}`} className="grid h-18 w-18 place-items-center overflow-hidden rounded-[4px] border border-line text-ink-2">
            {f.type.startsWith('image/') ? <img src={urls[i]} alt="" className="h-full w-full object-cover" /> : <DownloadSimple className="h-6 w-6" />}
          </a></li>
        );
      })}
    </ul>
  );
}

function Pozycja({ it }: { it: Odrzucony }) {
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const zlecenie = store.get('jobs', String(it.body.owner_id ?? it.body.jobId ?? ''))?.numer as string | undefined;
  const ponow = () => {
    setBusy(true);
    outbox.ponow(it.opId).then(() => toast('Wysłano', { tone: 'ok' }), (e: Error) => toast('Nadal nie przyjęto', { body: e.message, tone: 'error' }));
  };
  return (
    <li className="grid gap-2 py-3">
      <p className="font-semibold">{CO[it.kind] ?? 'Zapis'}{zlecenie && ` – ${zlecenie}`}<span className="ml-2 text-sm font-normal text-ink-2">{fmtWhen(it.at)}</span></p>
      <p className="text-sm text-danger">{it.error}{!it.url && ' Reszta wpisu jest zapisana. Dotknij pliku, żeby zapisać go w telefonie.'}</p>
      {tresc(it.body) && <p className="text-sm break-words whitespace-pre-wrap select-text">{tresc(it.body)}</p>}
      {it.files.length > 0 && <Pliki files={it.files} />}
      <div className="flex flex-wrap justify-end gap-3">
        <Button size="sm" variant={sure ? 'danger' : 'ghost'} className={cn(!sure && 'text-danger')} onClick={() => (sure ? void outbox.odrzuc(it.opId) : setSure(true))}><Trash className="h-4 w-4" />{sure ? 'Na pewno usunąć?' : 'Usuń'}</Button>
        {it.url && <Button size="sm" disabled={busy} onClick={ponow}><ArrowClockwise className="h-4 w-4" weight="bold" />Spróbuj ponownie</Button>}
      </div>
    </li>
  );
}

/** Pasek u góry: zapisy, których serwer nie przyjął; czekają w telefonie, aż ktoś je ponowi albo usunie. */
export function NieWyslano() {
  const list = useOdrzucone();
  const [open, setOpen] = useState(false);
  useEffect(() => { if (!list.length) setOpen(false); }, [list.length]);
  if (!list.length) return null;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="inline-flex h-10 items-center gap-1.5 rounded-[4px] bg-danger px-2.5 text-sm font-bold text-danger-ink">
        <WarningCircle className="h-4 w-4" weight="bold" aria-hidden />Nie wysłano: {list.length}
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <Sheet title="Nie wysłano" description="Serwer nie przyjął tych zapisów. Czekają tylko w tym urządzeniu – popraw przyczynę i wyślij ponownie albo usuń.">
          <ul className="divide-y divide-rule">{list.map((it) => <Pozycja key={it.opId} it={it} />)}</ul>
        </Sheet>
      </Dialog>
    </>
  );
}
