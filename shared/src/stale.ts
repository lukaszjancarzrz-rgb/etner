/** Stałe i funkcje bez zod, wspólne dla serwera i przeglądarki (schematy zod w schemas/ są dla serwera; ten plik nie ciągnie zod do pakietu aplikacji). */
import { addDays, addMonths } from './dates.js';

export const DICT_RODZAJE = [
  'status_zlecenia', 'status_leada', 'kategoria', 'ekipa', 'zrodlo', 'kod_nieobecnosci',
  'grupa_zadan', 'status_zadania', 'rodzaj_zlecenia', 'status_zakupu', 'dzien_wolny', 'czynnosc_serwisowa',
  'kategoria_kosztu',
] as const;
export type DictRodzaj = (typeof DICT_RODZAJE)[number];

/** Typ dokumentu załącznika (moduł 2); faktury widzi tylko admin. */
export const TYP_DOK = ['faktura', 'projekt', 'oferta', 'instrukcja', 'inne'] as const;
export type TypDok = (typeof TYP_DOK)[number];

export const DICT_GRUPY = ['aktualne', 'pozniej', 'zamkniete'] as const;
export type DictGrupa = (typeof DICT_GRUPY)[number];

/** Jak Płace liczą kod z harmonogramu; zapisane przy kodzie w słowniku (`dict.kategoria`), więc zmiana nazwy kodu nie zmienia rozliczeń. */
export const RODZAJE_KODU = ['wypoczynkowy', 'naZadanie', 'L4', 'okolicznosciowy', 'bezplatny', 'wolne', 'praca'] as const;
export type RodzajKodu = (typeof RODZAJE_KODU)[number];
export const RODZAJ_KODU_LABEL: Record<RodzajKodu, string> = {
  wypoczynkowy: 'Urlop wypoczynkowy', naZadanie: 'Urlop na żądanie', L4: 'L4 (chorobowe)', okolicznosciowy: 'Urlop okolicznościowy', bezplatny: 'Urlop bezpłatny', wolne: 'Dzień wolny (nie liczy się)', praca: 'Dzień pracy (np. szkolenie)',
};
/** Rodzaj z samej nazwy (jak COUNTIFS w arkuszu „Statystyki urlopów”): dla kodu bez zapisanego rodzaju i dla tekstu wpisanego w harmonogram. */
export function rodzajZNazwy(kod: string | null | undefined): RodzajKodu {
  const k = String(kod ?? '').trim().toLowerCase();
  if (k.startsWith('urlop b') || k.startsWith('bezpł') || k === 'x') return 'bezplatny';
  if (k.startsWith('urlop o') || k.startsWith('okol')) return 'okolicznosciowy';
  if (k.startsWith('urlop n') || k.startsWith('na ż') || k === 'uż') return 'naZadanie';
  if (k.startsWith('urlop')) return 'wypoczynkowy';
  if (k.startsWith('l4')) return 'L4';
  return k === 'wolne' ? 'wolne' : 'praca';
}

/** Wartości, które aplikacja rozpoznaje po nazwie (zadania cykliczne, data i autor zakupu): nie da się ich zmienić ani usunąć ze słownika. */
export const STALE_WARTOSCI: Partial<Record<DictRodzaj, string>> = { status_zadania: 'Zrobione', status_zakupu: 'Kupione' };

/** Cykl zadania cyklicznego: po „Zrobione” termin = dziś + cykl. */
export const CYKLE = { '1t': 'co tydzień', '2t': 'co 2 tygodnie', '1m': 'co miesiąc', '3m': 'co 3 miesiące', '6m': 'co pół roku', '1r': 'co rok' } as const;
export type Cykl = keyof typeof CYKLE;
export const nextTermin = (today: string, cykl: Cykl): string =>
  cykl === '1t' ? addDays(today, 7) : cykl === '2t' ? addDays(today, 14) : addMonths(today, { '1m': 1, '3m': 3, '6m': 6, '1r': 12 }[cykl]);

/** Miejsca w samochodzie (R42); Magazyn (carId = null) nie ma podmiejsc. */
export const PODMIEJSCA = ['Górna półka na regale', 'Środkowa półka na regale', 'Nad kabiną', 'Dolna półka', 'W kabinie'] as const;
export type Podmiejsce = (typeof PODMIEJSCA)[number];

/** Statusy zlecenia bez sensu dla zlecenia z leada (lead już wyceniony); słownik zostaje, znika tylko z wyboru. */
// shortcut: dopasowanie po nazwie wartości słownika; po zmianie nazwy statusu filtr przestaje działać – przejść na flagę w słowniku, gdy statusy będą zmieniane
const NOT_FROM_LEAD = ['nowe', 'do wyceny'];
export const jobStatusFromLead = (status: string): boolean => !NOT_FROM_LEAD.includes(status.trim().toLowerCase());

export const LOGIN_RE = /^[a-ząćęłńóśźż0-9._-]{2,32}$/;
export const LOGIN_MSG = 'Login: 2–32 znaków (litery, cyfry, . _ -)';
