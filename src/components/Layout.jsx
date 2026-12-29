import { lazy, Suspense, useEffect } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { USE_MOCK } from "../config";
import { useAuth } from "../context/AuthContext";
import { isViewer } from "../lib/roles";
import { DataProvider, useData } from "../context/DataContext";
import { SiteHeader } from "../redesign/Header";
import "../redesign/site.css";
import "../redesign/base.css";
import { InstallPrompt } from "./InstallPrompt";
import { PushToast } from "./PushToast";
import { ErrorPanel, PageLoader } from "./PageState";
const LandingPage = lazy(() => import("../pages/LandingPage"));
import { useSeo } from "../lib/seo";
import { useOnline } from "../lib/useOnline";

function titleFor(path) {
  if (path.startsWith("/machines")) return "Process Analysis";
  if (path.startsWith("/alerts")) return "Alerts";
  if (path.startsWith("/reports")) return "Reports";
  if (path.startsWith("/settings")) return "Settings";
  return "Dashboard";
}

function Banners() {
  const { offline, error } = useData();
  const online = useOnline();
  return (
    <>
      {USE_MOCK && (
        <div className="banner demo" role="note">
          Demo mode: readings are simulated and accounts are stored in this browser only.
        </div>
      )}
      {offline && online && (
        <div className="banner offline" role="alert">
          Connection problem: {error || "retrying"}. Showing the last values received.
        </div>
      )}
    </>
  );
}

const pageOf = (path) =>
  path.startsWith("/mills")
    ? "mills"
    : path.startsWith("/reports")
      ? "reports"
      : path.startsWith("/alerts")
        ? "alerts"
        : path.startsWith("/settings")
          ? "settings"
          : path.startsWith("/machines")
            ? "other"
            : "dashboard";

function Shell() {
  const { status, error, reload, plant } = useData();
  const { user } = useAuth();
  const { pathname } = useLocation();
  const viewer = isViewer(user);
  useSeo({ title: `${titleFor(pathname)} | RicemillMart`, path: pathname, index: false });
  const page = pageOf(pathname);
  return (
    <div className={`rm rm-${page}`}>
      <a className="x-skip-link" href="#main">
        Skip to content
      </a>
      <SiteHeader />
      <Banners />
      <InstallPrompt />
      <PushToast />
      {status === "loading" && <PageLoader label="Loading plant data…" />}
      {status === "error" && <ErrorPanel message={error} onRetry={reload} />}
      {status === "ready" &&
        viewer &&
        !plant &&
        (page === "dashboard" || page === "reports" || page === "other") && (
          <Navigate to="/mills" replace />
        )}
      {status === "ready" && !viewer && !plant && page !== "settings" && (
        <main id="main" className="page">
          <section className="x-panel" style={{ margin: "24px auto", maxWidth: 560 }}>
            <h1 style={{ fontSize: 20 }}>No mill to show yet</h1>
            <p>
              No mill is connected to this account yet. Once the administrator connects
              one, it will appear here.
            </p>
          </section>
        </main>
      )}
      {status === "ready" &&
        (plant || viewer || page === "settings") &&
        !(
          viewer &&
          !plant &&
          (page === "dashboard" || page === "reports" || page === "other")
        ) &&
        (page === "other" ? (
          <main id="main" className="page">
            <Outlet />
          </main>
        ) : (
          <Outlet />
        ))}
    </div>
  );
}

export function Layout() {
  const { user, ready } = useAuth();
  const { pathname } = useLocation();

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  if (!ready) return <PageLoader label="Checking your session…" />;
  if (!user && pathname === "/")
    return (
      <Suspense fallback={<PageLoader />}>
        <LandingPage />
      </Suspense>
    );
  if (!user) return <Navigate to="/login" replace state={{ from: pathname }} />;
  if (user.role === "admin") return <Navigate to="/admin" replace />;
  return (
    <DataProvider>
      <Shell />
    </DataProvider>
  );
}
