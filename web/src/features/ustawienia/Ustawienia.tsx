import { ArrowDown, ArrowUp, Bell, BookOpen, Buildings, Bug, Clock, Copy, Desktop, Database, Key, Moon, Plus, Sun, Trash, UserCircle } from '@phosphor-icons/react';
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { DICT_GRUPY, DICT_RODZAJE, firmaSchema, newId, RODZAJ_KODU_LABEL, RODZAJE_KODU, rodzajZNazwy, STALE_WARTOSCI, type DictRodzaj, type Firma as FirmaT } from '@etner/shared';
import { disablePush, enablePush, pushState, testPush, type PushState } from '../../core/push.js';
import { ApiError, api } from '../../core/api.js';
import { fmtWhen, useIsAdmin, useMe } from '../../core/data.js';
import { store, useEntities, useEntity, type Rec } from '../../core/store.js';
import { setTheme, useTheme, type Theme } from '../../core/theme.js';
import { Button } from '../../core/ui/button.js';
import { Segmented } from '../../core/ui/bits.js';
import { cn } from '../../core/ui/cn.js';
import { Field, Input } from '../../core/ui/input.js';
import { Select } from '../../core/ui/select.js';
import { Dialog, Sheet } from '../../core/ui/sheet.js';
import { Skeleton } from '../../core/ui/skeleton.js';
import { toast } from '../../core/ui/toast.js';
import { move } from '../uzytkownicy/model.js';
import { AvatarUpload } from '../uzytkownicy/AvatarUpload.js';
import { Card } from './card.js';
import { Templates } from './Listy.js';
import { LeadyEmail } from '../leady/LeadyEmail.js';
import { Import } from './Import.js';
import { Przeniesienie } from './Przeniesienie.js';
import { FinanseUstawienia } from './FinanseUstawienia.js';
import { ParametryPlac, PlaceUstawienia } from './PlaceUstawienia.js';

const msg = (e: unknown) => (e instanceof ApiError ? e.message : 'Brak połączenia z serwerem.');

/** Ustawienia: moje zdjęcie, motyw, powiadomienia, hasło; admin dodatkowo listy predefiniowane, słowniki, przeniesienie z arkusza i lista „do przejrzenia” po nim, godzina przypomnienia, e-mail o zaległych kontaktach, log błędów, stan kopii. */
export function Ustawienia() {
  const admin = useIsAdmin();
  return (
    <div className="mx-auto grid max-w-6xl gap-5 px-4 py-4 desk:grid-cols-2 desk:items-start desk:py-6">
      <div className="grid gap-5">
        <MyPhoto />
        <ThemeCard />
        <Notifications />
        <ChangePassword />
        {admin && <Firma />}
        {admin && <Morning />}
        {admin && <LeadyEmail />}
        {admin && <Backups />}
      </div>
      {admin && (
        <div className="grid gap-5">
          <Templates />
          <Dictionaries />
          <Import />
          <Przeniesienie />
          <FinanseUstawienia />
          <ParametryPlac />
          <PlaceUstawienia />
          <ErrorLog />
        </div>
      )}
    </div>
  );
}

const themes: { v: Theme; label: string; icon: typeof Sun }[] = [
  { v: 'system', label: 'Auto', icon: Desktop },
  { v: 'light', label: 'Jasny', icon: Sun },
  { v: 'dark', label: 'Ciemny', icon: Moon },
];

function MyPhoto() {
  const me = useMe();
  const u = useEntity('users', me?.id);
  if (!me) return null;
  return (
    <Card title="Moje zdjęcie" icon={UserCircle} hint="Widać je przy Twoich wpisach w dzienniku, w Pumble, na liście „na jutro” i w harmonogramie.">
      <AvatarUpload user={u ?? { id: me.id, name: me.name }} />
    </Card>
  );
}

function ThemeCard() {
  const theme = useTheme();
  return (
    <Card title="Motyw" icon={Sun} hint="Wygląd aplikacji na tym urządzeniu. Auto = jak w telefonie.">
      <Segmented label="Motyw" value={theme} onChange={setTheme} options={themes} />
    </Card>
  );
}

