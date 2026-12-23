import { describe, expect, it } from 'vitest';
import { dniZlecen, kontrolaKpir, rozliczoneBezPrzychodu, statystyki, sumaMiesiaca, sumaOkresu, wynikiOkresu, wynikRoku, wynikZlecenia } from './model.js';
import type { Rec } from '../../core/store.js';

describe('rozliczoneBezPrzychodu', () => {
  it('zwraca „Rozliczone” bez przychodu, pomija z przychodem, „Zakończone” i usunięte przychody nie liczą się', () => {
    const jobs = [
      { id: 'a', status: 'Rozliczone' }, { id: 'b', status: ' rozliczone ' }, { id: 'c', status: 'Rozliczone' },
      { id: 'd', status: 'Zakończone' }, { id: 'e', status: 'Rozliczone', deletedAt: 'x' },
    ];
    const revs = [{ id: 'r1', jobId: 'b' }, { id: 'r2', jobId: 'c', deletedAt: 'x' }];
    expect(rozliczoneBezPrzychodu(jobs, revs).map((j) => j.id)).toEqual(['a', 'c']);
  });
});

describe('sumaMiesiaca', () => {
  it('liczy tylko dany miesiąc i pomija usunięte; sam rok sumuje cały rok', () => {
    const rows = [
      { id: '1', miesiac: '2026-10', nettoGr: 100 }, { id: '2', miesiac: '2026-10', nettoGr: 250 },
      { id: '3', miesiac: '2026-11', nettoGr: 999 }, { id: '4', miesiac: '2026-10', nettoGr: 5, deletedAt: 'x' },
    ];
    expect(sumaMiesiaca(rows, '2026-10')).toBe(350);
    expect(sumaMiesiaca(rows, '2026')).toBe(1349);
  });
});

describe('3b: wynik, kontrola KPiR, statystyki', () => {
  const rev = (o: object) => ({ id: Math.random().toString(), dzien: '2026-03-10', innyMiesiac: null, nettoGr: 0, ...o });
  it('wynikRoku: przychód z fakturą/bez, zwrot osobno, koszty do wyniku, płace, narastająco, zlecenie gotówka+FV liczone raz', () => {
    const revenues = [rev({ sposob: 'bez', nettoGr: 1000, jobId: 'j1' }), rev({ sposob: 'vat8', nettoGr: 5000, jobId: 'j1' }), rev({ sposob: 'zwrot', nettoGr: 300, jobId: null, klient: 'US' }),
      rev({ sposob: 'bez', nettoGr: 9999, deletedAt: 'x' }), rev({ sposob: 'bez', nettoGr: 2000, dzien: '2026-04-01', jobId: 'j2' })];
    const costs = [{ id: 'c1', miesiac: '2026-03', nettoGr: 1500, doWyniku: true }, { id: 'c2', miesiac: '2026-03', nettoGr: 700, doWyniku: false }];
    const w = wynikRoku(revenues, costs, { '2026-03': 500 }, '2026');
    expect(w).toHaveLength(13);
    expect(w[2]).toMatchObject({ zFaktura: 5000, bezFaktury: 1000, przychod: 6000, kosztyFirmy: 1500, kosztyPracownikow: 500, wynik: 4000, zlecen: 1, srednia: 6000, zwrotVat: 300, wynikZeZwrotem: 4300 });
    expect(w[3]).toMatchObject({ przychod: 2000, wynik: 2000, narastajaco: 6000 });
    expect(w[12]).toMatchObject({ miesiac: '2026', przychod: 8000, wynik: 6000, zlecen: 2, zwrotVat: 300 });
    // wybrany okres marzec–kwiecień = suma tych miesięcy, marża z sum
    expect(sumaOkresu(w.slice(2, 4), 'okres')).toMatchObject({ przychod: 8000, koszty: 2000, wynik: 6000, marza: 0.75, zlecen: 2, srednia: 4000 });
  });
  it('kontrolaKpir: księga vs aplikacja wg kolumn, puste miesiące pominięte', () => {
    const k = kontrolaKpir([{ id: 'k', miesiac: '2026-03', przychodGr: 5000, towaryGr: 1000, uboczneGr: 0, wynagrodzeniaGr: 0, pozostaleGr: 200 }],
      [rev({ sposob: 'vat23', nettoGr: 5000 }), rev({ sposob: 'bez', nettoGr: 800 })], [{ id: 'c', miesiac: '2026-03', nettoGr: 900, kolumnaKpir: 12, doWyniku: true }, { id: 'w', miesiac: '2026-03', nettoGr: 120_000, kolumnaKpir: 0, doWyniku: true }], '2026'); // kol. 0 (podatki właściciela) poza kontrolą
    expect(k).toHaveLength(1);
    expect(k[0]).toMatchObject({ miesiac: '2026-03', ksiega: { przychod: 5000, towary: 1000, pozostale: 200 }, app: { przychod: 5000, towary: 900, pozostale: 0 } });
  });
  it('statystyki: osobodni wg branży i ekipy, pół dnia, tylko wybrany rok', () => {
    const jobs = [{ id: 'a', kategoria: 'Rekuperacja', ekipa: 'ekipa Bartek' }, { id: 'b', kategoria: 'Elektryka', ekipa: 'ekipa Marek' }];
    const e = (jobId: string, dzien: string, polDnia = false) => ({ id: jobId + dzien + polDnia, jobId, dzien, polDnia });
    const s = statystyki([e('a', '2026-01-02'), e('a', '2026-01-05'), e('b', '2026-01-02', true), e('a', '2025-12-30')], jobs, '2026');
    expect(s.razem).toBe(2.5);
    expect(s.kategorie[0]).toMatchObject({ nazwa: 'Rekuperacja', zlecen: 1, dni: 2, srednio: 2, udzial: 0.8 });
    expect(s.ekipy.find((x) => x.nazwa === 'ekipa Marek')).toMatchObject({ dni: 0.5 });
    expect(s.krzyz.get('Rekuperacja\u0000ekipa Bartek')).toBe(2);
  });
});

