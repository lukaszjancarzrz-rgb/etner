import { newOrderedId } from '@etner/shared';
import { del, delMany, getMany, keys, set } from 'idb-keyval';
import { ApiError, api, emit } from './api.js';
import { store as defaultStore, type Store, type Undo } from './store.js';

export type Write = {
  kind: string;
  url: string;
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: Record<string, unknown>;
  /** Pliki: najpierw POST /api/uploads, potem zapis z `uploads: [...]`. */
  files?: Blob[];
  /** Pole z id wysłanych plików: `uploads` (domyślnie, lista), `uploadIds` (lista) albo `uploadId` (pierwszy plik). */
  uploadsAs?: 'uploads' | 'uploadIds' | 'uploadId';
  /**
   * Drugi zapis po pierwszym, w tym samym elemencie kolejki (przetrwa zamknięcie aplikacji): `:id` w `url` = id z odpowiedzi pierwszego,
   * np. POST /api/folders, potem PUT /api/folders/:id. Obietnica kończy się odpowiedzią drugiego.
   */
  next?: { url: string; method: Write['method']; body: Record<string, unknown> };
  /** Zmiana sklepu od razu; cofana automatycznie przy odrzuceniu (4xx). */
  optimistic?: (s: Store) => void;
  rollback?: (s: Store) => void;
  /** Po odrzuceniu (4xx): true = zapis trafia na listę „Nie wysłano”. Domyślnie tylko zapisy z plikami; false, gdy formularz jest otwarty i sam oddaje treść. */
  zachowaj?: () => boolean;
};

/** Element w IndexedDB pod `ob:<opId>` (opId rosnący = kolejność). `uploads[i]` = id już wysłanego pliku `files[i]`. */
type Item = { opId: string; kind: string; url: string; method: string; body: Record<string, unknown>; files: Blob[]; uploads: (string | null)[]; uploadsAs?: Write['uploadsAs']; next?: Write['next']; undo: Undo[] };

// Każdy zapis ma własny klucz: dwie karty nie nadpisują sobie kolejki (brak read-modify-write całej listy).
const PREFIX = 'ob:';
const key = (opId: string) => PREFIX + opId;
const defaultBackoff = (n: number) => Math.min(30_000, 1000 * 2 ** n);
const retryable = (e: unknown) => !(e instanceof ApiError) || e.status >= 500 || e.status === 408 || e.status === 429;

// postęp wysyłania plików osobno (mała lista id), żeby po każdym zdjęciu nie zapisywać od nowa całej paczki zdjęć
const UP = 'obu:';
const upKey = (opId: string) => UP + opId;

async function readAll(): Promise<Item[]> {
  const ks = ((await keys()) as IDBValidKey[]).filter((k): k is string => typeof k === 'string' && k.startsWith(PREFIX)).sort();
  const items = ((await getMany(ks)) as (Item | undefined)[]).filter((i): i is Item => !!i);
  const withFiles = items.filter((i) => i.files.length);
  const prog = withFiles.length ? ((await getMany(withFiles.map((i) => upKey(i.opId)))) as ((string | null)[] | undefined)[]) : [];
  withFiles.forEach((it, n) => { const p = prog[n]; if (p) it.uploads = it.uploads.map((u, i) => u ?? p[i] ?? null); });
  return items;
}

/**
 * Zapis odrzucony przez serwer, zachowany w telefonie pod `obx:<opId>` (lista „Nie wysłano”), dopóki ktoś go nie ponowi albo nie usunie.
 * Bez `url` = same pliki, których serwer nie przyjął (reszta wpisu jest już zapisana).
 */
export type Odrzucony = Omit<Item, 'uploads' | 'undo'> & { error: string; at: string };
const BAD = 'obx:';
async function readBad(): Promise<Odrzucony[]> {
  const ks = ((await keys()) as IDBValidKey[]).filter((k): k is string => typeof k === 'string' && k.startsWith(BAD)).sort();
  return ((await getMany(ks)) as (Odrzucony | undefined)[]).filter((i): i is Odrzucony => !!i);
}
/** Plik nie do przyjęcia (za duży, zły format, uszkodzony) – ponawianie nic nie da. */
const zlyPlik = (e: unknown): e is ApiError => e instanceof ApiError && [400, 413, 415].includes(e.status);
const nazwaPliku = (f: Blob, i: number) => (f instanceof File ? f.name : `plik-${i + 1}.jpg`);

const delItem = (opId: string) => delMany([key(opId), upKey(opId)]);

/** Postęp wysyłania plików bieżącego zapisu (np. zdjęć wpisu): pokazywany u góry ekranu. */
export type UploadProgress = { done: number; total: number } | null;
let progress: UploadProgress = null;
export const uploadProgress = (): UploadProgress => progress;
const setProgress = (p: UploadProgress) => { progress = p; emit('outbox-upload', p); };
const UPLOAD_PARALLEL = 3; // kilka plików naraz: przy 40+ zdjęciach kilka razy szybciej (serwer i tak obrabia po kolei)

