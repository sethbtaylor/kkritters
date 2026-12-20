import { useEffect, useRef, useState } from 'react';
import type { BonusClaimResponse } from '@kk/shared';
import { Navigate, Outlet, Route, Routes, useLocation, useSearchParams } from 'react-router';
import { useCatalog, useClaimBonus, useMe } from './api/hooks.ts';
import { DailyBonus } from './components/DailyBonus.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { GameGuide, guideOnStart } from './components/GameGuide.tsx';
import { NavBar } from './components/NavBar.tsx';
import { SoccerInvites } from './components/SoccerInvites.tsx';
import { ErrorBox, Loading } from './components/ui.tsx';
import { AdoptPage } from './pages/AdoptPage.tsx';
import { ChallengesPage } from './pages/ChallengesPage.tsx';
import { GamePlayPage } from './pages/GamePlayPage.tsx';
import { HousePage } from './pages/HousePage.tsx';
import { InventoryPage } from './pages/InventoryPage.tsx';
import { LoginPage, RegisterPage } from './pages/AuthPages.tsx';
import { NotFoundPage } from './pages/NotFoundPage.tsx';
import { PetPage } from './pages/PetPage.tsx';
import { ParkPage } from './pages/ParkPage.tsx';
import { TownPage } from './pages/TownPage.tsx';
import { PlacePage } from './pages/PlacePage.tsx';
import { WorldPage } from './pages/WorldPage.tsx';
import { FashionShowPage } from './pages/FashionShowPage.tsx';
import { FarmFieldPage } from './pages/FarmFieldPage.tsx';
import { STORES } from './lib/stores.ts';
import { WheelPage } from './pages/WheelPage.tsx';

export function App() {
  const catalog = useCatalog();
  const me = useMe();

  useEffect(() => {
    if (catalog.data) document.title = catalog.data.game.gameName;
  }, [catalog.data]);

  if (catalog.isLoading || me.isLoading) return <Loading />;
  if (catalog.error) return <div className="page"><ErrorBox error={catalog.error} /></div>;

  return (
    <Routes>
      <Route element={<PublicOnly />}>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
      </Route>
      <Route element={<RequireAuth />}>
        <Route path="/" element={<Navigate to="/world" replace />} />
        <Route path="/adopt" element={<AdoptPage />} />
        <Route path="/pets/:petId" element={<PetPage />} />
        <Route path="/house" element={<HousePage />} />
        <Route path="/town" element={<TownPage />} />
        <Route path="/town/:placeId" element={<PlacePage />} />
        {/* The new big world map, a test page until it replaces /town. */}
        <Route path="/world" element={<WorldPage />} />
        <Route path="/fashion" element={<FashionShowPage />} />
        <Route path="/farm" element={<FarmFieldPage />} />
        <Route path="/farm/:ownerId" element={<FarmFieldPage />} />
        {/* Everything else (shops, garage, park, post office, arcade, adoption) is a place on the town street. */}
        <Route path="/park" element={<Navigate to="/town/park" replace />} />
        <Route path="/park/:userId" element={<ParkPage />} />
        <Route path="/stores" element={<Navigate to="/world" replace />} />
        <Route path="/shop" element={<ShopRedirect />} />
        <Route path="/garage" element={<Navigate to="/town/ride_shop" replace />} />
        <Route path="/town/garage" element={<Navigate to="/town/ride_shop" replace />} />
        <Route path="/sports" element={<Navigate to="/games/pet_soccer" replace />} />
        <Route path="/mail" element={<Navigate to="/town/post_office" replace />} />
        <Route path="/games" element={<Navigate to="/town/arcade" replace />} />
        <Route path="/games/wheel" element={<WheelPage />} />
        <Route path="/games/:gameId" element={<GamePlayPage />} />
        <Route path="/inventory" element={<InventoryPage />} />
        <Route path="/challenges" element={<ChallengesPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}

function RequireAuth() {
  const { data: me } = useMe();
  const location = useLocation();
  // The game guide pops up once each time the game loads (players can turn that off in it).
  const [guideOpen, setGuideOpen] = useState(guideOnStart);
  const bonus = useDailyBonus(me?.id);
  // New page, start at the top (the router doesn't do this on its own).
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);
  if (!me) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  // Playable screens (town, building interiors, your home, a friend's home) all get the same wide frame.
  const path = location.pathname;
  const wide = path === '/world' || path === '/town' || path.startsWith('/town/') || path === '/house' || path.startsWith('/park/');
  return (
    <div className="shell">
      <NavBar onOpenGuide={() => setGuideOpen(true)} />
      <SoccerInvites />
      {bonus.result && <DailyBonus result={bonus.result} onClose={bonus.dismiss} />}
      {/* The guide waits until the bonus popup is out of the way. */}
      {guideOpen && bonus.checked && !bonus.result && <GameGuide onClose={() => setGuideOpen(false)} />}
      <main className={`page ${wide ? 'page--wide' : ''}`}>
        <ErrorBoundary key={location.pathname}>
          <Outlet />
        </ErrorBoundary>
      </main>
    </div>
  );
}

/**
 * Collects the daily login bonus when the game opens (and again when the tab comes back after
 * a while, for players who leave it open overnight). `result` is set when something was paid.
 */
function useDailyBonus(userId: string | undefined) {
  const claim = useClaimBonus();
  const [result, setResult] = useState<BonusClaimResponse | null>(null);
  const [checked, setChecked] = useState(false);
  const lastTry = useRef({ userId: '', at: 0 });
  const mutate = claim.mutate;
  useEffect(() => {
    if (!userId) return;
    const tryClaim = () => {
      const now = Date.now();
      if (lastTry.current.userId === userId && now - lastTry.current.at < 10 * 60_000) return;
      lastTry.current = { userId, at: now };
      mutate(undefined, {
        onSuccess: (r) => (r.daily || r.birthday) && setResult(r),
        onSettled: () => setChecked(true),
      });
    };
    tryClaim();
    const onVisible = () => document.visibilityState === 'visible' && tryClaim();
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [userId, mutate]);
  return { result, checked, dismiss: () => setResult(null) };
}

/** Old shop links (/shop?store=... or ?tab=...) lead to the right shop in town. */
function ShopRedirect() {
  const [params] = useSearchParams();
  const tab = params.get('tab');
  const store = STORES.find((s) => s.id === params.get('store')) ?? STORES.find((s) => (s.categories as string[]).includes(tab ?? ''));
  return <Navigate to={store ? `/town/${store.id}` : '/world'} replace />;
}

function PublicOnly() {
  const { data: me } = useMe();
  if (me) return <Navigate to="/" replace />;
  return <Outlet />;
}