describe('3c: wynik zlecenia', () => {
  const revenues = [{ id: 'r1', jobId: 'j', sposob: 'vat8', nettoGr: 1_850_000, materialyGr: 800_000, dzien: '2026-10-01' }, { id: 'r2', jobId: 'j', sposob: 'bez', nettoGr: 150_000, materialyGr: null, dzien: '2026-10-01' },
    { id: 'r3', jobId: 'j', sposob: 'zwrot', nettoGr: 99_999, dzien: '2026-10-01' }, { id: 'r4', jobId: 'j', sposob: 'bez', nettoGr: 5, deletedAt: 'x', dzien: '2026-10-01' }];
  const entries = [{ id: 'e1', jobId: 'j', dzien: '2026-09-01' }, { id: 'e2', jobId: 'j', dzien: '2026-09-02', polDnia: true }, { id: 'e3', jobId: 'inne', dzien: '2026-09-02' }];
  it('przychód − materiały − osobodni × stawka; zwrot VAT i usunięte pominięte', () => {
    expect(wynikZlecenia('j', revenues, entries, () => 48_000)).toMatchObject({ przychod: 2_000_000, materialy: 800_000, dni: 1.5, godziny: 0, robocizna: 72_000, wynik: 1_128_000, marza: 0.564 });
    expect(wynikZlecenia('brak', revenues, entries, () => 48_000)).toMatchObject({ przychod: 0, marza: null });
  });
  it('robocizna z Czasomierza: osoba-miesiąc z wpisami czasu liczona godzinami, reszta dniami harmonogramu', () => {
    const e = [{ id: 'e1', jobId: 'j', personId: 'a', dzien: '2026-09-01' }, { id: 'e2', jobId: 'j', personId: 'b', dzien: '2026-09-01' }];
    const czas = [
      { id: 't1', jobId: 'j', personId: 'a', dzien: '2026-09-01', od: '2026-09-01T05:00:00Z', do: '2026-09-01T13:30:00Z' }, // 8,5 h
      { id: 't2', jobId: null, personId: 'a', dzien: '2026-09-02', od: '2026-09-02T05:00:00Z', do: '2026-09-02T06:00:00Z' }, // bez zlecenia
      { id: 't3', jobId: 'j', personId: 'a', dzien: '2026-09-03', od: '2026-09-03T05:00:00Z', do: null }, // trwa – jeszcze nie liczony
    ];
    const w = wynikZlecenia('j', revenues, e, () => 48_000, { wpisy: czas, godzina: () => 6_000 });
    expect(w).toMatchObject({ dni: 1, godziny: 8.5, robocizna: 48_000 + 8.5 * 6_000 });
  });
});

