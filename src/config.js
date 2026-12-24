const env = import.meta.env;

const flag = (value, fallback = false) =>
  value === undefined || value === "" ? fallback : value === "true";
const num = (value, fallback) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

// Written as a plain comparison on purpose: the bundler replaces it with a constant
// at build time and removes the demo data (fake accounts, simulator) from production
// builds. Demo data is opt-in so production can never ship it by accident.
export const USE_MOCK = import.meta.env.VITE_USE_MOCK === "true";

export const config = {
  apiUrl: env.VITE_API_URL || "/api",
  apiCredentials: flag(env.VITE_API_CREDENTIALS, false),
  apiTimeoutMs: num(env.VITE_API_TIMEOUT_MS, 15000),
  pollMs: num(env.VITE_POLL_INTERVAL_MS, 5000),
  staleAfterMs: 120000,
  // The Packages page (ordering and payment) is hidden until VITE_PACKAGES_ENABLED=true.
  packagesEnabled: flag(env.VITE_PACKAGES_ENABLED, false),
  company: {
    name: env.VITE_COMPANY_NAME || "RicemillMart",
    address: env.VITE_COMPANY_ADDRESS || "",
    phone: env.VITE_COMPANY_PHONE || "",
    email: env.VITE_COMPANY_EMAIL || "",
  },
};
