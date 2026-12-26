import { describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { addUser, loginCookie, testDeps } from '../../test-utils.js';
import { modules } from '../index.js';
import { seedBase } from '../slowniki/seed.js';
import { createCost } from './service.js';

async function setup() {
  const deps = testDeps();
  seedBase(deps.db);
  const app = createApp(deps, modules);
  const a = addUser(deps, { role: 'admin', name: 'Admin' });
  const w = addUser(deps, { name: 'Pracownik' });
  return { deps, app, admin: await loginCookie(app, a.login), worker: await loginCookie(app, w.login) };
}
const req = (cookie: string, method: string, body?: unknown) =>
  ({ method, headers: { cookie, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });

const plik = {
  format: 'etner-kpir-1', miesiac: '2026-10',
  kpir: { przychod: 5000, towary: 150.5, uboczne: 20, wynagrodzenia: 0, pozostale: 0 },
  koszty: [
    { data: '2026-10-03', nrDokumentu: 'FV/1', kontrahent: 'Hurtownia', opis: 'kable', kategoria: 'Materiały i towary', netto: 100.1, kolumnaKpir: 12 },
    { data: '2026-10-04', nrDokumentu: 'FV/2', kontrahent: 'Stacja', opis: 'paliwo', kategoria: 'Nieznana', netto: 30.3, kolumnaKpir: 13 },
  ],
};

describe('finanse', () => {
  it('przychód: netto/VAT/miesiąc liczy serwer, zmiana sposobu przelicza', async () => {
    const { app, admin } = await setup();
    const r = await (await app.request('/api/revenues', req(admin, 'POST', { sposob: 'vat23', kwotaGr: 12300, dzien: '2026-10-28' }))).json();
    expect(r).toMatchObject({ nettoGr: 10000, vatGr: 2300, miesiac: '2026-10' });
    const u = await (await app.request(`/api/revenues/${r.id}`, req(admin, 'PUT', { sposob: 'bez', innyMiesiac: '2026-11' }))).json();
    expect(u).toMatchObject({ nettoGr: 12300, vatGr: 0, miesiac: '2026-11' });
    expect((await app.request(`/api/revenues/${r.id}`, req(admin, 'DELETE'))).status).toBe(200);
    expect((await app.request(`/api/revenues/${r.id}`, req(admin, 'DELETE'))).status).toBe(200);
    expect((await app.request('/api/revenues/nie-ma', req(admin, 'DELETE'))).status).toBe(404);
  });

  it('przychód z częścią bez faktury: dwa przychody w jednym zapisie, powtórka z kolejki nie dubluje, błąd nie zostawia połowy', async () => {
    const { app, admin } = await setup();
    const body = { opId: 'op-1', sposob: 'vat8', kwotaGr: 10800, dzien: '2026-10-28', nrFaktury: 'FV/7', materialyGr: 500, bezFakturyGr: 3000 };
    for (let i = 0; i < 2; i++) expect(await (await app.request('/api/revenues', req(admin, 'POST', body))).json()).toMatchObject({ sposob: 'vat8', nettoGr: 10000 });
    const rows = async () => (await (await app.request('/api/revenues', req(admin, 'GET'))).json()) as any[];
    expect((await rows()).map((r) => [r.sposob, r.kwotaGr, r.nrFaktury, r.materialyGr, r.miesiac]).sort()).toEqual([['bez', 3000, '', null, '2026-10'], ['vat8', 10800, 'FV/7', 500, '2026-10']]);
    expect((await app.request('/api/revenues', req(admin, 'POST', { ...body, opId: 'op-2', bezFakturyGr: -1 }))).status).toBe(400);
    expect(await rows()).toHaveLength(2);
  });

  it('stawka osobodnia w ustawieniach: domyślnie 0, zapis, brak pola nie zeruje', async () => {
    const { app, admin } = await setup();
    expect(await (await app.request('/api/settings/finanse', req(admin, 'GET'))).json()).toMatchObject({ stawkaOsobodniaGr: 0 });
    await app.request('/api/settings/finanse', req(admin, 'PUT', { autoPrzychod: false, domyslnySposob: 'vat8', stawkaOsobodniaGr: 48000 }));
    await app.request('/api/settings/finanse', req(admin, 'PUT', { autoPrzychod: true, domyslnySposob: 'bez' }));
    expect(await (await app.request('/api/settings/finanse', req(admin, 'GET'))).json()).toEqual({ autoPrzychod: true, domyslnySposob: 'bez', stawkaOsobodniaGr: 48000 });
  });

  it('koszty pracowników: miesiąc → kwota, usunięcie null, zły miesiąc 400, pracownik 403', async () => {
    const { app, admin, worker } = await setup();
    expect(await (await app.request('/api/finanse/place/2026-10', req(admin, 'PUT', { kwotaGr: 1689000 }))).json()).toEqual({ '2026-10': 1689000 });
    await app.request('/api/finanse/place/2026-11', req(admin, 'PUT', { kwotaGr: 100 }));
    expect(await (await app.request('/api/finanse/place/2026-11', req(admin, 'PUT', { kwotaGr: null }))).json()).toEqual({ '2026-10': 1689000 });
    expect(await (await app.request('/api/finanse/place', req(admin, 'GET'))).json()).toEqual({ '2026-10': 1689000 });
    expect((await app.request('/api/finanse/place/2026-13', req(admin, 'PUT', { kwotaGr: 1 }))).status).toBe(400);
    expect((await app.request('/api/finanse/place', req(worker, 'GET'))).status).toBe(403);
  });

  it('pracownik: 403 i brak encji w changes', async () => {
    const { app, admin, worker } = await setup();
    await app.request('/api/revenues', req(admin, 'POST', { sposob: 'bez', kwotaGr: 100, dzien: '2026-10-01' }));
    await app.request('/api/costs/kpir-import?naprawde=1', req(admin, 'POST', plik));
    for (const [m, p, b] of [['GET', '/api/revenues'], ['POST', '/api/revenues', { sposob: 'bez', kwotaGr: 1 }], ['GET', '/api/costs'], ['POST', '/api/costs/kpir-import', plik]] as const) {
      expect((await app.request(p, req(worker, m, b))).status).toBe(403);
    }
    const ch = (await (await app.request('/api/changes?since=0', req(worker, 'GET'))).json()) as { changes: { entity: string }[] };
    expect(ch.changes.filter((x) => ['revenues', 'costs', 'kpir_months'].includes(x.entity))).toEqual([]);
  });

  it('import KPiR: próba, prawdziwy zapis, duplikaty, różnice, nieznana kategoria', async () => {
    const { app, admin } = await setup();
    const imp = async (q = '') => (await app.request(`/api/costs/kpir-import${q}`, req(admin, 'POST', plik))).json();
    const count = async () => ((await (await app.request('/api/costs', req(admin, 'GET'))).json()) as unknown[]);
    const proba = await imp();
    expect(proba).toMatchObject({ dodane: 2, duplikaty: 0 });
    expect(await count()).toHaveLength(0);
    expect(await (await app.request('/api/kpir', req(admin, 'GET'))).json()).toEqual([]);
    expect(await imp('?naprawde=1')).toMatchObject({ dodane: 2, sumy: { 12: 10010, 13: 3030, 14: 0, 15: 0 }, zapisane: { 12: 10010, 13: 3030, 14: 0, 15: 0 }, roznice: { towary: 10010 - 15050, uboczne: 3030 - 2000, wynagrodzenia: 0, pozostale: 0 } });
    const koszty = (await count()) as { kategoria: string; uwagi: string }[];
    expect(koszty).toHaveLength(2);
    expect(koszty.find((k) => k.kategoria === 'Inne')!.uwagi).toContain('kategoria z pliku: Nieznana');
    expect(await (await app.request('/api/kpir', req(admin, 'GET'))).json()).toMatchObject([{ miesiac: '2026-10', towaryGr: 15050 }]);
    expect(await imp('?naprawde=1')).toMatchObject({ dodane: 0, duplikaty: 2 });
    expect(await count()).toHaveLength(2);
  });

  it('import KPiR: identyczne pozycje w pliku wszystkie dodane, ponowny import 0, różnice liczone z zapisanych', async () => {
    const { app, admin } = await setup();
    const dwa = { ...plik, koszty: [plik.koszty[0], plik.koszty[0]] };
    const imp = async (f: unknown) => (await app.request('/api/costs/kpir-import?naprawde=1', req(admin, 'POST', f))).json();
    expect(await imp(dwa)).toMatchObject({ dodane: 2, duplikaty: 0, zapisane: { 12: 20020 } });
    expect(await imp(dwa)).toMatchObject({ dodane: 0, duplikaty: 2, sumy: { 12: 20020 }, zapisane: { 12: 20020 }, roznice: { towary: 20020 - 15050 } });
    // multizbiór: w pliku 3 takie same, w bazie 2 → 1 dodana
    expect(await imp({ ...plik, koszty: [plik.koszty[0], plik.koszty[0], plik.koszty[0]] })).toMatchObject({ dodane: 1, duplikaty: 2, zapisane: { 12: 30030 } });
  });

  it('import KPiR: koszt dodany ręcznie (nr „fv/1 ”) = pozycja „FV/1” z pliku → duplikat; inny ręczny koszt widać w różnicach', async () => {
    const { deps, app, admin } = await setup();
    const reczny = { dzien: '2026-10-03', miesiac: '2026-10', nrDokumentu: 'fv/1 ', kontrahent: '', nip: '', opis: '', kategoria: 'Materiały i towary', nettoGr: 10010, kolumnaKpir: 12 as const, doWyniku: true, uwagi: '' };
    createCost(deps.db, 'u', reczny);
    createCost(deps.db, 'u', { ...reczny, nrDokumentu: '', dzien: '2026-10-20', nettoGr: 500 });
    const r = await (await app.request('/api/costs/kpir-import?naprawde=1', req(admin, 'POST', plik))).json();
    expect(r).toMatchObject({ dodane: 1, duplikaty: 1, sumy: { 12: 10010, 13: 3030 }, zapisane: { 12: 10510, 13: 3030 }, roznice: { towary: 10510 - 15050, uboczne: 3030 - 2000 } });
  });

  it('zmiana nazwy wartości słownika kategoria_kosztu zmienia costs.kategoria', async () => {
    const { app, admin } = await setup();
    await app.request('/api/costs/kpir-import?naprawde=1', req(admin, 'POST', plik));
    const items = ((await (await app.request('/api/dict', req(admin, 'GET'))).json()) as { rodzaj: string; wartosc: string; kategoria?: string }[]).filter((x) => x.rodzaj === 'kategoria_kosztu');
    const nowe = items.map((x) => (x.wartosc === 'Materiały i towary' ? { ...x, wartosc: 'Materiały' } : x));
    const r = await app.request('/api/dict/kategoria_kosztu', req(admin, 'PUT', { items: nowe, zamien: { 'Materiały i towary': 'Materiały' } }));
    expect(r.status).toBe(200);
    expect(((await (await app.request('/api/costs', req(admin, 'GET'))).json()) as { kategoria: string }[]).map((k) => k.kategoria)).toContain('Materiały');
  });

  it('ustawienia: domyślne i zapis', async () => {
    const { app, admin } = await setup();
    expect(await (await app.request('/api/settings/finanse', req(admin, 'GET'))).json()).toEqual({ autoPrzychod: false, domyslnySposob: 'vat8', stawkaOsobodniaGr: 0 });
    const r = await (await app.request('/api/settings/finanse', req(admin, 'PUT', { autoPrzychod: true, domyslnySposob: 'bez' }))).json();
    expect(r).toEqual({ autoPrzychod: true, domyslnySposob: 'bez', stawkaOsobodniaGr: 0 });
  });
});

describe('podatki i składki właściciela (poza KPiR)', () => {
  it('kategoria w słowniku; kolumna 0; zwrot ujemny tylko poza KPiR', async () => {
    const { app, admin } = await setup();
    const kat = await (await app.request('/api/dict?rodzaj=kategoria_kosztu', req(admin, 'GET'))).json().catch(() => null);
    if (Array.isArray(kat)) expect(kat.map((d: { wartosc: string }) => d.wartosc)).toContain('Podatki i składki właściciela');
    const base = { dzien: '2026-11-20', miesiac: '2026-11', nrDokumentu: '', kontrahent: 'ZUS', nip: '', opis: 'Składka zdrowotna', kategoria: 'Podatki i składki właściciela', doWyniku: true, uwagi: '' };
    expect((await app.request('/api/costs', req(admin, 'POST', { ...base, nettoGr: 81_900, kolumnaKpir: 0 }))).status).toBe(200);
    const zwrot = await app.request('/api/costs', req(admin, 'POST', { ...base, opis: 'Zwrot PIT', nettoGr: -150_000, kolumnaKpir: 0 }));
    expect(zwrot.status).toBe(200);
    expect((await app.request('/api/costs', req(admin, 'POST', { ...base, nettoGr: -100, kolumnaKpir: 15 }))).status).toBe(400);
    const z = await zwrot.json();
    expect((await app.request(`/api/costs/${z.id}`, req(admin, 'PUT', { kolumnaKpir: 15 }))).status).toBe(400);
  });
});

