import { dayOf, godzinaPl, newId } from '@etner/shared';
import { useSyncExternalStore } from 'react';
import { api, ApiError } from '../../core/api.js';
import { outbox } from '../../core/outbox.js';
import { toast } from '../../core/ui/toast.js';
import { store, type Rec } from '../../core/store.js';
import { createVia, updateVia } from '../../core/write.js';

const blad = (t: string) => (e: Error) => toast(t, { body: e.message, tone: 'error' });
const mojeTrwajace = (s: { all(e: string): Rec[] }, userId: string) => s.all('time_entries').filter((r) => r.userId === userId && !r.do && !r.deletedAt);

/** Start (serwer sam zatrzymuje trwający wpis o tej godzinie – zmiana zlecenia to ponowny start); `od` = wybrana godzina startu, domyślnie teraz. */
export function start(userId: string, personId: string, jobId: string | null, dzien: string, od?: string): void {
  const at = od ?? new Date().toISOString();
  const id = `tmp-${newId()}`;
  void createVia('time_entries', {
    kind: 'czas-start', url: '/api/time/start', method: 'POST', body: { at, jobId },
    optimistic: (s) => { for (const r of mojeTrwajace(s, userId)) if (r.id !== id) s.put('time_entries', { ...r, do: at, doCz: at }); },
  }, { id, userId, personId, jobId, dzien, od: at, odCz: at, do: null, doCz: null, zrodlo: 'czasomierz', autoStop: false, komentarz: '' }).catch(blad('Nie rozpoczęto pracy'));
}

// Stop niepotwierdzony przez serwer (telefon: localStorage; iPhone potrafi zgubić kolejkę w IndexedDB albo przerwać wysyłkę w tle)
const STOP_KEY = (userId: string) => `czas-stop:${userId}`;
const STOP_TTL = 12 * 3_600_000;
type Pending = { at: string; d: { od?: string; do?: string; komentarz?: string } };
const ls = {
  get: (k: string): Pending | null => { try { const v = JSON.parse(localStorage.getItem(k) ?? 'null') as Pending | null; return v && Date.now() - Date.parse(v.at) < STOP_TTL ? v : null; } catch { return null; } },
  set: (k: string, v: Pending | null) => { try { if (v) localStorage.setItem(k, JSON.stringify(v)); else localStorage.removeItem(k); } catch { /* prywatne okno */ } },
};
const subs = new Set<() => void>();
const changed = () => { for (const f of subs) f(); };
/** Godzina Stopu, który czeka na potwierdzenie serwera (null = brak). */
export const stopCzeka = (userId: string | undefined): string | null => (userId ? ls.get(STOP_KEY(userId))?.at ?? null : null);
export const useStopCzeka = (userId: string | undefined) => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => stopCzeka(userId));

const ok = (r: unknown) => {
  const row = r as Rec | { ok: true } | null;
  if (row && 'id' in row && row.id) { store.put('time_entries', row as Rec); toast(`Zakończono pracę o ${godzinaPl((row as Rec).do as string)}`, { tone: 'ok' }); }
  else toast('Zakończono pracę', { tone: 'ok' });
};
const odrzucony = (e: unknown) => e instanceof ApiError && e.status < 500 && e.status !== 408 && e.status !== 429;

/** Wysyła Stop: przy zasięgu od razu do serwera (potwierdzenie na ekranie), bez zasięgu albo po błędzie sieci – kolejka offline. */
function wyslij(userId: string, p: Pending, undo: () => void): void {
  const body = { at: p.at, ...p.d };
  const done = () => { ls.set(STOP_KEY(userId), null); changed(); };
  const fail = (e: unknown) => { undo(); done(); toast('Nie zatrzymano czasu', { body: (e as Error).message, tone: 'error' }); };
  const kolejka = () => void outbox.enqueue({ kind: 'czas-stop', url: '/api/time/stop', method: 'POST', body }).then((r) => { done(); ok(r); }, fail);
  // bez zasięgu albo gdy w kolejce czeka jeszcze Start – Stop musi pójść po nim
  if ((typeof navigator !== 'undefined' && !navigator.onLine) || outbox.pending() > 0) return kolejka();
  api('/api/time/stop', { method: 'POST', json: { ...body, opId: `stop-${userId}-${p.at}` }, timeout: 15_000 })
    .then((r) => { done(); ok(r); }, (e) => (odrzucony(e) ? fail(e) : kolejka()));
}

/** Stop: bez id, więc działa też zanim start dotarł na serwer. `od`/`do` tylko, gdy użytkownik je poprawił. */
export function stop(userId: string, d: { od?: string; do?: string; komentarz?: string }): void {
  const at = new Date().toISOString();
  const undo = store.record((s) => { for (const r of mojeTrwajace(s, userId)) s.put('time_entries', { ...r, od: d.od ?? r.od, do: d.do ?? at, doCz: at, ...(d.komentarz !== undefined && { komentarz: d.komentarz }) }); });
  const p = { at, d };
  ls.set(STOP_KEY(userId), p);
  changed();
  wyslij(userId, p, () => store.undo(undo));
}

/** Po otwarciu aplikacji: Stop zapisany w telefonie, a niepotwierdzony i nie w kolejce – wysyłamy jeszcze raz (zabezpieczenie iPhone). */
export function ponowStop(userId: string | undefined): void {
  const p = userId ? ls.get(STOP_KEY(userId)) : null;
  if (!userId || !p || outbox.pending() > 0) return;
  wyslij(userId, p, () => {});
}

export type Pola = { jobId: string | null; od: string; do: string | null; komentarz: string };
export const dodaj = (d: { jobId: string | null; od: string; do: string; komentarz: string; personId?: string }, tmp: Record<string, unknown>): Promise<unknown> =>
  createVia('time_entries', { kind: 'czas-reczny', url: '/api/time-entries', method: 'POST', body: d, zachowaj: () => true }, { ...tmp, zrodlo: 'reczny', autoStop: false });
/** Poprawka (też pusta = „zatwierdzone”): lokalnie od razu z autorem i czasem jak na serwerze. */
export const popraw = (id: string, body: Record<string, unknown>, meId: string): Promise<unknown> =>
  updateVia('time_entries', id, { ...body, ...(typeof body.od === 'string' && { dzien: dayOf(body.od) }), edytowal: meId, edytowalAt: new Date().toISOString() },
    { kind: 'czas-edit', url: `/api/time-entries/${id}`, method: 'PUT', body });
export const usun = (id: string): Promise<unknown> =>
  outbox.enqueue({ kind: 'czas-del', url: `/api/time-entries/${id}`, method: 'DELETE', optimistic: (s) => s.remove('time_entries', id) });
