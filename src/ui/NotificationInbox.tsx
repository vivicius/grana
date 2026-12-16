// Lança sozinho o que chegou pelas notificações do celular (MacroDroid -> caixa de entrada).
// O id do lançamento vem da notificação, então dois aparelhos abertos ao mesmo tempo não duplicam.
import { useEffect, useRef } from "react";
import { useStore } from "../data/store.tsx";
import { brl } from "../domain/money.ts";
import { notificationTx } from "../domain/notify.ts";
import type { Tx } from "../domain/types.ts";
import { useToast } from "./kit.tsx";

export function NotificationInbox() {
  const s = useStore();
  const toast = useToast();
  const seen = useRef(new Set<string>());
  useEffect(() => {
    if (!s.ready) return;
    const items = s.inbox.filter((i) => i.type === "notificacao" && !seen.current.has(i.id)).sort((a, b) => a.createdAt - b.createdAt);
    if (!items.length) return;
    const txs = [...s.txs];
    const added: Tx[] = [];
    for (const it of items) {
      seen.current.add(it.id);
      const r = notificationTx(it, { accounts: s.accounts, rules: s.rules, categories: s.categories, txs });
      if (r.status === "revisar") continue; // fica em Importar > "Do celular" para você decidir
      if (r.status === "lancar") {
        s.upsert("txs", r.tx);
        txs.push(r.tx);
        added.push(r.tx);
      }
      s.remove("inbox", it.id);
    }
    if (added.length === 1) {
      const t = added[0];
      toast(`Do celular: ${t.name} ${brl(Math.abs(t.amount))} (${s.accById.get(t.accountId)?.name ?? ""})`, () => s.removeIds("txs", [t.id]));
    } else if (added.length > 1) {
      toast(`Do celular: ${added.length} lançamentos`, () => s.removeIds("txs", added.map((t) => t.id)));
    }
  }, [s.ready, s.inbox, s.txs, s.accounts, s.rules, s.categories]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
