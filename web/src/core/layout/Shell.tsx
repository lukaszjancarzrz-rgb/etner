import { LockKey, WarningCircle } from '@phosphor-icons/react';
import { Component, lazy, Suspense, useEffect, type ReactNode } from 'react';
import { useSession } from '../session.js';
import { Empty } from '../ui/bits.js';
import { preloadRest, screens } from '../../routes.js';
import { Button } from '../ui/button.js';
import { Skeleton } from '../ui/skeleton.js';
import { useRoute } from '../../routes.js';
import { BottomNav } from './BottomNav.js';
import { SideNav } from './SideNav.js';
import { TopBar } from './TopBar.js';
import { useBadges } from './useBadges.js';


const ZapleczeTabs = lazy(() => import('../../screens/ZapleczeTabs.js'));

/** Ekran się nie wczytał (brak sieci, nowa wersja na serwerze) albo się wywrócił: raz odświeżamy sami, gdy serwer odpowiada; inaczej komunikat, a nie biała strona. */
class Granica extends Component<{ ekran: unknown; children: ReactNode }, { err: boolean; ekran?: unknown }> {
  state = { err: false };
  // inny ekran = próba od nowa; bez `key`, bo lista i karta (leady/ld) to jeden komponent i lista ma zostać
  static getDerivedStateFromProps({ ekran }: { ekran: unknown }, s: { ekran?: unknown }) { return s.ekran === ekran ? null : { err: false, ekran }; }
  static getDerivedStateFromError() { return { err: true }; }
  componentDidCatch() {
    if (Date.now() - Number(sessionStorage.getItem('odswiezone')) < 60_000) return;
    void fetch('/', { cache: 'no-store' }).then((r) => { if (r.ok) { sessionStorage.setItem('odswiezone', String(Date.now())); location.reload(); } }, () => {});
  }
  render() {
    return this.state.err ? <div role="alert" className="mx-auto max-w-xl px-4 py-10"><Empty icon={WarningCircle} title="Nie udało się wczytać ekranu" hint="Sprawdź internet i spróbuj jeszcze raz. Zapisane dane są bezpieczne."><Button onClick={() => location.reload()}>Spróbuj ponownie</Button></Empty></div> : this.props.children;
  }
}

export function Shell() {
  const route = useRoute();
  const s = screens[route.screen]!;
  const Screen = s.component;
  const badges = useBadges();
  const { me } = useSession();
  const admin = me?.role === 'admin';
  useEffect(() => { const t = setTimeout(() => void preloadRest(admin), 2000); return () => clearTimeout(t); }, [admin]);
  const denied = s.admin && me?.role !== 'admin'; // serwer i tak nie wyśle danych; tu tylko czytelny ekran
  return (
    <div className="min-h-[100dvh] desk:pl-[224px]">
      <SideNav route={route} badges={badges} />
      <TopBar title={denied ? 'Brak dostępu' : s.title} />
      <main id="content" className="pb-[calc(5rem+env(safe-area-inset-bottom))] desk:pb-[16px]">
        <Granica ekran={screens[route.screen]!.component}><Suspense fallback={<div className="mx-auto grid max-w-2xl gap-3 p-4" aria-busy="true"><Skeleton className="h-24" /><Skeleton className="h-48" /></div>}>
          {denied ? (
            <div className="mx-auto max-w-xl px-4 py-10"><Empty icon={LockKey} title="Brak dostępu" hint="Ten ekran jest tylko dla administratora."><a href="#harm" className="font-semibold text-action">Harmonogram</a></Empty></div>
          ) : <>{s.zaplecze && me?.role === 'admin' && <ZapleczeTabs screen={route.screen} badges={badges} />}<Screen route={route} /></>}
        </Suspense></Granica>
      </main>
      <BottomNav route={route} badges={badges} />
    </div>
  );
}
