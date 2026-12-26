import { BellRinging, Briefcase, CalendarDots, Coins, DotsThreeCircle, GearSix, Handshake, IdentificationCard, ListChecks, Package, ShoppingCart, SunHorizon, Timer, Toolbox, UserGear, UsersThree, Van, Wallet, Wrench, type Icon } from '@phosphor-icons/react';
import { lazy, useEffect, useSyncExternalStore, type ComponentType } from 'react';
import { depth } from './core/back.js';
import { More } from './screens/More.js';
import { Zaplecze } from './screens/Zaplecze.js';

/** `parts`: odkodowane segmenty parametru, gdy jest ich kilka (np. `#psz/<siteId>/<kategoria>`; w kategorii może być „/” i „~”). */
export type Route = { screen: string; param?: string; highlight?: string; parts?: string[] };

const dec = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };
/** Segment adresu: „/” i „~” zakodowane (encodeURIComponent zostawia „~”). */
export const seg = (s: string) => encodeURIComponent(s).replace(/~/g, '%7E');

/** `#<screen>/<param>~<highlightId>`, np. `#zl/01J..~01K..`, `#harm/2026-10-21`, `#jutro~01K..`. Najpierw podział, potem odkodowanie każdego segmentu. */
export function parseHash(hash: string): Route {
  const [path = '', hl] = hash.replace(/^#/, '').split('~');
  const [screen = '', ...rest] = path.split('/').map(dec);
  const param = rest.join('/');
  const highlight = hl && dec(hl);
  return { screen: screens[screen] ? screen : 'harm', ...(param && { param }), ...(rest.length > 1 && { parts: rest }), ...(highlight && { highlight }) };
}

/**
 * `nav`: brak = dolny pasek i menu boczne; 'side' = tylko menu boczne i kafelek w Więcej; false = poza menu. `admin` = tylko admin (inni: „Brak dostępu”).
 * `adminEnd`: u admina poza dolnym paskiem, na końcu menu bocznego i kafelków Więcej (pracownik bez zmian).
 */
export type Screen = { title: string; icon: Icon; component: ComponentType<{ route: Route }>; nav?: false | 'side'; admin?: true; adminEnd?: true; moreOnly?: true; zaplecze?: true; adminSide?: true };
/** `adminSide`: ekran z Więcej, który u admina jest w menu bocznym komputera. `zaplecze`: u admina zamiast osobnej pozycji w menu – zakładka ekranu „Zaplecze” (pracownik bez zmian; adresy ekranów te same). */

// Ekrany ładowane osobno (mniejszy pierwszy pakiet JS); `preload` = pobranie pakietu bez renderu.
const lazyScreen = (f: () => Promise<{ default: ComponentType<{ route: Route }> }>) => Object.assign(lazy(f), { preload: f });
const Harmonogram = lazyScreen(() => import('./features/harmonogram/Harmonogram.js').then((m) => ({ default: m.Harmonogram })));
const Zlecenia = lazyScreen(() => import('./features/zlecenia/Zlecenia.js').then((m) => ({ default: m.Zlecenia })));
const Czas = lazyScreen(() => import('./features/czas/Czas.js').then((m) => ({ default: m.Czas })));
const Zakupy = lazyScreen(() => import('./features/zakupy/Zakupy.js').then((m) => ({ default: m.Zakupy })));
const NaJutro = lazyScreen(() => import('./features/na-jutro/NaJutro.js').then((m) => ({ default: m.NaJutro })));
const Leady = lazyScreen(() => import('./features/leady/Leady.js').then((m) => ({ default: m.Leady })));
const Zadania = lazyScreen(() => import('./features/zadania/Zadania.js').then((m) => ({ default: m.Zadania })));
const Finanse = lazyScreen(() => import('./features/finanse/Finanse.js').then((m) => ({ default: m.Finanse })));
const Place = lazyScreen(() => import('./features/place/Place.js').then((m) => ({ default: m.Place })));
const Uzytkownicy = lazyScreen(() => import('./features/uzytkownicy/Uzytkownicy.js').then((m) => ({ default: m.Uzytkownicy })));
const Ustawienia = lazyScreen(() => import('./features/ustawienia/Ustawienia.js').then((m) => ({ default: m.Ustawienia })));
const Samochody = lazyScreen(() => import('./features/samochody/Samochody.js').then((m) => ({ default: m.Samochody })));
const Narzedzia = lazyScreen(() => import('./features/narzedzia/Narzedzia.js').then((m) => ({ default: m.Narzedzia })));
const Magazyn = lazyScreen(() => import('./features/magazyn/Magazyn.js').then((m) => ({ default: m.Magazyn })));
const Teczka = lazyScreen(() => import('./features/paszport/Teczka.js').then((m) => ({ default: m.Teczka })));
const Paszporty = lazyScreen(() => import('./features/paszport/Paszporty.js').then((m) => ({ default: m.Paszporty })));
const DoSerwisu = lazyScreen(() => import('./features/paszport/DoSerwisu.js').then((m) => ({ default: m.DoSerwisu })));
const Klienci = lazyScreen(() => import('./features/klienci/Klienci.js').then((m) => ({ default: m.Klienci })));

/** Ekrany w kolejności menu. */
export const screens: Record<string, Screen> = {
  harm: { title: 'Harmonogram', icon: CalendarDots, component: Harmonogram },
  jutro: { title: 'Na jutro', icon: SunHorizon, component: NaJutro, adminEnd: true, zaplecze: true }, // admin rzadko: koniec menu
  zl: { title: 'Zlecenia', icon: Briefcase, component: Zlecenia },
  czas: { title: 'Czasomierz', icon: Timer, component: Czas },
  leady: { title: 'Leady', icon: Handshake, component: Leady, nav: 'side', admin: true },
  serwis: { title: 'Do serwisu', icon: BellRinging, component: DoSerwisu, nav: 'side', admin: true },
  paszporty: { title: 'Paszporty', icon: IdentificationCard, component: Paszporty, nav: 'side', moreOnly: true, adminSide: true },
  zakupy: { title: 'Zakupy', icon: ShoppingCart, component: Zakupy },
  zap: { title: 'Zaplecze', icon: Toolbox, component: Zaplecze, nav: 'side', admin: true },
  auta: { title: 'Samochody', icon: Van, component: Samochody, nav: 'side', zaplecze: true },
  narz: { title: 'Narzędzia', icon: Wrench, component: Narzedzia, nav: 'side', zaplecze: true },
  mag: { title: 'Rzeczy nietypowe', icon: Package, component: Magazyn, nav: 'side', zaplecze: true },
  zad: { title: 'Zadania', icon: ListChecks, component: Zadania, nav: 'side', admin: true },
  fin: { title: 'Finanse', icon: Coins, component: Finanse, nav: 'side', admin: true },
  place: { title: 'Płace', icon: Wallet, component: Place, nav: 'side', admin: true },
  uz: { title: 'Użytkownicy', icon: UserGear, component: Uzytkownicy, nav: 'side', admin: true, moreOnly: true },
  ust: { title: 'Ustawienia', icon: GearSix, component: Ustawienia, nav: 'side', moreOnly: true },
  wiecej: { title: 'Więcej', icon: DotsThreeCircle, component: More },
  kl: { title: 'Klienci', icon: UsersThree, component: Klienci, nav: false },
  ld: { title: 'Leady', icon: Handshake, component: Leady, nav: false, admin: true },
  psz: { title: 'Paszport', icon: IdentificationCard, component: Teczka, nav: false },
};

/** Pakiet ekranu z adresu startowego pobierany od razu, równolegle z danymi z urządzenia (krótszy łańcuch do LCP). */
const preload = (s: Screen) => (s.component as { preload?: () => Promise<unknown> }).preload?.().catch(() => {});
export const preloadScreen = (hash: string): void => { void preload(screens[parseHash(hash).screen]!); };
/** Pozostałe ekrany użytkownika w tle, po kolei: pierwsze wejście w zakładkę nie czeka na sieć. */
export const preloadRest = async (admin: boolean): Promise<void> => { for (const s of Object.values(screens)) if (admin || !s.admin) await preload(s); };

let cached: { hash: string; route: Route } = { hash: '\0', route: { screen: 'harm' } };
const snapshot = () => {
  if (cached.hash !== location.hash) cached = { hash: location.hash, route: parseHash(location.hash) };
  return cached.route;
};
export const useRoute = (): Route =>
  useSyncExternalStore((f) => { addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, snapshot);

/** Czy ekran jest w dolnym pasku telefonu (reszta: w Więcej). Pracownik: Harmonogram, Na jutro, Zlecenia, Czasomierz; admin: Harmonogram, Zlecenia, Finanse, Płace. */
// decyzja właściciela 2026-11-15; kolejność jak w `screens`, na końcu Więcej
const PASEK = { pracownik: ['harm', 'jutro', 'zl', 'czas', 'wiecej'], admin: ['harm', 'zl', 'fin', 'place', 'wiecej'] };
export const inBottomBar = (k: string, admin: boolean): boolean => PASEK[admin ? 'admin' : 'pracownik'].includes(k);

/** Czy ekran jest w menu bocznym komputera (bez Więcej). */
export const inSideNav = (k: string, admin: boolean): boolean => k !== 'wiecej' && screens[k]?.nav !== false && (!screens[k]!.moreOnly || (admin && !!screens[k]!.adminSide)) && (!screens[k]!.admin || admin) && !(admin && screens[k]!.zaplecze);

/** Ekran podświetlany w menu: u admina ekrany Zaplecza → Zaplecze; `ld` (karta leada) → Leady, `psz` (karta paszportu obiektu, teczka) → Więcej (u admina Paszporty), `kl` i ekrany tylko z Więcej → Więcej. */
export const navKey = (screen: string, admin = false): string => (admin && screens[screen]?.zaplecze ? 'zap' : screen === 'ld' ? 'leady' : screen === 'psz' || (admin && screen === 'paszporty') ? (admin ? 'paszporty' : 'wiecej') : screen === 'kl' || screens[screen]?.moreOnly ? 'wiecej' : screen);

// poprzedni adres w aplikacji (np. po zapisie wpisu: „wstecz”, gdy przyszliśmy z teczki – bez podwójnego wpisu historii)
let prevHash = '';
let seenHash = ''; // adres z ostatniego hashchange; na wolnym telefonie zdarzenia spóźniają się za location.hash
// adres ekranu, z którego weszliśmy na obecny ekran (np. Finanse → karta zlecenia); kliknięcia w obrębie ekranu go nie zmieniają
let enteredFrom = '';
if (typeof addEventListener === 'function') addEventListener('hashchange', (e) => {
  prevHash = new URL(e.oldURL).hash;
  seenHash = new URL(e.newURL).hash;
  if (parseHash(prevHash).screen !== parseHash(new URL(e.newURL).hash).screen) enteredFrom = prevHash;
});
/** Adres poprzedniego ekranu (inny ekran niż obecny), np. do „Wróć” w panelu na komputerze. */
export const fromScreen = (): string => enteredFrom;
/** Czy poprzedni ekran to `hash` (porównanie po odkodowaniu). */
export const cameFrom = (hash: string): boolean => !!prevHash && JSON.stringify(parseHash(prevHash)) === JSON.stringify(parseHash(hash));

export const go = (hash: string): void => {
  const h = hash.replace(/^#?/, '#');
  if (depth()) location.replace(h); else location.hash = h; // z otwartej listy lub okna: zajmij jego wpis historii
};

// ostatni widok ekranu z zakładkami (Finanse, Płace, Czasomierz); do odświeżenia strony
const lastView = new Map<string, string>();
/** Widok w adresie (`#fin/koszty`): „wstecz” wraca do poprzedniego widoku, nie od razu z ekranu. Wejście bez widoku (menu) = ostatnio używany, na początku pierwszy. */
export function useView<T extends string>({ screen, param }: Route, views: readonly T[]): [T, (v: T) => void] {
  const view = views.find((v) => v === param) ?? views.find((v) => v === lastView.get(screen)) ?? views[0]!;
  useEffect(() => {
    lastView.set(screen, view);
    if (param === view) return;
    if (prevHash && seenHash === location.hash && parseHash(prevHash).screen === screen) history.back(); // pozycja menu kliknięta na tym samym ekranie: bez drugiego wpisu
    else location.replace(`#${screen}/${view}`);
  }, [screen, param, view]);
  return [view, (v) => go(`#${screen}/${v}`)];
}
