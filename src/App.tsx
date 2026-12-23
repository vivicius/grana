// Escolhe onde os dados moram (Firebase com login, ou só este navegador) e abre o app.
import { useEffect, useMemo, useState } from "react";
import type { User } from "firebase/auth";
import { hasFirebase } from "./data/firebase-config.ts";
import { createLocalRepo } from "./data/local.ts";
import type { Repo } from "./data/repo.ts";
import { StoreProvider } from "./data/store.tsx";
import Login from "./pages/Login.tsx";
import Shell from "./ui/Shell.tsx";
import { ToastProvider } from "./ui/kit.tsx";

export default function App() {
  return <ToastProvider>{hasFirebase() ? <CloudApp /> : <LocalApp />}</ToastProvider>;
}

function LocalApp() {
  const repo = useMemo(() => createLocalRepo(), []);
  const seed = useMemo(() => !localStorage.getItem("grana2:settings"), []);
  return <StoreProvider repo={repo} seed={seed}><Shell /></StoreProvider>;
}

function CloudApp() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [boot, setBoot] = useState<{ repo: Repo; seed: boolean } | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let stop = () => {};
    import("./data/firestore.ts").then(({ onUser }) => { stop = onUser(setUser); });
    return () => stop();
  }, []);

  useEffect(() => {
    if (!user) { setBoot(null); return; }
    let alive = true;
    import("./data/firestore.ts").then(async ({ createFirestoreRepo, serverSettings }) => {
      let seed = false;
      try {
        const s = await serverSettings(user.uid);
        seed = !s?.seededAt;
      } catch (e) {
        const code = (e as { code?: string }).code;
        if (code === "permission-denied") { if (alive) setErr(`A conta ${user.email ?? "Google"} ainda não foi liberada. Mande esse e-mail para quem cuida do Grana, ou entre com outra conta.`); return; }
        // offline: abre com o que está no cache e não semeia
      }
      if (alive) setBoot({ repo: createFirestoreRepo(user.uid), seed });
    });
    return () => { alive = false; };
  }, [user]);

  if (user === undefined) return <div className="login"><p className="muted">Abrindo…</p></div>;
  if (!user || err) return <Login error={err} onRetry={() => setErr(null)} />;
  if (!boot) return <div className="login"><p className="muted">Carregando seus dados…</p></div>;
  return <StoreProvider key={user.uid} repo={boot.repo} seed={boot.seed} name={user.displayName}><Shell /></StoreProvider>;
}
