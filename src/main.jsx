import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import "@fontsource-variable/geist";
import App from "./App";
import "./index.css";
import "./app.css";
import "./mobile.css";
import { registerServiceWorker } from "./pwa";
import { initNativePush } from "./lib/push";
import { reloadOnceForNewVersion } from "./components/ErrorBoundary";

window.addEventListener("vite:preloadError", (event) => {
  event.preventDefault();
  reloadOnceForNewVersion();
});
window.addEventListener("unhandledrejection", (event) => {
  console.error("Unhandled promise rejection", event.reason);
});

setTimeout(() => {
  try {
    sessionStorage.removeItem("nsms-chunk-reload");
  } catch {
    // ignore
  }
}, 15000);

registerServiceWorker();
initNativePush();

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, "")}>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
