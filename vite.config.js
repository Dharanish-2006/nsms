import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  // "capacitor" builds go inside the Android/iOS app, which ships its own copy of the
  // files, so they get no service worker (see docs/MOBILE-APP.md).
  const native = mode === "capacitor";
  return {
    base: env.VITE_BASE_PATH || "/",
    plugins: [
      react(),
      VitePWA({
        disable: native,
        injectRegister: false, // registered in src/pwa.js
        registerType: "autoUpdate",
        manifest: {
          name: "RicemillMart Smart Milling System",
          short_name: "RicemillMart",
          description: "Live energy and motor monitoring for your rice mill.",
          lang: "en-IN",
          start_url: "/",
          scope: "/",
          display: "standalone",
          orientation: "portrait",
          background_color: "#ffffff",
          theme_color: "#1e6b3c",
          icons: [
            { src: "/favicon-192.png", sizes: "192x192", type: "image/png" },
            { src: "/favicon-512.png", sizes: "512x512", type: "image/png" },
            {
              src: "/icon-maskable-512.png",
              sizes: "512x512",
              type: "image/png",
              purpose: "maskable",
            },
          ],
        },
        workbox: {
          // Only the app shell is cached (so the app opens instantly and offline).
          // Live data is never cached: /api and the Django pages always go to the network.
          globPatterns: ["**/*.{js,css,html,svg,png,ico,woff2}"],
          globIgnores: ["og-image.png", "push-sw.js"],
          maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
          navigateFallback: "/index.html",
          navigateFallbackDenylist: [
            /^\/api\//,
            /^\/django-admin\//,
            /^\/static\//,
            /^\/(sitemap\.xml|robots\.txt)$/,
          ],
          importScripts: ["/push-sw.js"], // alert notifications (public/push-sw.js)
          cleanupOutdatedCaches: true,
          clientsClaim: true,
          skipWaiting: true,
        },
      }),
    ],
    server: {
      port: 5173,
      proxy: env.VITE_DEV_API_PROXY
        ? { "/api": { target: env.VITE_DEV_API_PROXY, changeOrigin: true } }
        : undefined,
    },
    build: {
      target: "es2022",
      sourcemap: false,
    },
    test: {
      environment: "node",
      include: ["src/**/*.test.js"],
    },
  };
});
