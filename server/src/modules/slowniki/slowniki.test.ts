import { describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { addUser, loginCookie, testDeps } from '../../test-utils.js';
import { changes, firmy } from '../../core/schema-base.js';
import { modules } from '../index.js';
import { seedBase } from './seed.js';
import { groupOf, list } from './service.js';
import { newId } from '@etner/shared';
import { create as newClient } from '../klienci/service.js';
import { save as saveJob, get as getJob } from '../zlecenia/service.js';
import { save as saveLead, get as getLead } from '../leady/service.js';
import { get as getUser, createPerson } from '../uzytkownicy/service.js';
import { scheduleEntries } from '../harmonogram/schema.js';
import { dict } from './schema.js';
import { and, eq } from 'drizzle-orm';

async function setup() {
  const deps = testDeps();
  seedBase(deps.db);
  const app = createApp(deps, modules);
  const a = addUser(deps, { role: 'admin' });
  const w = addUser(deps);
  return { deps, app, admin: await loginCookie(app, a.login), worker: await loginCookie(app, w.login) };
}
const put = (app: any, rodzaj: string, cookie: string, items: unknown[], extra: object = {}) =>
  app.request(`/api/dict/${rodzaj}`, { method: 'PUT', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ items, ...extra }) });

describe('statusy zleceń', () => {
  it('są stałe: PUT /api/dict/status_zlecenia → 403, wartości bez zmian', async () => {
    const { deps, app, admin } = await setup();
    const n = list(deps.db, 'status_zlecenia').length;
    expect((await put(app, 'status_zlecenia', admin, [{ wartosc: 'Nowe', grupa: 'aktualne' }])).status).toBe(403);
    expect(list(deps.db, 'status_zlecenia')).toHaveLength(n);
  });
});

describe('seed', () => {
  it('jest idempotentny i tworzy firmę ETNER', async () => {
    const { deps } = await setup();
    const n = list(deps.db, 'status_zlecenia').length;
    seedBase(deps.db);
    expect(list(deps.db, 'status_zlecenia')).toHaveLength(n);
    const f = deps.db.select().from(firmy).all();
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ skrot: 'ETNER', prefiksZ: 'Z', prefiksL: 'L' });
    expect(list(deps.db, 'status_leada')[3]!.wartosc).toBe('Przyjęta');
    // 19i: kategorie z arkusza Firma_2026, każda z kolorem (legenda harmonogramu)
    expect(list(deps.db, 'kategoria').map((r) => [r.wartosc, r.kolor])).toEqual([
      ['Elektryka', '#0070ab'], ['Fotowoltaika', '#c4501b'], ['Rekuperacja', '#2e7d32'], ['Klimatyzacja', '#7b1fa2'],
      ['Alarmy i monitoring', '#455a64'], ['Smart home', '#00838f'], ['Sprzedaż', '#6d4c41'], ['Inne', '#f9a825']]);
  });
});

describe('seedModul3', () => {
  const KAT = ['Materiały i towary', 'Narzędzia i wyposażenie', 'Paliwo', 'Samochody (części, serwis, opłaty)', 'Księgowość i biuro', 'Telefon i internet',
    'Szkolenia', 'Badania i BHP pracowników', 'Amortyzacja', 'Płace z listy płac (w arkuszach pracowników)', 'Podatki i składki właściciela', 'Inne', 'Do wyjaśnienia – błąd w KPiR (nie liczone)'];
  it('istniejąca baza bez kategorii kosztu dostaje 13 wartości raz, z wpisami w changes', async () => {
    const { deps } = await setup();
    deps.db.delete(dict).where(eq(dict.rodzaj, 'kategoria_kosztu')).run();
    expect(list(deps.db, 'kategoria_kosztu')).toHaveLength(0);
    seedBase(deps.db);
    expect(list(deps.db, 'kategoria_kosztu').map((r) => r.wartosc)).toEqual(KAT);
    expect(deps.db.select().from(changes).where(eq(changes.entity, 'dict')).all().length).toBeGreaterThanOrEqual(12);
    seedBase(deps.db);
    expect(list(deps.db, 'kategoria_kosztu')).toHaveLength(13);
  });
  it('baza z kategoriami bez „Podatki i składki właściciela” dostaje ją raz (na końcu)', async () => {
    const { deps } = await setup();
    deps.db.delete(dict).where(and(eq(dict.rodzaj, 'kategoria_kosztu'), eq(dict.wartosc, 'Podatki i składki właściciela'))).run();
    seedBase(deps.db);
    seedBase(deps.db);
    const w = list(deps.db, 'kategoria_kosztu').map((r) => r.wartosc);
    expect(w.filter((x) => x === 'Podatki i składki właściciela')).toHaveLength(1);
    expect(w.at(-1)).toBe('Podatki i składki właściciela');
  });
});

