import { liveStreamPath, type LiveState, type LiveTime } from "@kagz/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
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
    const es = new EventSource(`/api${liveStreamPath(fixtureId)}`);
    es.onopen = () => setReconnecting(false);
    es.onerror = () => setReconnecting(true);
    es.onmessage = (e: MessageEvent<string>) => {
      let data: unknown;
      try {
        data = JSON.parse(e.data);
      } catch {
        return;
      }
      setStore((s) => applyLiveMessage(s, data, Date.now()));
    };
    return () => es.close();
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

/** Ortak saat: her karede sunucu saatine göre maç zamanını hesaplar. */
export function useLiveClock(store: LiveStore): LiveTime | null {
  const [time, setTime] = useState<LiveTime | null>(() => liveTimeNow(store, Date.now()));
  const storeRef = useRef(store);
  storeRef.current = store;

  useEffect(() => {
    let raf = 0;
    const tick = () => {
      setTime(liveTimeNow(storeRef.current, Date.now()));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  return time;
}
