/// <reference types="vitest" />
import { fileURLToPath, URL } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";
import { VitePWA } from "vite-plugin-pwa";

const envDir = fileURLToPath(new URL("../..", import.meta.url));

/** İlk pakette her zaman gereken kütüphaneler (bkz. `build.rollupOptions`). */
const VENDOR =
  /node_modules\/(?:\.pnpm\/[^/]+\/node_modules\/)?(?:react|react-dom|scheduler|react-router|@tanstack\/[^/]+|zod)\//;

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, envDir, "VITE_");
  return {
    envDir,
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: "autoUpdate",
        includeAssets: ["favicon.svg", "apple-touch-icon.png"],
        manifest: {
          name: "KAGZ Süper Lig",
          short_name: "KAGZ Lig",
          description: "Arkadaşlar arası futbol menajerlik ligi",
          lang: "tr",
          theme_color: "#0E141B",
          background_color: "#0E141B",
          display: "standalone",
          orientation: "portrait",
          start_url: "/",
          icons: [
            { src: "pwa-192x192.png", sizes: "192x192", type: "image/png" },
            { src: "pwa-512x512.png", sizes: "512x512", type: "image/png" },
            {
              src: "pwa-maskable-512x512.png",
              sizes: "512x512",
              type: "image/png",
              purpose: "maskable",
            },
          ],
        },
        workbox: {
          // API yanıtları önbelleğe alınmaz; yalnızca uygulama kabuğu.
          // Doğrudan açılan maç özetinde eski görüntüleyiciye takılma.
          // Bağlantı kesilirse uygulama kabuğu yine önbellekten açılır.
          navigateFallbackDenylist: [/^\/api/, /^\/matches\/[^/?]+\/3d(?:\?|$)/],
          runtimeCaching: [
            {
              urlPattern: ({ request, url }) =>
                request.mode === "navigate" &&
                url.origin === self.location.origin &&
                /^\/matches\/[^/]+\/3d$/.test(url.pathname),
              handler: "NetworkOnly",
              options: {
                fetchOptions: { cache: "no-cache" },
                precacheFallback: { fallbackURL: "/index.html" },
              },
            },
          ],
          globIgnores: ["**/mockServiceWorker.js", "**/push-sw.js"],
          // Telefon bildirimi: bildirimi gösteren ve dokununca sayfayı açan parça.
          importScripts: ["push-sw.js"],
        },
        // Geliştirmede kapalı: MSW'nin service worker'ı ile çakışmasın.
        devOptions: { enabled: false },
      }),
    ],
    resolve: {
      alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
    },
    build: {
      rollupOptions: {
        output: {
          // Temel kütüphaneler ayrı parçada: uygulama kodu değişince telefona yeniden inmez.
          // (three ve livekit zaten kendi sayfasıyla birlikte ayrı yüklenir.)
          manualChunks(id) {
            return VENDOR.test(id) ? "vendor" : undefined;
          },
        },
      },
    },
    server: {
      port: 5173,
      proxy: {
        "/api": { target: env.VITE_API_URL || "http://localhost:3000", changeOrigin: true },
      },
    },
    test: {
      environment: "jsdom",
      setupFiles: ["./src/test-setup.ts"],
      css: false,
      // CI makinesi yavaş (sunucunun veritabanı testleriyle aynı anda koşar); 5 sn sınırı ara sıra yetmiyordu.
      testTimeout: 15_000,
    },
  };
});