function ChangePassword() {
  const [stare, setStare] = useState('');
  const [nowe, setNowe] = useState('');
  const [powt, setPowt] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (nowe.length < 8) return setError('Nowe hasło musi mieć co najmniej 8 znaków.');
    if (nowe !== powt) return setError('Powtórzone hasło jest inne niż nowe.');
    setBusy(true);
    try {
      await api('/api/me/haslo', { method: 'POST', json: { stare, nowe } });
      setStare(''); setNowe(''); setPowt(''); setError(null);
      toast('Hasło zostało zmienione', { body: 'Na pozostałych urządzeniach zalogujesz się ponownie.', tone: 'ok' });
    } catch (err) {
      const code = err instanceof ApiError ? (err.body as { error?: string } | null)?.error : undefined;
      setError(code === 'ZLE_HASLO' ? 'Obecne hasło jest nieprawidłowe.' : msg(err));
    }
    setBusy(false);
  }
  return (
    <form onSubmit={submit} className="grid gap-4 rounded-[4px] border border-line bg-card p-5">
      <h2 className="flex items-center gap-2 text-lg font-extrabold"><Key className="h-5 w-5 text-action" weight="duotone" />Zmień hasło</h2>
      <Field label="Obecne hasło">{(id) => <Input id={id} type="password" autoComplete="current-password" value={stare} onChange={(e) => setStare(e.target.value)} required />}</Field>
      <Field label="Nowe hasło" hint="Co najmniej 8 znaków.">{(id, d) => <Input id={id} aria-describedby={d} type="password" autoComplete="new-password" minLength={8} value={nowe} onChange={(e) => setNowe(e.target.value)} required />}</Field>
      <Field label="Powtórz nowe hasło">{(id) => <Input id={id} type="password" autoComplete="new-password" value={powt} onChange={(e) => setPowt(e.target.value)} required />}</Field>
      {error && <p role="alert" className="text-sm font-semibold text-danger">{error}</p>}
      <Button type="submit" variant="secondary" disabled={busy}>Zmień hasło</Button>
    </form>
  );
}

const STAN: Partial<Record<PushState, string>> = {
  wlaczone: 'Włączone na tym urządzeniu.',
  wylaczone: 'Wyłączone na tym urządzeniu.',
  zablokowane: 'Zablokowane w ustawieniach przeglądarki. Zezwól na powiadomienia dla tej strony w ustawieniach telefonu lub przeglądarki.',
};

function Notifications() {
  const [st, setSt] = useState<PushState | 'blad' | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { pushState().then(setSt, () => setSt('blad')); }, []);
  const run = async (f: () => Promise<PushState | void>, ok?: string) => {
    setBusy(true);
    try { const r = await f(); if (r) setSt(r); if (ok) toast(ok, { tone: 'ok' }); }
    catch (err) { toast('Nie udało się', { body: msg(err), tone: 'error' }); }
    setBusy(false);
  };
  const sendTest = () => run(async () => {
    const { sent } = await testPush();
    if (!sent) throw new ApiError(0, 'Serwer nie wysłał powiadomienia. Wyłącz i włącz powiadomienia ponownie.');
  }, 'Wysłano próbne powiadomienie');
  return (
    <div className="grid gap-3 rounded-[4px] border border-line bg-card p-5" aria-busy={st === null}>
      <h2 className="flex items-center gap-2 text-lg font-extrabold"><Bell className="h-5 w-5 text-action" weight="duotone" />Powiadomienia</h2>
      {st === null ? <p className="text-sm text-ink-2">Sprawdzanie…</p>
        : st === 'ios' ? <p className="text-sm">Na iPhonie: Udostępnij → Do ekranu początkowego, potem otwórz aplikację z ikony.</p>
        : st === 'brak' ? <p className="text-sm text-ink-2">Ta przeglądarka nie obsługuje powiadomień. Otwórz aplikację w Chrome lub Safari na telefonie.</p>
        : st === 'blad' ? <p className="text-sm text-ink-2">Nie udało się sprawdzić powiadomień. Sprawdź połączenie i otwórz ten ekran ponownie.</p>
        : st === 'serwer' ? <p className="text-sm text-ink-2">Serwer nie ma włączonych powiadomień.</p>
        : (
          <>
            <p className={cn('text-sm', st === 'wlaczone' ? 'font-semibold text-ok' : st === 'zablokowane' ? 'text-danger' : 'text-ink-2')} role="status">{STAN[st]}</p>
            {st === 'wylaczone' && <Button onClick={() => void run(enablePush)} disabled={busy}><Bell className="h-5 w-5 shrink-0" /><span className="whitespace-normal leading-tight">Włącz powiadomienia na tym urządzeniu</span></Button>}
            {st === 'wlaczone' && (
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => void sendTest()} disabled={busy}>Wyślij próbne powiadomienie</Button>
                <Button variant="secondary" onClick={() => void run(disablePush)} disabled={busy}>Wyłącz</Button>
              </div>
            )}
          </>
        )}
    </div>
  );
}

