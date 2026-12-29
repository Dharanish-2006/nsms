import { useSyncExternalStore } from "react";

function subscribe(callback) {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

export const isOnline = () => globalThis.navigator?.onLine !== false;

export function useOnline() {
  return useSyncExternalStore(subscribe, isOnline, () => true);
}