export function createOutbox({ store = defaultStore, backoff = defaultBackoff } = {} as { store?: Store; backoff?: (attempt: number) => number }) {
  let count = 0;
  const waiting = new Map<string, { resolve: (v: unknown) => void; reject: (e: unknown) => void; rollback?: (s: Store) => void; zachowaj?: () => boolean }>();
  let bad: Odrzucony[] = [];
  let saves = new Set<Promise<unknown>>(); // enqueue: element jest w IndexedDB, zanim pójdzie do serwera
  let running: Promise<void> | null = null;
  let again = false;
  let stopped = true;
  let attempt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const setCount = (n: number) => { if (n !== count) { count = n; emit('outbox', n); } };
  const readBadList = async () => { bad = await readBad(); emit('outbox-odrzucone'); };
  const refresh = async () => { setCount((await readAll()).length); await readBadList(); };
  const odloz = async (it: Item, error: string, over: Partial<Odrzucony> = {}) => {
    const { uploads: _u, undo: _n, ...rest } = it;
    await set(BAD + it.opId, { ...rest, error, at: new Date().toISOString(), ...over } satisfies Odrzucony);
    await readBadList();
  };

  async function send(it: Item): Promise<unknown> {
    const zle: { i: number; e: ApiError }[] = []; // jedno złe zdjęcie nie zatrzymuje tekstu i pozostałych
    const todo = it.files.map((_, i) => i).filter((i) => !it.uploads[i]);
    if (todo.length) {
      const total = it.files.length;
      setProgress({ done: total - todo.length, total });
      try {
        const worker = async () => {
          for (let i = todo.shift(); i !== undefined; i = todo.shift()) {
            const fd = new FormData();
            fd.append('file', it.files[i]!, nazwaPliku(it.files[i]!, i));
            try {
              it.uploads[i] = (await api<{ uploadId: string }>('/api/uploads', { method: 'POST', body: fd })).uploadId;
            } catch (e) {
              if (!zlyPlik(e) || it.uploadsAs === 'uploadId') throw e;
              zle.push({ i, e });
              continue;
            }
            await set(upKey(it.opId), it.uploads); // po restarcie plik nie pójdzie drugi raz
            setProgress({ done: it.uploads.filter(Boolean).length, total });
          }
        };
        await Promise.all(Array.from({ length: Math.min(UPLOAD_PARALLEL, todo.length) }, worker));
      } finally { setProgress(null); }
    }
    const body: Record<string, unknown> = { ...it.body, opId: it.opId };
    const k = it.uploadsAs ?? 'uploads';
    if (it.files.length) body[k] = k === 'uploadId' ? it.uploads[0] : [...((it.body[k] as string[]) ?? []), ...it.uploads.filter(Boolean)];
    if (!zle.length) return api(it.url, { method: it.method, json: body });
    // bez tekstu i bez żadnego dobrego pliku serwer odrzuci zapis – wtedy właściwym powodem jest plik
    const res = await api(it.url, { method: it.method, json: body }).catch((e: unknown) => { throw retryable(e) || it.uploads.some(Boolean) ? e : zle[0]!.e; });
    const powod = zle.map(({ i, e }) => `${nazwaPliku(it.files[i]!, i)}: ${e.message}`).join(' ');
    await odloz(it, powod, { url: '', body: {}, next: undefined, files: zle.map(({ i }) => it.files[i]!) });
    emit('outbox-failed', { kind: it.kind, title: zle.length > 1 ? 'Zapisano bez części plików' : 'Zapisano bez jednego pliku', message: powod });
    return res;
  }

  /** Wysyła po kolei; stan czytany z IndexedDB przed każdym elementem (inne karty mogły coś dodać lub wysłać). */
  async function drain() {
    for (;;) {
      await Promise.all(saves);
      if (stopped || o.paused) return;
      const all = await readAll();
      setCount(all.length);
      const it = all[0];
      if (!it) return;
      try {
        const res = await send(it);
        attempt = 0;
        if (it.next) {
          // drugi zapis pod kluczem tuż za pierwszym (ta sama kolejność); powtórka pierwszego po restarcie scala serwer po opId
          const id = (res as { id?: string } | null)?.id ?? '';
          const opId = `${it.opId}-2`;
          await set(key(opId), { ...it, opId, url: it.next.url.replace(':id', encodeURIComponent(id)), method: it.next.method, body: it.next.body, files: [], uploads: [], next: undefined });
          await delItem(it.opId);
          const w = waiting.get(it.opId);
          waiting.delete(it.opId);
          if (w) waiting.set(opId, w);
          continue;
        }
        await delItem(it.opId);
        setCount(count - 1);
        waiting.get(it.opId)?.resolve(res);
        waiting.delete(it.opId);
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) {
          o.paused = true;
          emit('session-expired');
          return;
        }
        if (!retryable(e)) {
          const w = waiting.get(it.opId);
          // nikt nie czeka (np. po ponownym otwarciu aplikacji) albo są pliki: treść zostaje w telefonie, nie tylko komunikat
          if (it.method !== 'DELETE' && (w ? w.zachowaj?.() ?? it.files.length > 0 : true)) await odloz(it, (e as Error).message);
          await delItem(it.opId);
          setCount(count - 1);
          waiting.delete(it.opId);
          store.undo(it.undo);
          w?.rollback?.(store);
          if (w) w.reject(e);
          else emit('outbox-failed', { kind: it.kind, message: (e as Error).message });
          continue;
        }
        // sieć / 5xx / 408 / 429: element zostaje, ponawiamy później
        if (!stopped) timer = setTimeout(() => o.kick(), backoff(attempt++));
        return;
      }
    }
  }

  function run(): Promise<void> {
    if (running) { again = true; return running; }
    return (running = loop().finally(() => { running = null; }));
  }

  async function loop() {
    try {
      do {
        again = false;
        // Jedna karta wysyła naraz (Web Locks); bez nich podwójne wysłanie i tak scala serwer po opId.
        const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
        await (locks ? locks.request('etner-outbox', drain) : drain());
      } while (again && !stopped && !o.paused);
    } catch (e) {
      console.error('outbox', e);
      if (!stopped) timer = setTimeout(() => o.kick(), backoff(attempt++));
    }
  }

  const o = {
    paused: false,
    enqueue(w: Write): Promise<unknown> {
      const opId = newOrderedId();
      const undo = w.optimistic ? store.record(w.optimistic) : [];
      const it: Item = { opId, kind: w.kind, url: w.url, method: w.method, body: w.body ?? {}, files: w.files ?? [], uploads: (w.files ?? []).map(() => null), ...(w.uploadsAs && { uploadsAs: w.uploadsAs }), ...(w.next && { next: w.next }), undo };
      const p = new Promise((resolve, reject) => waiting.set(opId, { resolve, reject, rollback: w.rollback, zachowaj: w.zachowaj }));
      const saved = set(key(opId), it);
      saves.add(saved);
      setCount(count + 1);
      void saved.finally(() => { saves.delete(saved); o.kick(); });
      return p;
    },
    pending: () => count,
    /** Lista „Nie wysłano” (ta sama tablica do następnej zmiany). */
    odrzucone: () => bad,
    /** Jeszcze raz ten sam zapis; pliki wysyłane od nowa (niewykorzystane serwer mógł już usunąć). */
    async ponow(opId: string): Promise<unknown> {
      const it = bad.find((b) => b.opId === opId);
      if (!it?.url) return;
      const { error: _e, at: _a, ...rest } = it;
      const p = new Promise((resolve, reject) => waiting.set(opId, { resolve, reject, zachowaj: () => true }));
      await set(key(opId), { ...rest, uploads: rest.files.map(() => null), undo: [] } satisfies Item); // najpierw do kolejki, potem z listy
      await o.odrzuc(opId);
      setCount(count + 1);
      o.kick();
      return p;
    },
    /** Usuwa z listy „Nie wysłano”. */
    async odrzuc(opId: string): Promise<void> { await del(BAD + opId); await readBadList(); },
    /** Wczytuje stan kolejki z IndexedDB i zaczyna wysyłać; promise = licznik wczytany. */
    start(): Promise<void> {
      stopped = false;
      o.kick();
      return refresh();
    },
    /** Tylko licznik (np. sesja wygasła już przy starcie: nic nie wysyłamy). */
    refresh,
    /** Zatrzymuje; promise = żądanie w toku zakończone. */
    async stop() {
      stopped = true;
      clearTimeout(timer);
      await running;
    },
    /** Spróbuj teraz (online, powrót z tła). */
    kick() {
      if (stopped || o.paused) return;
      clearTimeout(timer);
      void run();
    },
    /** Po ponownym zalogowaniu. */
    resume() {
      o.paused = false;
      attempt = 0;
      o.kick();
    },
    /** Wylogowanie / inny użytkownik: kolejka kasowana świadomie. */
    async clear() {
      await Promise.all(saves);
      const ks = ((await keys()) as IDBValidKey[]).filter((k) => typeof k === 'string' && [PREFIX, UP, BAD].some((p) => k.startsWith(p)));
      await delMany(ks);
      saves = new Set();
      setCount(0);
      await readBadList();
    },
  };
  return o;
}
export type Outbox = ReturnType<typeof createOutbox>;

export const outbox = createOutbox();
