import { lazy, Suspense, useEffect, useState } from "react";
import { Link, NavLink, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { BookHeart, Home as HomeIcon, Images, Mail, Menu } from "lucide-react";
import { api, ApiError, useAuthState, useMe, useOverview, useRefresh } from "./api";
import { Busy, ErrorNote, fail, Loading, Toasts } from "./ui";
import { Welcome } from "./pages/Welcome";
import { Home } from "./pages/Home";
import { Review } from "./pages/Review";

const Studio = lazy(() => import("./pages/Studio").then((m) => ({ default: m.Studio })));
const Inbox = lazy(() => import("./pages/Inbox").then((m) => ({ default: m.Inbox })));
const TimelinePage = lazy(() => import("./pages/Timeline").then((m) => ({ default: m.TimelinePage })));
const Recipients = lazy(() => import("./pages/Recipients").then((m) => ({ default: m.Recipients })));
const AutomationPage = lazy(() => import("./pages/Automation").then((m) => ({ default: m.AutomationPage })));
const CostsPage = lazy(() => import("./pages/Costs").then((m) => ({ default: m.CostsPage })));
const SettingsPage = lazy(() => import("./pages/Settings").then((m) => ({ default: m.SettingsPage })));
const More = lazy(() => import("./pages/More").then((m) => ({ default: m.More })));

export function Wordmark({ small }: { small?: boolean }) {
  return (
    <Link to="/" className={`wordmark ${small ? "small" : ""}`} aria-label="Afterglow, home">
      afterglow
      <i aria-hidden />
    </Link>
  );
}

const PRIMARY = [
  { to: "/", label: "Home", end: true },
  { to: "/review", label: "This week" },
  { to: "/inbox", label: "Memory inbox" },
  { to: "/timeline", label: "Timeline" },
];
const SECONDARY = [
  { to: "/studio", label: "Postcard studio" },
  { to: "/recipients", label: "Recipients" },
  { to: "/automation", label: "Delivery & automation" },
  { to: "/costs", label: "Costs" },
  { to: "/settings", label: "Settings & privacy" },
];

function DemoBar() {
  const refresh = useRefresh();
  const [busy, setBusy] = useState(false);
  const leave = async () => {
    setBusy(true);
    try {
      await api("/demo/exit", { method: "POST" });
      await refresh();
      window.location.assign("/");
    } catch (err) {
      fail(err);
      setBusy(false);
    }
  };
  return (
    <div className="demobar" role="note">
      <strong>Demonstration</strong>
      <span className="long">Illustrated, invented memories and recipients. Nothing here is printed, mailed or sent to an AI.</span>
      <span className="short">Invented memories · nothing is printed or sent</span>
      <Busy busy={busy} className="link" onClick={leave}>
        Leave<span className="long"> the demonstration</span>
      </Busy>
    </div>
  );
}

function Shell() {
  const me = useMe();
  const overview = useOverview();
  const location = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);

  if (me.isLoading) return <div className="page narrow" style={{ paddingTop: 120 }}><Loading lines={4} /></div>;
  if (me.error) return <div className="page narrow" style={{ paddingTop: 120 }}><ErrorNote error={me.error} retry={() => me.refetch()} /></div>;
  const waiting = overview.data?.edition?.status === "ready" ? overview.data.edition.postcards.filter((p) => p.status === "draft").length : 0;
  const attention = overview.data?.attention.filter((a) => a.level !== "info").length ?? 0;
  const dot = (to: string) => (to === "/review" && waiting ? waiting : to === "/automation" && attention ? attention : 0);

  return (
    <div className="shell">
      <a href="#content" className="sr-only">
        Skip to content
      </a>
      <aside className="rail">
        <Wordmark />
        <nav aria-label="Main">
          {PRIMARY.map((l) => (
            <NavLink key={l.to} to={l.to} end={l.end} className={({ isActive }) => `navlink ${isActive ? "active" : ""}`}>
              {l.label}
              {dot(l.to) > 0 && <span className="navdot" aria-label={`${dot(l.to)} waiting`}>{dot(l.to)}</span>}
            </NavLink>
          ))}
          <span className="label group">The workings</span>
          {SECONDARY.map((l) => (
            <NavLink key={l.to} to={l.to} className={({ isActive }) => `navlink ${isActive ? "active" : ""}`}>
              {l.label}
              {dot(l.to) > 0 && <span className="navdot" aria-label={`${dot(l.to)} need attention`}>{dot(l.to)}</span>}
            </NavLink>
          ))}
        </nav>
        <div className="foot">
          <span>{me.data?.household.name}</span>
          <span className="tiny">Life happens. Memories arrive.</span>
        </div>
      </aside>
      <div className="main">
        {me.data?.household.isDemo && <DemoBar />}
        <header className="topbar">
          <Wordmark small />
          <span className="tiny faint">{me.data?.household.isDemo ? "Demonstration" : me.data?.household.name}</span>
        </header>
        <main id="content">
          <Suspense fallback={<div className="page"><Loading lines={4} /></div>}>
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/review" element={<Review />} />
              <Route path="/review/:editionId" element={<Review />} />
              <Route path="/studio" element={<Studio />} />
              <Route path="/studio/:postcardId" element={<Studio />} />
              <Route path="/inbox" element={<Inbox />} />
              <Route path="/timeline" element={<TimelinePage />} />
              <Route path="/recipients" element={<Recipients />} />
              <Route path="/automation" element={<AutomationPage />} />
              <Route path="/costs" element={<CostsPage />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="/more" element={<More />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </main>
        <nav className="tabbar" aria-label="Main">
          <NavLink to="/" end className={({ isActive }) => `tab ${isActive ? "active" : ""}`}>
            <HomeIcon aria-hidden />
            Home
          </NavLink>
          <NavLink to="/inbox" className={({ isActive }) => `tab ${isActive ? "active" : ""}`}>
            <Images aria-hidden />
            Inbox
          </NavLink>
          <NavLink to="/review" className={({ isActive }) => `tab ${isActive ? "active" : ""}`}>
            <Mail aria-hidden />
            This week
            {waiting > 0 && <span className="navdot">{waiting}</span>}
          </NavLink>
          <NavLink to="/timeline" className={({ isActive }) => `tab ${isActive ? "active" : ""}`}>
            <BookHeart aria-hidden />
            Timeline
          </NavLink>
          <NavLink to="/more" className={({ isActive }) => `tab ${isActive || SECONDARY.some((s) => location.pathname.startsWith(s.to)) ? "active" : ""}`}>
            <Menu aria-hidden />
            More
            {attention > 0 && <span className="navdot">{attention}</span>}
          </NavLink>
        </nav>
      </div>
    </div>
  );
}

export function App() {
  const auth = useAuthState();
  if (auth.isLoading) return null;
  if (auth.error && !(auth.error instanceof ApiError && auth.error.status === 401)) {
    return (
      <div className="page narrow" style={{ paddingTop: 120 }}>
        <ErrorNote error={auth.error} retry={() => auth.refetch()} />
      </div>
    );
  }
  return (
    <>
      {auth.data?.authenticated ? <Shell /> : <Welcome hasOwner={!!auth.data?.hasOwner} demoAvailable={!!auth.data?.demoAvailable} />}
      <Toasts />
    </>
  );
}

export { SECONDARY };
