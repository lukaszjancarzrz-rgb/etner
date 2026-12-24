import { useEffect, useLayoutEffect, useRef } from 'react';

/**
 * „Wstecz” (Android, przeglądarka) zamyka to, co jest na wierzchu (lista wyboru, okno, zdjęcie), zamiast wychodzić z ekranu.
 * Otwarta warstwa ma wpis historii z tym samym adresem (bez hashchange, router stoi); `layer` w stanie = która to warstwa.
 * Zamknięcie przyciskiem zostawia wpis zapasowy (następna warstwa go użyje, „wstecz” go pominie): cofanie historii
 * w tym momencie działa z opóźnieniem i potrafiło cofnąć przejście na inny ekran zaraz po zapisie.
 */
const live: { close: () => void }[] = [];
export const depth = (): number => (history.state as { layer?: number } | null)?.layer ?? 0;
let last = { d: 0, href: '' }; // wpis historii przed zmianą
let skipping = false; // nasze pominięcie wpisów zapasowych w toku

function onPop() {
  const d = depth(), same = last.href === location.href, prev = last.d;
  last = { d, href: location.href };
  if (skipping) { skipping = false; return; }
  if (live.length > d) { for (const l of live.slice(d).reverse()) l.close(); return; }
  if (same && prev > d) { history.back(); return; } // wstecz zdjęło wpis zapasowy: zrób to, o co prosił użytkownik
  if (d > live.length) { // wejście na wpis zapasowy: do przodu – dalej, z innego ekranu – na sam ekran
    if (same) history.forward(); else { skipping = true; history.go(live.length - d); }
  }
}

/** Ostatnie dotknięcia (przedostatnie, ostatnie) i ostatnia zmiana ekranu – do `repeatedTap`. */
let taps: { x: number; y: number; t: number }[] = [];
let navigated = 0;

if (typeof addEventListener === 'function') {
  last = { d: depth(), href: location.href };
  addEventListener('popstate', onPop);
  addEventListener('hashchange', () => { navigated = performance.now(); });
  addEventListener('pointerdown', (e) => { taps = [...taps.slice(-1), { x: e.clientX, y: e.clientY, t: performance.now() }]; }, true);
}

/** Warstwa otwarta, dopóki komponent jest zamontowany. */
export function useBackClose(onClose: () => void): void {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const l = { close: () => close.current() };
    live.push(l);
    if (live.length > depth()) { history.pushState({ ...(history.state as object | null), layer: live.length }, ''); last = { d: live.length, href: location.href }; }
    return () => { live.splice(live.indexOf(l), 1); };
  }, []);
}
export function BackClose({ onClose }: { onClose: () => void }) { useBackClose(onClose); return null; }

/** Lista zastąpiona kartą wraca po zamknięciu karty w to samo miejsce (przeglądarka przywraca przewinięcie, zanim lista się pokaże, więc trafia na górę). */
export function useListScroll(card: boolean): void {
  const y = useRef(0);
  const was = useRef(card);
  if (card && !was.current) y.current = scrollY; // jeszcze przed schowaniem listy
  useLayoutEffect(() => {
    if (was.current && !card) scrollTo(0, y.current);
    was.current = card;
  }, [card]);
}

/** Drugie stuknięcie w to samo miejsce, gdy nowy ekran dopiero się wczytywał: trafia w listę, która pojawiła się pod palcem (`since` = kiedy). */
export function repeatedTap(since: number): boolean {
  const [a, b] = taps;
  return !!a && !!b && a.t <= navigated && navigated <= b.t && performance.now() - since < 800 && Math.hypot(a.x - b.x, a.y - b.y) < 30;
}
