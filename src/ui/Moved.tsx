// Quando o Grana ganhou endereço próprio (grana-bdd9a.web.app), a cópia no GitHub Pages passou a avisar.
// Lá, "Já mudei" apaga deste aparelho tudo o que o Grana guardava no endereço antigo (o endereço é
// dividido com outros sites seus, então ficar só no novo é mais seguro). Os dados continuam na nuvem.
import { useState } from "react";
import { Icon } from "./icons.tsx";

const NEW_HOME = (import.meta.env.VITE_NEW_HOME as string | undefined) || "";
const isOld = !!NEW_HOME && location.origin !== new URL(NEW_HOME).origin;

export function MovedBanner() {
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!isOld) return null;

  const leave = async () => {
    if (!sure) { setSure(true); return; }
    setBusy(true);
    setErr(null);
    try {
      const reg = await navigator.serviceWorker?.getRegistration();
      await (await reg?.pushManager.getSubscription())?.unsubscribe().catch(() => false); // para de receber aviso aqui
      for (const k of await caches.keys()) if (k.startsWith("grana")) await caches.delete(k);
      await reg?.unregister();
      const { hasFirebase } = await import("../data/firebase-config.ts");
      const fs = hasFirebase() ? await import("../data/firestore.ts") : null;
      if (fs?.firebase().auth.currentUser) await fs.signOutAndForget(() => location.replace(NEW_HOME));
      else location.replace(NEW_HOME);
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="banner c-azul stack-sm" style={{ marginBottom: 14, alignItems: "stretch", flexDirection: "column" }}>
      <span><Icon name="RocketLaunch" size={18} /> <b>O Grana tem endereço novo, só dele:</b> {new URL(NEW_HOME).host}. Abra por lá, instale de novo e ligue as notificações em Ajustes.</span>
      <div className="row wrap" style={{ gap: 8 }}>
        <a className="btn sm" href={NEW_HOME}>Abrir o endereço novo</a>
        <button className="btn sm ghost" disabled={busy} onClick={leave}>
          {busy ? "Apagando…" : sure ? "Confirmar: apagar a cópia daqui" : "Já mudei: apagar daqui"}
        </button>
      </div>
      {err && <span className="small neg">{err}</span>}
    </div>
  );
}