describe('wyniki zleceń w okresie', () => {
  const jobs = [{ id: 'a', status: 'Zakończone' }, { id: 'b', status: 'Zakończone' }, { id: 'c', status: 'W realizacji' }, { id: 'd', status: 'Zakończone' }];
  const revenues = [{ id: 'r1', jobId: 'a', sposob: 'vat8', nettoGr: 1_000_000, materialyGr: 400_000, dzien: '2026-11-05' }, { id: 'r2', jobId: 'd', sposob: 'vat8', nettoGr: 500_000, materialyGr: 0, dzien: '2026-09-10' }];
  const entries = [
    { id: 'e1', jobId: 'a', personId: 'p', dzien: '2026-10-28' }, { id: 'e2', jobId: 'a', personId: 'p', dzien: '2026-10-29', polDnia: true },
    { id: 'e3', jobId: 'b', personId: 'p', dzien: '2026-11-03' }, { id: 'e4', jobId: 'c', personId: 'p', dzien: '2026-11-04' },
  ];
  const czas = { wpisy: [{ id: 't1', jobId: 'a', personId: 'q', dzien: '2026-10-30', od: '2026-10-30T06:00:00Z', do: '2026-10-30T11:00:00Z' }], godzina: () => 5_000 };
  const o = { od: '2026-11', do: '2026-11', wg: 'faktura' as const, zamkniete: (j: Rec) => j.status === 'Zakończone' };
  it('miesiąc wg faktury, zamknięte bez faktury, roboczodni i wynik na dzień', () => {
    const w = wynikiOkresu(jobs, revenues, entries, () => 40_000, czas, o);
    expect(w.map((x) => x.job.id).sort()).toEqual(['a', 'b']); // c – w realizacji bez faktury; d – faktura we wrześniu
    const a = w.find((x) => x.job.id === 'a')!;
    expect(a).toMatchObject({ miesiac: '2026-11', bezFaktury: false, roboczodni: 1.5 + 1, dniPracy: [['2026-10-28', 1], ['2026-10-29', 0.5], ['2026-10-30', 1]], pierwszyDzien: '2026-10-28', ostatniDzien: '2026-10-30' });
    expect(a.robocizna).toBe(1.5 * 40_000 + 5 * 5_000);
    expect(a.naDzien).toBe(a.wynik / 2.5);
    expect(w.find((x) => x.job.id === 'b')).toMatchObject({ bezFaktury: true, przychod: 0, miesiac: '2026-11' });
  });
  it('miesiąc wg ostatniego dnia pracy', () => {
    const w = wynikiOkresu(jobs, revenues, entries, () => 40_000, czas, { ...o, od: '2026-10', do: '2026-10', wg: 'praca' });
    expect(w.map((x) => x.job.id)).toEqual(['a']);
  });
});

describe('dniZlecen', () => {
  const t = (personId: string, jobId: string | null, h1: number, h2: number, dzien = '2026-12-18') =>
    ({ id: `${personId}${h1}`, personId, jobId, dzien, od: `${dzien}T${String(h1).padStart(2, '0')}:00:00Z`, do: `${dzien}T${String(h2).padStart(2, '0')}:00:00Z` });
  const suma = (m?: Map<string, number>) => [...(m ?? [])].reduce((s, [, v]) => s + v, 0);
  it('2 osoby po 11 h jednego dnia = 2 dni; harmonogram tego dnia nie dolicza się drugi raz', () => {
    const plan = [{ id: 'h', personId: 'p', jobId: 'a', dzien: '2026-12-18' }, { id: 'h2', personId: 'p', jobId: 'a', dzien: '2026-12-19', polDnia: true }];
    expect([...dniZlecen(plan, [t('p', 'a', 6, 17), t('q', 'a', 6, 17)]).get('a')!]).toEqual([['2026-12-18', 2], ['2026-12-19', 0.5]]);
  });
  it('kilka wpisów osoby w dniu dzieli 1 dzień wg czasu; trwające, usunięte i 0 min pominięte', () => {
    const d = dniZlecen([], [t('p', 'a', 6, 12), t('p', 'b', 12, 14), t('p', null, 14, 16), { ...t('p', 'b', 16, 17), do: null }, { ...t('p', 'b', 17, 19), deletedAt: 'x' }, t('q', 'c', 6, 6)]);
    expect(suma(d.get('a'))).toBeCloseTo(0.6); expect(suma(d.get('b'))).toBeCloseTo(0.2); expect(d.has('c')).toBe(false);
  });
});
