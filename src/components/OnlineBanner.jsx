import { useEffect, useState } from "react";
import { useOnline } from "../lib/useOnline";

export function OnlineBanner() {
  const online = useOnline();
  const [back, setBack] = useState(false);

  useEffect(() => {
    let timer;
    const onOnline = () => {
      setBack(true);
      clearTimeout(timer);
      timer = setTimeout(() => setBack(false), 3000);
    };
    const onOffline = () => {
      clearTimeout(timer);
      setBack(false);
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  if (online && !back) return null;
  return (
    <div
      className={`net-banner ${online ? "back" : "off"}`}
      role={online ? "status" : "alert"}
    >
      {online
        ? "Back online."
        : "You're not connected to the internet. Check your Wi-Fi or mobile data. Saved screens still open, and live data returns when you reconnect."}
    </div>
  );
}
