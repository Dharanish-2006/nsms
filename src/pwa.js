// Registers the service worker that lets the site install as an app and open offline.
// Skipped in development, in demo (mock) mode and inside the Capacitor app.
export function registerServiceWorker() {
  if (!import.meta.env.PROD) return;
  if (import.meta.env.MODE === "capacitor") return;
  if (import.meta.env.VITE_USE_MOCK === "true") return;
  if (!("serviceWorker" in navigator)) return;
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {
      // The site works without it.
    });
  });
}

export const isStandalone = () =>
  window.matchMedia?.("(display-mode: standalone)").matches ||
  window.navigator.standalone === true ||
  window.Capacitor?.isNativePlatform?.() === true;
