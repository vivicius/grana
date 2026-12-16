// Manda notificação para os aparelhos dele pelo Firebase Cloud Messaging (API v1).
import type { Note } from "./plan.ts";

/** Devolve os tokens que o Google disse que não existem mais (para tirar da lista). */
export async function sendAll(project: string, token: string, devices: string[], notes: Note[]): Promise<string[]> {
  const dead = new Set<string>();
  for (const n of notes) {
    for (const device of devices) {
      if (dead.has(device)) continue;
      const res = await fetch(`https://fcm.googleapis.com/v1/projects/${project}/messages:send`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({
          message: {
            token: device,
            data: { title: n.title, body: n.body, url: n.url, tag: n.tag, ...(n.silent ? { silent: "1" } : {}) },
            webpush: { headers: { Urgency: "high", TTL: "86400" } },
          },
        }),
      });
      if (res.ok) continue;
      const text = await res.text();
      if (res.status === 404 || text.includes("UNREGISTERED")) dead.add(device);
      else console.warn(`notificação falhou (${res.status})`);
    }
  }
  return [...dead];
}
