import { api } from "../api";
import { isStandalone } from "../pwa";

// Phone notifications for alerts. Browsers and the installed PWA use Web Push; the Android app
// (Capacitor) uses Firebase Cloud Messaging through the push-notifications plugin.

const TOKEN_KEY = "rmm.fcmToken";
export const isNative = () => window.Capacitor?.isNativePlatform?.() === true;

const store = {
  get: () => {
    try {
      return localStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  },
  set: (v) => {
    try {
      if (v) localStorage.setItem(TOKEN_KEY, v);
      else localStorage.removeItem(TOKEN_KEY);
    } catch {
      // ignore
    }
  },
};

/** "native" | "web" | "needs-install" (iPhone Safari tab) | "unsupported" */
export function pushSupport() {
  if (isNative()) return "native";
  const web =
    "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  if (web) return "web";
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  return ios && !isStandalone() ? "needs-install" : "unsupported";
}

const keyBytes = (b64) => {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

async function webRegistration() {
  return (await navigator.serviceWorker.getRegistration()) || null;
}

/** { support, permission: "granted"|"denied"|"default", subscribed } */
export async function pushState() {
  const support = pushSupport();
  if (support === "native") {
    return { support, permission: "granted", subscribed: Boolean(store.get()) };
  }
  if (support !== "web") return { support, permission: "default", subscribed: false };
  const reg = await webRegistration();
  const sub = reg ? await reg.pushManager.getSubscription() : null;
  return { support, permission: Notification.permission, subscribed: Boolean(sub) };
}

async function enableNative() {
  const { PushNotifications } = await import("@capacitor/push-notifications");
  const perm = await PushNotifications.requestPermissions();
  if (perm.receive !== "granted")
    throw new Error("Notifications are blocked for this app.");
  await PushNotifications.createChannel({
    id: "alerts",
    name: "Alerts",
    description: "Machine alerts from your mill",
    importance: 5,
    vibration: true,
  });
  const token = await new Promise((resolve, reject) => {
    PushNotifications.addListener("registration", (t) => resolve(t.value));
    PushNotifications.addListener("registrationError", (e) =>
      reject(new Error(e.error || "Could not register for notifications.")),
    );
    PushNotifications.register();
  });
  await api.push.subscribe({ kind: "fcm", token, label: "Android app" });
  store.set(token);
}

async function enableWeb(publicKey) {
  if (!publicKey) throw new Error("Notifications are not set up on the server yet.");
  const permission = await Notification.requestPermission();
  if (permission !== "granted")
    throw new Error("Notifications are blocked. Allow them in your browser settings.");
  const reg = await navigator.serviceWorker.ready;
  const sub =
    (await reg.pushManager.getSubscription()) ||
    (await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyBytes(publicKey),
    }));
  await api.push.subscribe({ kind: "webpush", subscription: sub.toJSON() });
}

export async function enablePush(config) {
  if (pushSupport() === "native") return enableNative();
  return enableWeb(config.publicKey);
}

export async function disablePush() {
  if (pushSupport() === "native") {
    const token = store.get();
    store.set(null);
    if (token) await api.push.unsubscribe({ token });
    return;
  }
  const reg = await webRegistration();
  const sub = reg ? await reg.pushManager.getSubscription() : null;
  if (!sub) return;
  try {
    await api.push.unsubscribe({ endpoint: sub.endpoint });
  } finally {
    await sub.unsubscribe(); // even if the server could not be told (expired session)
  }
}

/** Tapping a notification in the Android app opens the Alerts page. */
export async function initNativePush() {
  if (!isNative()) return;
  const { PushNotifications } = await import("@capacitor/push-notifications");
  // Android shows no pop-up while the app is open, so show the alert inside the app instead.
  PushNotifications.addListener("pushNotificationReceived", (n) => {
    window.dispatchEvent(
      new CustomEvent("nsms:push", { detail: { title: n.title, body: n.body } }),
    );
  });
  PushNotifications.addListener("pushNotificationActionPerformed", () => {
    window.location.assign("/alerts");
  });
}