const FIRMA_POLA: [keyof FirmaT, string, string][] = [['nazwa', 'Nazwa', 'text'], ['telefon', 'Telefon serwisu', 'tel'], ['email', 'E-mail', 'email'], ['www', 'Strona www', 'text']];
/** Dane firmy (P9): na naklejce QR i na stronie klienta. */
function Firma() {
  const [v, setV] = useState<FirmaT | null>(null);
  const [err, setErr] = useState<Partial<Record<keyof FirmaT | 'all', string>>>({});
  useEffect(() => { api<FirmaT>('/api/settings/firma').then(setV, (e) => setErr({ all: msg(e) })); }, []);
  async function submit(e: FormEvent) {
    e.preventDefault();
    const r = firmaSchema.safeParse(v);
    if (!r.success) return setErr(Object.fromEntries(r.error.issues.map((i) => [i.path[0], i.message])));
    try { setV(await api<FirmaT>('/api/settings/firma', { method: 'PUT', json: r.data })); setErr({}); toast('Zapisano dane firmy', { tone: 'ok' }); }
    catch (x) { setErr({ all: msg(x) }); }
  }
  return (
    <Card title="Dane firmy" icon={Buildings} hint="Na naklejce z kodem QR i na stronie paszportu dla klienta.">
      <form onSubmit={submit} className="grid gap-3" noValidate>
        {FIRMA_POLA.map(([k, label, type]) => (
          <Field key={k} label={label} error={err[k]}>{(id, d) => <Input id={id} aria-describedby={d} aria-invalid={!!err[k]} type={type} value={v?.[k] ?? ''} disabled={!v} onChange={(e) => setV({ ...v!, [k]: e.target.value })} />}</Field>
        ))}
        {err.all && <p className="text-sm text-danger">{err.all}</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="secondary" disabled={!v}>Zapisz dane firmy</Button>
          <Button variant="ghost" disabled={!v?.email} onClick={() => void api<{ email: string; przez: string }>('/api/settings/firma/test-przypomnienia', { method: 'POST', timeout: 60_000 })
            .then((r) => toast('Wysłano przykład', { body: `Przypomnienie o serwisie (jak do klienta) na ${r.email} przez ${r.przez}.`, tone: 'ok' }), (x) => toast('Nie wysłano', { body: msg(x), tone: 'error' }))}>Wyślij przykładowe przypomnienie</Button>
        </div>
      </form>
    </Card>
  );
}

function Morning() {
  const [v, setV] = useState<string | null>(null);
  const [saved, setSaved] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => { api<{ godzina: string }>('/api/settings/rano').then((r) => { setV(r.godzina); setSaved(r.godzina); }, (e) => setErr(msg(e))); }, []);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!v || !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) return setErr('Godzina w formacie GG:MM, np. 07:00');
    try { await api('/api/settings/rano', { method: 'PUT', json: { godzina: v } }); setSaved(v); setErr(''); toast('Zapisano godzinę przypomnienia', { tone: 'ok' }); }
    catch (x) { setErr(msg(x)); }
  }
  return (
    <Card title="Poranne przypomnienie" icon={Clock} hint="O tej godzinie (czas polski) aplikacja wysyła poranne powiadomienia, np. o zaległych kontaktach z leadami.">
      <form onSubmit={submit} className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3">
        <Field label="Godzina" error={err}>{(id, d) => <Input id={id} aria-describedby={d} aria-invalid={!!err} type="time" step={60} value={v ?? ''} disabled={v === null} onChange={(e) => setV(e.target.value)} />}</Field>
        <Button type="submit" variant="secondary" disabled={!v || v === saved} className={cn(err && 'mb-7')}>Zapisz</Button>
      </form>
    </Card>
  );
}

