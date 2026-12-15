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

registerServiceWorker();
initNativePush();

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, "")}>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
