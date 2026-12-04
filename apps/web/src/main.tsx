import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { App } from "./App";
import { IntroSplash } from "./components/brand/IntroSplash";
import { handleTotpRequired } from "./features/admin/TotpGate";
import { API_MODE } from "./lib/api";
import { shouldRetryQuery } from "./lib/query-retry";
import "./index.css";

// Admin isteği "kod gerekli" ile düşerse (doğrulama 12 saatte düşer) panel kod ekranına döner.
const queryClient: QueryClient = new QueryClient({
  queryCache: new QueryCache({ onError: (err) => handleTotpRequired(queryClient, err) }),
  mutationCache: new MutationCache({ onError: (err) => handleTotpRequired(queryClient, err) }),
  defaultOptions: {
    queries: {
      retry: shouldRetryQuery,
      refetchOnWindowFocus: false,
      staleTime: 30_000,
    },
  },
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
        <IntroSplash />
      </QueryClientProvider>
    </StrictMode>,
  );
});