const DAY_MS = 86_400_000;
function Backups() {
  type K = { zdjecia: string | null; dysk?: { calyB: number; wolneB: number; bazaB: number } | null; baza?: { at: string | null; rozmiar: number | null } };
  const [k, setK] = useState<K | null>(null);
  const [teraz, setTeraz] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { api<K>('/api/settings/kopie').then(setK, (e) => setErr(msg(e))); }, []);
  const mb = (b: number) => (b >= 1e9 ? `${(b / 1e9).toLocaleString('pl-PL', { maximumFractionDigits: 1 })} GB` : b >= 1e6 ? `${Math.round(b / 1e6).toLocaleString('pl-PL')} MB` : `${Math.max(1, Math.round(b / 1e3))} kB`);
  const d = k?.dysk, zajete = d ? d.calyB - d.wolneB : 0, proc = d && d.calyB ? Math.round((zajete / d.calyB) * 100) : 0;
  const row = (label: string, at: string | null | undefined, hint: string, brak = 'jeszcze żadnej – sprawdź log błędów') => {
    const old = !!at && Date.now() - Date.parse(at) > 2 * DAY_MS;
    return (
      <div className="grid gap-0.5 border-t border-line pt-3 first:border-0 first:pt-0">
        <dt className="font-semibold">{label}</dt>
        <dd className={cn('text-sm', k === null ? 'text-ink-2' : !at || old ? 'font-semibold text-danger' : 'text-ok')}>
          {k === null ? 'Sprawdzanie…' : at ? `${fmtWhen(at)}${old ? ' – ponad 2 dni temu, sprawdź log błędów' : ''}` : brak}
        </dd>
        <dd className="text-xs text-ink-2">{hint}</dd>
      </div>
    );
  };
  return (
    <Card title="Stan kopii" icon={Database} hint="Kopie robią się w nocy same.">
      {err ? <p className="text-sm text-danger">{err}</p> : (
        <dl className="grid gap-3">
          {row('Pełna kopia bazy', k?.baza?.at, `Codziennie o 3:45 do magazynu R2 (kopie z 30 dni i z 1. dnia każdego miesiąca przez rok)${k?.baza?.rozmiar ? `, ostatnia ${mb(k.baza.rozmiar)}` : ''}.`)}
          {row('Kopia zdjęć', k?.zdjecia, 'Codziennie o 3:00, nowe pliki do zapasowego magazynu.', 'nie robi się – w Render brakuje R2_BACKUP_BUCKET (drugi magazyn na zdjęcia)')}
          {d && (
            <div className="grid gap-1 border-t border-line pt-3">
              <dt className="font-semibold">Miejsce na dysku</dt>
              <dd className={cn('text-sm', proc >= 80 ? 'font-semibold text-danger' : 'text-ok')}>Zajęte {mb(zajete)} z {mb(d.calyB)} ({proc}%){proc >= 80 ? ' – czas powiększyć dysk w Render' : ''}</dd>
              <dd className="h-2 overflow-hidden rounded-full bg-field" aria-hidden><span className={cn('block h-full', proc >= 80 ? 'bg-danger' : 'bg-ok')} style={{ width: `${proc}%` }} /></dd>
              <dd className="text-xs text-ink-2">W tym baza danych: {mb(d.bazaB)}. Zdjęcia są osobno (Cloudflare R2), nie zajmują tego dysku.</dd>
            </div>
          )}
        </dl>
      )}
      <div><Button size="sm" variant="secondary" disabled={teraz} onClick={() => { setTeraz(true); void api<{ rozmiar: number }>('/api/settings/kopie/baza', { method: 'POST', timeout: 120_000 }).then((r) => { toast('Kopia bazy zrobiona', { body: `Rozmiar ${mb(r.rozmiar)}.`, tone: 'ok' }); return api<K>('/api/settings/kopie').then(setK); }, (e) => toast('Kopia nie powstała', { body: msg(e), tone: 'error' })).finally(() => setTeraz(false)); }}>{teraz ? 'Robię kopię…' : 'Zrób kopię bazy teraz'}</Button></div>
    </Card>
  );
}

