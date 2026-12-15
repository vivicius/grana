// Bitcoin ao vivo direto da Binance (WebSocket público, sem chave). US$ e R$ no mesmo fluxo.
import { useEffect, useState } from "react";

export interface LiveBtc { usd: number; brl: number | null; ch24: number; at: number }

const URL = "wss://stream.binance.com:9443/stream?streams=btcusdt@miniTicker/btcbrl@miniTicker";

export function useLiveBtc(enabled = true): LiveBtc | null {
  const [v, setV] = useState<LiveBtc | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let ws: WebSocket | null = null;
    let retry = 0;
    let timer: number | undefined;
    let alive = true;
    let last = 0;
    const open = () => {
      if (!alive || document.hidden) return;
      ws = new WebSocket(URL);
      ws.onmessage = (e) => {
        const msg = JSON.parse(e.data) as { data: { s: string; c: string; o: string } };
        const { s, c, o } = msg.data;
        retry = 0;
        const now = Date.now();
        setV((prev) => {
          if (s === "BTCUSDT") {
            if (now - last < 1000 && prev) return prev; // no máximo 1 atualização por segundo
            last = now;
            return { usd: +c, brl: prev?.brl ?? null, ch24: (+c / +o - 1) * 100, at: now };
          }
          return prev ? { ...prev, brl: +c } : { usd: 0, brl: +c, ch24: 0, at: now };
        });
      };
      ws.onclose = () => {
        if (!alive) return;
        timer = setTimeout(open, Math.min(30000, 2000 * 2 ** retry++));
      };
    };
    // na aba escondida, desliga (economiza bateria no celular)
    const vis = () => {
      if (document.hidden) ws?.close();
      else if (!ws || ws.readyState === WebSocket.CLOSED) open();
    };
    open();
    document.addEventListener("visibilitychange", vis);
    return () => {
      alive = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", vis);
      ws?.close();
    };
  }, [enabled]);
  return v;
}
