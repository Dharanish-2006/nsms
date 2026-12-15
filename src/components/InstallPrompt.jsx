import { useEffect, useState } from "react";
import { isStandalone } from "../pwa";

const KEY = "rmm.installHidden";
const hidden = () => {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
};

// Offers to install the site as an app. Android Chrome gives us a real install prompt;
// iPhone Safari has none, so it gets a one-line how-to instead.
export function InstallPrompt() {
  const [event, setEvent] = useState(null);
  const [closed, setClosed] = useState(hidden);
  const ios = /iphone|ipad|ipod/i.test(window.navigator.userAgent) && !window.MSStream;

  useEffect(() => {
    const onPrompt = (e) => {
      e.preventDefault();
      setEvent(e);
    };
    const onInstalled = () => setEvent(null);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (closed || isStandalone() || (!event && !ios)) return null;

  const close = () => {
    setClosed(true);
    try {
      localStorage.setItem(KEY, "1");
    } catch {
      // ignore
    }
  };
  const install = async () => {
    event.prompt();
    await event.userChoice.catch(() => {});
    setEvent(null);
  };

  return (
    <div className="banner install" role="note">
      <span>
        {event
          ? "Install RicemillMart on your phone for quick access."
          : "To install: tap Share, then Add to Home Screen."}
      </span>
      {event && (
        <button type="button" className="install-go" onClick={install}>
          Install
        </button>
      )}
      <button type="button" className="install-x" onClick={close} aria-label="Hide">
        ×
      </button>
    </div>
  );
}