function ErrorLog() {
  const [list, setList] = useState<Rec[] | null>(null);
  const [all, setAll] = useState(false);
  const [err, setErr] = useState('');
  const load = () => api<Rec[]>('/api/errors').then((r) => { setList(r); setErr(''); }, (e) => setErr(msg(e)));
  useEffect(() => { void load(); }, []);
  const text = (e: Rec) => `${e.at} ${e.where}\n${e.message}`;
  const copy = (t: string) => navigator.clipboard.writeText(t).then(() => toast('Skopiowano', { tone: 'ok' }), () => toast('Nie udało się skopiować', { tone: 'error' }));
  const shown = list && (all ? list : list.slice(0, 10));
  const [sure, setSure] = useState(false);
  const wyczysc = () => api('/api/errors', { method: 'DELETE' }).then(() => { setList([]); setSure(false); toast('Log wyczyszczony', { tone: 'ok' }); }, (e) => setErr(msg(e)));
  return (
    <Card title="Log błędów" icon={Bug} hint="Najnowsze na górze. Skopiuj i wyślij, gdy coś nie działa.">
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={() => void load()}>Odśwież</Button>
        {!!list?.length && <Button size="sm" variant="secondary" onClick={() => void copy(list.map(text).join('\n\n'))}><Copy className="h-4 w-4" />Kopiuj wszystko</Button>}
        {!!list?.length && <Button size="sm" variant={sure ? 'danger' : 'ghost'} className={cn(!sure && 'text-danger')} onClick={() => (sure ? void wyczysc() : setSure(true))}><Trash className="h-4 w-4" />{sure ? 'Na pewno wyczyścić?' : 'Wyczyść log'}</Button>}
      </div>
      {err && <p className="text-sm text-danger">{err}</p>}
      {list === null && !err ? <Skeleton className="h-24" /> : list?.length === 0 ? <p className="text-sm text-ink-2">Brak błędów.</p> : (
        <ol className="divide-y divide-rule rounded-[4px] border border-line">
          {shown!.map((e) => {
            const [first, ...rest] = String(e.message).split('\n');
            return (
              <li key={e.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 px-3 py-2">
                <div className="min-w-0">
                  <p className="text-xs text-ink-2"><time dateTime={e.at}>{fmtWhen(e.at)}</time> · <span className="font-semibold">{e.where}</span></p>
                  <p className="text-sm font-semibold break-words">{first}</p>
                  {rest.length > 0 && (
                    <details className="text-xs text-ink-2"><summary className="cursor-pointer py-1">Szczegóły</summary><pre className="overflow-x-auto whitespace-pre-wrap break-all">{rest.join('\n')}</pre></details>
                  )}
                </div>
                <Button variant="ghost" size="sm" aria-label="Kopiuj błąd" onClick={() => void copy(text(e))} className="w-10 px-0 text-ink-2"><Copy className="h-5 w-5 shrink-0" /></Button>
              </li>
            );
          })}
        </ol>
      )}
      {list && list.length > 10 && !all && <Button variant="ghost" onClick={() => setAll(true)}>Pokaż wszystkie ({list.length})</Button>}
    </Card>
  );
}

const DICT_LABEL: Record<string, string> = {
  status_zlecenia: 'Statusy zleceń', status_leada: 'Statusy leadów', kategoria: 'Kategorie', ekipa: 'Ekipy', zrodlo: 'Źródła leadów',
  kod_nieobecnosci: 'Kody nieobecności', grupa_zadan: 'Grupy zadań', status_zadania: 'Statusy zadań', rodzaj_zlecenia: 'Rodzaje zleceń',
  status_zakupu: 'Statusy zakupów', dzien_wolny: 'Dni wolne (RRRR-MM-DD)', czynnosc_serwisowa: 'Czynności serwisowe',
  kategoria_kosztu: 'Kategorie kosztów',
};
// Wartości, na których polega aplikacja (pozycja albo nazwa).
const DICT_HINT: Record<string, string> = {
  status_leada: '4. wartość oznacza lead przyjęty („Zrób zlecenie” → Przyjęta).',
  status_zadania: '„Zrobione” zamyka zadanie, więc tej nazwy nie można zmienić; pierwsza wartość to status nowego zadania.',
  status_zakupu: 'Dokładnie dwie wartości: pierwsza = do kupienia, druga = „Kupione” (tej nazwy nie można zmienić).',
  kod_nieobecnosci: 'Przy każdym kodzie wybierz, jak liczą go Płace. Nazwę możesz zmieniać dowolnie – rozliczenia się nie zmienią.',
  ekipa: '„mieszane” to zlecenie dla kilku ekip.',
  dzien_wolny: 'Dodatkowe dni wolne poza świętami, np. 2026-12-24.',
  kategoria: 'Cykl serwisu: ile miesięcy do następnego serwisu w nowej teczce kategorii (puste = bez cyklu).',
};
const GRUPA_LABEL: Record<string, string> = { aktualne: 'Aktualne', pozniej: 'Na później', zamkniete: 'Zamknięte' };
const WITH_GRUPA = new Set(['status_zlecenia', 'status_leada']);
const WITH_KOLOR = new Set(['kategoria', 'kod_nieobecnosci']);
type Item = { key: string; id?: string; wartosc: string; grupa: string | null; kolor: string | null; platne: boolean | null; kategoria?: string | null; cyklMies?: number | null };
/** Czynność serwisowa jest unikalna w swojej kategorii (jak na serwerze). */
const dictKey = (rodzaj: string, x: { wartosc: string; kategoria?: string | null }) => (rodzaj === 'czynnosc_serwisowa' ? `${x.kategoria ?? ''}\u0000${x.wartosc}` : x.wartosc);

/** Edytor słowników: pełna lista wartości rodzaju, zapis jednym PUT (usunięte znikają miękko). */
function Dictionaries() {
  const dict = useEntities('dict');
  const [rodzaj, setRodzaj] = useState<string>('kategoria');
  const saved = useMemo(() => dict.filter((d) => d.rodzaj === rodzaj).sort((a, b) => a.kolejnosc - b.kolejnosc)
    .map((d): Item => ({ key: d.id, id: d.id, wartosc: d.wartosc, grupa: d.grupa ?? null, kolor: d.kolor ?? null, platne: d.platne ?? null, kategoria: d.kategoria ?? (rodzaj === 'kod_nieobecnosci' ? rodzajZNazwy(d.wartosc) : null), cyklMies: d.cyklMies ?? null })), [dict, rodzaj]);
  const [items, setItems] = useState<Item[] | null>(null); // null = bez zmian (pokazujemy zapisane)
  const [nowa, setNowa] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  // 409: usuwana wartość w użyciu → okno „Zamień na” (`zamien` = wybrane już zamiany tego zapisu)
  const [swap, setSwap] = useState<{ value: string; count: number; zamien: Record<string, string> } | null>(null);
  const [na, setNa] = useState('');
  const kats = useMemo(() => dict.filter((d) => d.rodzaj === 'kategoria').sort((a, b) => a.kolejnosc - b.kolejnosc).map((d) => d.wartosc as string), [dict]);
  const [kat, setKat] = useState<string>(''); // czynności serwisowe: lista jednej kategorii
  const czyn = rodzaj === 'czynnosc_serwisowa';
  const katNow = kat || kats[0] || '';
  const list = items ?? saved;
  const shown = list.map((x, i) => ({ x, i })).filter(({ x }) => !czyn || x.kategoria === katNow);
  /** Przesunięcie w widocznej liście (czynności: w obrębie kategorii). */
  const moveShown = (k: number, d: -1 | 1) => { const a = shown[k]!.i, b = shown[k + d]!.i; const next = [...list]; [next[a], next[b]] = [next[b]!, next[a]!]; edit(next); };
  const edit = (next: Item[]) => { setItems(next); setErr(''); };
  const patch = (i: number, p: Partial<Item>) => edit(list.map((x, k) => (k === i ? { ...x, ...p } : x)));
  /** „Zrobione” / „Kupione” – serwer odrzuca zmianę nazwy i usunięcie. */
  const stala = (x: Item) => !!x.id && saved.find((d) => d.id === x.id)?.wartosc === STALE_WARTOSCI[rodzaj as DictRodzaj];
  const switchTo = (r: string) => { setRodzaj(r); setItems(null); setErr(''); setNowa(''); setSwap(null); };

  function add(e: FormEvent) {
    e.preventDefault();
    const w = nowa.trim();
    if (!w) return;
    // rozpoznany z nazwy; nierozpoznany trzeba wybrać (inaczej np. „Chorobowe” liczyłoby się po cichu jako dzień pracy)
    const zNazwy = rodzaj === 'kod_nieobecnosci' ? rodzajZNazwy(w) : 'praca';
    const kategoria = czyn ? katNow : zNazwy === 'praca' ? null : zNazwy;
    if (czyn && !kategoria) return;
    if (list.some((x) => dictKey(rodzaj, x) === dictKey(rodzaj, { wartosc: w, kategoria }))) return setErr('Taka wartość już jest');
    edit([...list, { key: `n${Date.now()}`, wartosc: w, grupa: WITH_GRUPA.has(rodzaj) ? 'aktualne' : null, kolor: WITH_KOLOR.has(rodzaj) ? '#8896a5' : null, platne: rodzaj === 'kod_nieobecnosci' ? true : null, kategoria, cyklMies: null }]);
    setNowa('');
  }
  async function save(zamien: Record<string, string> = {}) {
    const vals = list.map((x) => x.wartosc.trim());
    if (vals.some((v) => !v)) return setErr('Wartość nie może być pusta');
    if (new Set(list.map((x, i) => dictKey(rodzaj, { ...x, wartosc: vals[i]! }))).size !== vals.length) return setErr('Wartości w słowniku muszą być różne');
    const bez = rodzaj === 'kod_nieobecnosci' && list.find((x) => !x.kategoria);
    if (bez) return setErr(`Wybierz, jak Płace mają liczyć kod „${bez.wartosc}”`);
    setBusy(true);
    try {
      const rows = await api<Rec[]>(`/api/dict/${rodzaj}`, { method: 'PUT', json: { opId: newId(), zamien, items: list.map((x, i) => ({ id: x.id, wartosc: vals[i], grupa: x.grupa, kolor: x.kolor, platne: x.platne, kategoria: x.kategoria, cyklMies: x.cyklMies })) } });
      const keep = new Set(rows.map((r) => r.id));
      for (const d of dict) if (d.rodzaj === rodzaj && !keep.has(d.id)) store.remove('dict', d.id);
      for (const r of rows) store.put('dict', r);
      setItems(null);
      setSwap(null);
      toast('Słownik zapisany', { tone: 'ok' });
    } catch (x) {
      const b = x instanceof ApiError ? (x.body as { error?: string; value?: string; count?: number } | null) : null;
      if (b?.error === 'WARTOSC_W_UZYCIU' && b.value) {
        setSwap({ value: b.value, count: b.count ?? 0, zamien });
        setNa('');
      } else { setSwap(null); setErr(msg(x)); }
    }
    setBusy(false);
  }

  return (
    <Card title="Słowniki" icon={BookOpen} hint="Listy wyboru w formularzach. Zmiana nazwy zmienia ją też we wszystkich zapisanych rekordach. Usuwając wartość w użyciu, wybierasz, na co ją zamienić.">
      <Field label="Słownik">{(id) => <Select id={id} value={rodzaj} onValueChange={switchTo} options={DICT_RODZAJE.filter((r) => r !== 'status_zlecenia').map((r) => ({ value: r, label: DICT_LABEL[r] ?? r }))} />}</Field>
      {DICT_HINT[rodzaj] && <p className="rounded-[4px] bg-action/8 px-3 py-2 text-sm">{DICT_HINT[rodzaj]}</p>}
      {czyn && <Field label="Kategoria" hint="Lista do odhaczenia we wpisie serwisowym tej kategorii.">{(id, d) => <Select id={id} aria-describedby={d} value={katNow || undefined} onValueChange={(k) => { setKat(k); setErr(''); }} options={kats.map((k) => ({ value: k, label: k }))} />}</Field>}
      <ol className="divide-y divide-rule rounded-[4px] border border-line" aria-label={`Wartości: ${DICT_LABEL[rodzaj]}${czyn ? `, ${katNow}` : ''}`}>
        {shown.map(({ x, i }, k) => (
          <li key={x.key} className="grid gap-2 p-2">
            <div className="grid grid-cols-[auto_minmax(0,1fr)_auto_auto_auto] items-center gap-0.5 min-[560px]:gap-1">
              {WITH_KOLOR.has(rodzaj) && (
                <input type="color" aria-label={`Kolor: ${x.wartosc}`} value={x.kolor ?? '#8896a5'} onChange={(e) => patch(i, { kolor: e.target.value })}
                  className="h-10 w-9 min-[560px]:w-10 cursor-pointer rounded-[4px] border border-line bg-card p-1" />
              )}
              <Input aria-label={`Wartość ${i + 1}`} value={x.wartosc} onChange={(e) => patch(i, { wartosc: e.target.value })} disabled={stala(x)} className={cn('h-11', !WITH_KOLOR.has(rodzaj) && 'col-span-2')} />
              <Button variant="ghost" size="iconTight" aria-label={`W górę: ${x.wartosc}`} disabled={k === 0} onClick={() => moveShown(k, -1)}><ArrowUp className="h-5 w-5" /></Button>
              <Button variant="ghost" size="iconTight" aria-label={`W dół: ${x.wartosc}`} disabled={k === shown.length - 1} onClick={() => moveShown(k, 1)}><ArrowDown className="h-5 w-5" /></Button>
              <Button variant="ghost" size="iconTight" aria-label={`Usuń: ${x.wartosc}`} disabled={stala(x)} onClick={() => edit(list.filter((_, k) => k !== i))} className="ml-3.5 text-danger"><Trash className="h-5 w-5" /></Button>
            </div>
            {rodzaj === 'kategoria' && (
              <label className="flex min-h-10 items-center gap-2 pl-1 text-sm font-semibold">
                Cykl serwisu
                <Input inputMode="numeric" aria-label={`Cykl serwisu (miesiące): ${x.wartosc}`} value={x.cyklMies ?? ''} placeholder="brak" onChange={(e) => { const v = e.target.value.replace(/\D/g, '').slice(0, 3); patch(i, { cyklMies: Math.min(120, Number(v)) || null }); }} className="h-10 w-20 text-center" />
                <span className="font-normal text-ink-2">mies.</span>
              </label>
            )}
            {(WITH_GRUPA.has(rodzaj) || rodzaj === 'kod_nieobecnosci') && (
              <div className="flex flex-wrap items-center gap-3 pl-1">
                {WITH_GRUPA.has(rodzaj) && (
                  <div className="w-48"><Select aria-label={`Grupa: ${x.wartosc}`} value={x.grupa ?? 'aktualne'} onValueChange={(grupa) => patch(i, { grupa })} options={DICT_GRUPY.map((g) => ({ value: g, label: GRUPA_LABEL[g] ?? g }))} className="h-10 text-sm" /></div>
                )}
                {rodzaj === 'kod_nieobecnosci' && (
                  <div className="w-64"><Select aria-label={`W Płacach: ${x.wartosc}`} value={x.kategoria ?? undefined} onValueChange={(kategoria) => patch(i, { kategoria })} placeholder="Jak liczyć w Płacach?" options={RODZAJE_KODU.map((r) => ({ value: r, label: RODZAJ_KODU_LABEL[r] }))} className="h-10 text-sm" /></div>
                )}
              </div>
            )}
          </li>
        ))}
        {!shown.length && <li className="text-sm text-ink-2">{czyn ? `Brak czynności dla kategorii ${katNow}.` : 'Pusty słownik.'}</li>}
      </ol>
      {czyn && !katNow ? <p className="text-sm text-ink-2">Najpierw dodaj kategorię w słowniku „Kategorie” – każda czynność należy do kategorii.</p> : (
        <form onSubmit={add} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
          <Input aria-label="Nowa wartość" value={nowa} onChange={(e) => setNowa(e.target.value)} placeholder="Nowa wartość" />
          <Button type="submit" variant="secondary"><Plus className="h-5 w-5" weight="bold" />Dodaj</Button>
        </form>
      )}
      {err && <p role="alert" className="text-sm font-semibold text-danger">{err}</p>}
      <div className="flex flex-wrap justify-end gap-3 border-t border-line pt-4">
        {items && <Button variant="secondary" onClick={() => switchTo(rodzaj)}>Cofnij zmiany</Button>}
        <Button onClick={() => void save()} disabled={!items || busy}>{busy ? 'Zapisywanie…' : 'Zapisz słownik'}</Button>
      </div>
      {swap && (
        <Dialog open onOpenChange={(o) => !o && setSwap(null)}>
          <Sheet title="Wartość w użyciu" description={`Wartość „${swap.value}” jest użyta w ${swap.count} ${swap.count === 1 ? 'miejscu' : 'miejscach'}. Wszędzie dostanie wybraną wartość, potem zostanie usunięta.`}>
            <form onSubmit={(e) => { e.preventDefault(); if (na) void save({ ...swap.zamien, [swap.value]: na }); }} className="grid gap-4">
              <Field label="Zamień na">{(id) => <Select id={id} value={na || undefined} onValueChange={setNa} placeholder="Wybierz wartość"
                options={list.map((x) => x.wartosc.trim()).filter((v) => v && v !== swap.value).map((v) => ({ value: v, label: v }))} />}</Field>
              <div className="flex flex-wrap justify-end gap-3 border-t border-line pt-4">
                <Button variant="secondary" onClick={() => setSwap(null)}>Anuluj</Button>
                <Button type="submit" variant="danger" disabled={!na || busy}>{busy ? 'Zapisywanie…' : 'Zamień i usuń'}</Button>
              </div>
            </form>
          </Sheet>
        </Dialog>
      )}
    </Card>
  );
}
