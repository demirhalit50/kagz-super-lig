import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { App } from "./App";
import { IntroSplash } from "./components/brand/IntroSplash";
import { CelebrationLayer } from "./components/ui/celebration";
import { Toaster } from "./components/ui/toaster";
import { handleTotpRequired } from "./features/admin/TotpGate";
import { API_MODE } from "./lib/api";
import { reloadForNewVersion } from "./lib/lazy-page";
import { shouldRetryQuery } from "./lib/query-retry";
import { successMessage, toast } from "./lib/toast";
import "./index.css";

// Admin isteği "kod gerekli" ile düşerse (doğrulama 12 saatte düşer) panel kod ekranına döner.
const queryClient: QueryClient = new QueryClient({
  queryCache: new QueryCache({ onError: (err) => handleTotpRequired(queryClient, err) }),
  mutationCache: new MutationCache({
    onError: (err) => handleTotpRequired(queryClient, err),
    // Mesajını `meta.success` ile veren işlem bitince bildirim şeridinde görünür (lib/toast.ts).
    onSuccess: (data, variables, _context, mutation) => {
      const message = successMessage(mutation.meta, data, variables);
      if (message) toast(message);
    },
  }),
  defaultOptions: {
    queries: {
      retry: shouldRetryQuery,
      refetchOnWindowFocus: false,
      staleTime: 30_000,
    },
  },
});

// Yeni sürüm yayınlanınca eski sekmenin istediği parça sunucuda kalmaz: sayfa bir kez yenilenir.
window.addEventListener("vite:preloadError", (event) => {
  if (reloadForNewVersion()) event.preventDefault();
});

/** VITE_API_MODE=mock iken MSW sahte API'yi başlatır (yalnızca geliştirmede). */
async function enableMocking() {
  if (!import.meta.env.DEV || API_MODE !== "mock") return;
  const { worker } = await import("./mocks/browser");
  await worker.start({ onUnhandledRequest: "bypass", quiet: true });
}

void enableMocking().then(() => {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <App />
        </BrowserRouter>
        <Toaster />
        <CelebrationLayer />
        <IntroSplash />
      </QueryClientProvider>
    </StrictMode>,
  );
});
