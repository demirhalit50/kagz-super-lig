import { liveStreamPath, type LiveState, type LiveTime } from "@kagz/shared";
import { useQueryClient } from "@tanstack/react-query";
import { startTransition, useCallback, useEffect, useRef, useState } from "react";
import { applyLiveMessage, emptyLiveStore, liveTimeNow, type LiveStore } from "./live-store";

/**
 * Canlı odaya bağlanır (SSE). Bağlantı koparsa tarayıcı kendisi yeniden bağlanır; bu sırada
 * `reconnecting` true olur. Maç bitince maç sorguları yenilenir ve sayfa rapora/tekrara geçer.
 */
export function useLiveMatch(fixtureId: string) {
  const qc = useQueryClient();
  const [store, setStore] = useState<LiveStore>(emptyLiveStore);
  const [reconnecting, setReconnecting] = useState(false);

  useEffect(() => {
    setStore(emptyLiveStore);
    let es: EventSource | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let attempt = 0;
    const connect = () => {
      es = new EventSource(`/api${liveStreamPath(fixtureId)}`);
      es.onopen = () => {
        attempt = 0;
        setReconnecting(false);
      };
      es.onerror = () => {
        setReconnecting(true);
        // Tarayıcı ağ kopmasında kendisi yeniden bağlanır; sunucu bağlantıyı reddederse (ör. HTTP
        // hata kodu) vazgeçer ve akış kapanır. O zaman biz artan aralıkla yeniden deneriz.
        if (es?.readyState !== EventSource.CLOSED) return;
        es.close();
        clearTimeout(retry);
        retry = setTimeout(connect, liveRetryDelayMs(attempt++));
      };
      es.onmessage = (e: MessageEvent<string>) => {
        let data: unknown;
        try {
          data = JSON.parse(e.data);
        } catch {
          return;
        }
        setStore((s) => applyLiveMessage(s, data, Date.now()));
      };
    };
    connect();
    return () => {
      clearTimeout(retry);
      es?.close();
    };
  }, [fixtureId]);

  const finished = store.state?.phase === "finished";
  useEffect(() => {
    if (!finished) return;
    void qc.invalidateQueries({ queryKey: ["match", fixtureId] });
    void qc.invalidateQueries({ queryKey: ["fixtures"] });
    void qc.invalidateQueries({ queryKey: ["standings"] });
  }, [finished, qc, fixtureId]);

  /** Hız işleminin yanıtı (yeni durum) akıştan önce gelirse hemen göster. */
  const applyState = useCallback((state: LiveState) => {
    setStore((s) => applyLiveMessage(s, { type: "state", state }, Date.now()));
  }, []);

  return { store, reconnecting, applyState };
}

/** Kapanan canlı akışa yeniden bağlanma beklemesi (ms): 2, 4, 8, 16 sn, sonra 30 sn. */
export function liveRetryDelayMs(attempt: number): number {
  return Math.min(30_000, 2000 * 2 ** attempt);
}

/** Ortak saat: her karede sunucu saatine göre maç zamanını hesaplar. */
export function useLiveClock(store: LiveStore): LiveTime | null {
  const [time, setTime] = useState<LiveTime | null>(() => liveTimeNow(store, Date.now()));
  const storeRef = useRef(store);
  storeRef.current = store;

  useEffect(() => {
    let raf = 0;
    const tick = () => {
      // Ağır 3D karelerinin her biri sayfa geçişini yeniden başlatmasın.
      startTransition(() => setTime(liveTimeNow(storeRef.current, Date.now())));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  return time;
}