describe('słowniki', () => {
  it('groupOf zwraca grupę statusu', async () => {
    const { deps } = await setup();
    expect(groupOf(deps.db, 'status_zlecenia', 'Rozliczone')).toBe('zamkniete');
    expect(groupOf(deps.db, 'status_zlecenia', 'Na później')).toBe('pozniej');
    expect(groupOf(deps.db, 'status_zlecenia', 'Nowe')).toBe('aktualne');
    expect(groupOf(deps.db, 'status_zlecenia', 'Nie ma')).toBeNull();
    expect(groupOf(deps.db, 'status_zlecenia', 'Do rozliczenia')).toBe('aktualne'); // zawsze aktywne, nawet gdy w słowniku „zamknięte”
  });

  it('pracownik czyta, ale nie zapisuje (403)', async () => {
    const { app, worker } = await setup();
    expect((await app.request('/api/dict', { headers: { cookie: worker } })).status).toBe(200);
    expect((await put(app, 'ekipa', worker, [{ wartosc: 'x' }])).status).toBe(403);
    expect((await app.request('/api/dict')).status).toBe(401);
  });

  it('PUT podmienia listę: zachowuje id, usuwa miękko, zmienia kolejność, pracownik widzi zmiany', async () => {
    const { deps, app, admin, worker } = await setup();
    const before = list(deps.db, 'ekipa');
    const marek = before.find((r) => r.wartosc === 'ekipa Marek')!;
    const res = await put(app, 'ekipa', admin, [{ wartosc: 'ekipa Marek' }, { wartosc: 'ekipa Nowa' }]);
    expect(res.status).toBe(200);
    const after = list(deps.db, 'ekipa');
    expect(after.map((r) => r.wartosc)).toEqual(['ekipa Marek', 'ekipa Nowa']);
    expect(after[0]!.id).toBe(marek.id);
    const ch = (await (await app.request('/api/changes?since=0', { headers: { cookie: worker } })).json()) as any;
    expect(ch.changes.filter((c: any) => c.entity === 'dict').map((c: any) => c.action).sort()).toEqual(['create', 'delete', 'delete', 'update']);
    expect((await put(app, 'ekipa', admin, [{ wartosc: 'a' }, { wartosc: 'a' }])).status).toBe(400);
    expect((await put(app, 'nieznany', admin, [])).status).toBe(400);
  });

  it('zmiana nazwy po id idzie do rekordów: zlecenie zostaje zamknięte, lead zamknięty, ekipa użytkownika i kod w harmonogramie', async () => {
    const { deps, app, admin, worker } = await setup();
    const db = deps.db;
    const w = addUser(deps, { ekipa: 'ekipa Marek' });
    const k = newClient(db, w.user.id, { typ: 'osoba', nazwa: 'Nowak', telefony: [], emaile: [], nip: '', notatki: '', site: undefined });
    const job = saveJob(db, w.user.id, { clientId: k.client.id, status: 'Rozliczone', kategoria: 'Elektryka', ekipa: 'ekipa Marek', rodzaj: 'serwis' })!;
    const lead = saveLead(db, w.user.id, { temat: 'X', status: 'Przyjęta', zrodlo: 'Telefon' })!;
    const p = createPerson(db, w.user.id, { nazwa: 'Marek', userId: w.user.id });
    const t = new Date().toISOString();
    const entryId = newId();
    db.insert(scheduleEntries).values({ id: entryId, dzien: '2026-10-22', personId: p.id, rodzaj: 'kod', kod: 'L4', createdAt: t, updatedAt: t }).run();
    const items = (rodzaj: string, from: string, to: string) => list(db, rodzaj as never).map((r) => ({ id: r.id, wartosc: r.wartosc === from ? to : r.wartosc, grupa: r.grupa, kolor: r.kolor, platne: r.platne }));
    for (const [rodzaj, from, to] of [['status_leada', 'Przyjęta', 'Wygrana'], ['ekipa', 'ekipa Marek', 'ekipa Marka'],
      ['kod_nieobecnosci', 'L4', 'Chorobowe'], ['kategoria', 'Elektryka', 'Elektryczne'], ['zrodlo', 'Telefon', 'Telefonicznie']] as const) {
      expect((await put(app, rodzaj, admin, items(rodzaj, from, to))).status).toBe(200);
    }
    expect(getJob(db, job.id)).toMatchObject({ status: 'Rozliczone', kategoria: 'Elektryczne', ekipa: 'ekipa Marka' }); // statusy zleceń stałe (403)
    expect(getLead(db, lead.id)).toMatchObject({ status: 'Wygrana', zrodlo: 'Telefonicznie' });
    expect(groupOf(db, 'status_leada', 'Wygrana')).toBe('zamkniete');
    expect(getUser(db, w.user.id)!.ekipa).toBe('ekipa Marka');
    expect(db.select().from(scheduleEntries).where(eq(scheduleEntries.id, entryId)).get()!.kod).toBe('Chorobowe');

    // zmiany w changes (pracownik widzi swoje konto bez password_hash)
    const ch = (await (await app.request('/api/changes?since=0', { headers: { cookie: worker } })).json()) as any;
    expect(ch.changes.some((c: any) => c.entity === 'schedule_entries' && c.data?.kod === 'Chorobowe')).toBe(true);
    const wc = await loginCookie(app, w.login);
    const own = (await (await app.request('/api/changes?since=0', { headers: { cookie: wc } })).json()) as any;
    const u = own.changes.filter((c: any) => c.entity === 'users' && c.id === w.user.id).at(-1);
    expect(u.data.ekipa).toBe('ekipa Marka');
    expect(JSON.stringify(own.changes)).not.toContain('passwordHash');

    // zamiana na nazwę innej bieżącej wartości: 400
    expect((await put(app, 'ekipa', admin, items('ekipa', 'ekipa Bartek', 'mieszane'))).status).toBe(400);
  });

  it('usunięcie używanej wartości: 409 WARTOSC_W_UZYCIU; pusta lista statusów 400; zakupy dokładnie 2 statusy', async () => {
    const { deps, app, admin } = await setup();
    const w = addUser(deps, { ekipa: 'ekipa Bartek' });
    const keep = list(deps.db, 'ekipa').filter((r) => r.wartosc !== 'ekipa Bartek').map((r) => ({ id: r.id, wartosc: r.wartosc }));
    const res = await put(app, 'ekipa', admin, keep);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'WARTOSC_W_UZYCIU', value: 'ekipa Bartek', count: 1 });
    expect(list(deps.db, 'ekipa').map((r) => r.wartosc)).toContain('ekipa Bartek'); // nic się nie zmieniło
    expect(getUser(deps.db, w.user.id)!.ekipa).toBe('ekipa Bartek');
    expect((await put(app, 'ekipa', admin, [...keep, { wartosc: 'ekipa Bartek' }])).status).toBe(200); // bez id, po tekście: zostaje
    for (const r of ['status_leada', 'status_zadania', 'status_zakupu']) expect((await put(app, r, admin, [])).status).toBe(400);
    expect((await put(app, 'status_zakupu', admin, [{ wartosc: 'Do kupienia' }, { wartosc: 'Zamówione' }, { wartosc: 'Kupione' }])).status).toBe(400);
    expect((await put(app, 'grupa_zadan', admin, [])).status).toBe(200);
  });

  it('kod nieobecności: zmiana nazwy zapamiętuje dotychczasowy rodzaj w Płacach, wybrany rodzaj wygrywa, nieznany 400', async () => {
    const { deps, app, admin } = await setup();
    const items = (zm: Record<string, object>) => list(deps.db, 'kod_nieobecnosci').map((r) => ({ id: r.id, wartosc: r.wartosc, platne: r.platne, kolor: r.kolor, ...zm[r.wartosc] }));
    const rodzaje = () => Object.fromEntries(list(deps.db, 'kod_nieobecnosci').map((r) => [r.wartosc, r.kategoria]));
    expect((await put(app, 'kod_nieobecnosci', admin, [...items({ urlop: { wartosc: 'Wypoczynkowy' }, L4: { wartosc: 'Chorobowe' } }), { wartosc: 'opieka', kategoria: 'L4' }])).status).toBe(200);
    expect(rodzaje()).toMatchObject({ Wypoczynkowy: 'wypoczynkowy', Chorobowe: 'L4', szkolenie: 'praca', wolne: 'wolne', UŻ: 'naZadanie', opieka: 'L4' });
    expect((await put(app, 'kod_nieobecnosci', admin, items({ Chorobowe: { wartosc: 'praca zdalna' }, szkolenie: { kategoria: 'wolne' } }))).status).toBe(200); // bez rodzaju (starsza wersja aplikacji): zostaje zapisany
    expect(rodzaje()).toMatchObject({ 'praca zdalna': 'L4', szkolenie: 'wolne' });
    expect((await put(app, 'kod_nieobecnosci', admin, items({ szkolenie: { kategoria: 'xyz' } }))).status).toBe(400);
  });

  it('„Zrobione” i „Kupione”: bez zmiany nazwy, usunięcia i pierwszego miejsca; reszta statusów zadań dowolna', async () => {
    const { deps, app, admin } = await setup();
    const items = (rodzaj: 'status_zadania' | 'status_zakupu', from = '', to = '') => list(deps.db, rodzaj).map((r) => ({ id: r.id, wartosc: r.wartosc === from ? to : r.wartosc }));
    expect((await put(app, 'status_zadania', admin, items('status_zadania', 'Zrobione', 'Gotowe'))).status).toBe(400);
    expect((await put(app, 'status_zadania', admin, items('status_zadania').filter((x) => x.wartosc !== 'Zrobione'))).status).toBe(400);
    expect((await put(app, 'status_zadania', admin, items('status_zadania').reverse())).status).toBe(400);
    expect((await put(app, 'status_zakupu', admin, items('status_zakupu', 'Kupione', 'Mamy'))).status).toBe(400);
    expect((await put(app, 'status_zakupu', admin, items('status_zakupu').reverse())).status).toBe(400);
    expect((await put(app, 'status_zadania', admin, [...items('status_zadania', 'W toku', 'W trakcie'), { wartosc: 'Czeka' }])).status).toBe(200);
    expect((await put(app, 'status_zakupu', admin, items('status_zakupu', 'Do kupienia', 'Kupić'))).status).toBe(200);
  });

  it('usunięcie z zamianą (R59): rekordy wszystkich modułów dostają nową wartość w jednej transakcji, wpisy w changes, opId', async () => {
    const { deps, app, admin, worker } = await setup();
    const db = deps.db;
    const w = addUser(deps, { ekipa: 'ekipa Bartek' });
    const k = newClient(db, w.user.id, { typ: 'osoba', nazwa: 'Nowak', telefony: [], emaile: [], nip: '', notatki: '', site: undefined });
    const job = saveJob(db, w.user.id, { clientId: k.client.id, status: 'Nowe', kategoria: 'Elektryka', ekipa: 'ekipa Bartek', rodzaj: 'serwis' })!;
    const p = createPerson(db, w.user.id, { nazwa: 'Bartek', userId: w.user.id });
    const t = new Date().toISOString();
    const entryId = newId();
    db.insert(scheduleEntries).values({ id: entryId, dzien: '2026-10-22', personId: p.id, rodzaj: 'kod', kod: 'UŻ', createdAt: t, updatedAt: t }).run();
    const without = (rodzaj: string, v: string) => list(db, rodzaj as never).filter((r) => r.wartosc !== v).map((r) => ({ id: r.id, wartosc: r.wartosc, platne: r.platne, kolor: r.kolor }));
    const kody = without('kod_nieobecnosci', 'UŻ');

    // cel spoza słownika albo ta sama wartość: 400, nic się nie zmienia
    expect((await put(app, 'kod_nieobecnosci', admin, kody, { zamien: { UŻ: 'nie ma' } })).status).toBe(400);
    expect((await put(app, 'kod_nieobecnosci', admin, kody, { zamien: { UŻ: 'UŻ' } })).status).toBe(400);
    expect((await put(app, 'kod_nieobecnosci', worker, kody, { zamien: { UŻ: 'urlop' } })).status).toBe(403);
    expect(db.select().from(scheduleEntries).where(eq(scheduleEntries.id, entryId)).get()!.kod).toBe('UŻ');

    const opId = newId();
    const res = await put(app, 'kod_nieobecnosci', admin, kody, { zamien: { UŻ: 'urlop' }, opId });
    expect(res.status).toBe(200);
    expect(list(db, 'kod_nieobecnosci').map((r) => r.wartosc)).not.toContain('UŻ');
    expect(db.select().from(scheduleEntries).where(eq(scheduleEntries.id, entryId)).get()!.kod).toBe('urlop');
    // powtórka tego samego opId (np. z kolejki): ten sam wynik, bez drugiej zmiany
    const n = ((await (await app.request('/api/changes?since=0', { headers: { cookie: admin } })).json()) as any).changes.length;
    expect((await put(app, 'kod_nieobecnosci', admin, kody, { zamien: { UŻ: 'urlop' }, opId })).status).toBe(200);
    expect(((await (await app.request('/api/changes?since=0', { headers: { cookie: admin } })).json()) as any).changes.length).toBe(n);

    // ekipa: użytkownik i zlecenie
    const bartek = list(db, 'ekipa').find((r) => r.wartosc === 'ekipa Bartek')!.id;
    expect((await put(app, 'ekipa', admin, without('ekipa', 'ekipa Bartek'), { zamien: { 'ekipa Bartek': 'ekipa Marek' } })).status).toBe(200);
    expect(getUser(db, w.user.id)!.ekipa).toBe('ekipa Marek');
    expect(getJob(db, job.id)!.ekipa).toBe('ekipa Marek');
    const ch = (await (await app.request('/api/changes?since=0', { headers: { cookie: worker } })).json()) as any;
    expect(ch.changes.some((c: any) => c.entity === 'schedule_entries' && c.id === entryId && c.data?.kod === 'urlop')).toBe(true);
    expect(ch.changes.some((c: any) => c.entity === 'jobs' && c.data?.ekipa === 'ekipa Marek')).toBe(true);
    expect(ch.changes.some((c: any) => c.entity === 'dict' && c.action === 'delete' && c.id === bartek)).toBe(true);
  });

  it('zamiana na wartość, która w tym samym zapisie zmienia nazwę: rekordy dostają nową nazwę', async () => {
    const { deps, app, admin } = await setup();
    const w = addUser(deps, { ekipa: 'ekipa Bartek' });
    const items = list(deps.db, 'ekipa').filter((r) => r.wartosc !== 'ekipa Bartek').map((r) => ({ id: r.id, wartosc: r.wartosc === 'ekipa Marek' ? 'ekipa Marka' : r.wartosc }));
    expect((await put(app, 'ekipa', admin, items, { zamien: { 'ekipa Bartek': 'ekipa Marka' } })).status).toBe(200);
    expect(getUser(deps.db, w.user.id)!.ekipa).toBe('ekipa Marka');
  });
});
