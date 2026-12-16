import { useState } from "react";
import { Icon } from "../ui/icons.tsx";
import { MovedBanner } from "../ui/Moved.tsx";

export default function Login({ error, onRetry }: { error?: string | null; onRetry?: () => void }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function go() {
    setBusy(true);
    setMsg(null);
    try {
      const fs = await import("../data/firestore.ts");
      if (error) { await fs.signOut(); onRetry?.(); }
      await fs.signIn();
    } catch (e) {
      setMsg("Não consegui entrar: " + ((e as Error).message ?? e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login">
      <div className="card stack">
        <MovedBanner />
        <div className="logo"><span className="logo-mark"><Icon name="Coins" size={20} /></span> Grana</div>
        <p style={{ margin: 0 }}>Suas finanças, iguais no celular e no computador.</p>
        {(error || msg) && <div className="banner c-salmao"><Icon name="Warning" /> {error ?? msg}</div>}
        <button className="btn primary wide" onClick={go} disabled={busy}>
          {busy ? "Entrando…" : error ? "Entrar com outra conta Google" : "Entrar com Google"}
        </button>
        <p className="muted small" style={{ margin: 0 }}>Só a sua conta tem acesso aos dados. Qualquer outra pessoa que entrar aqui não vê nada.</p>
      </div>
    </div>
  );
}
