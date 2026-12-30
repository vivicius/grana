// Lança sozinho o que chegou pelas notificações do celular (MacroDroid -> caixa de entrada).
// O id do lançamento vem da notificação, então dois aparelhos abertos ao mesmo tempo não duplicam.
import { useEffect, useRef } from "react";
import { useStore } from "../data/store.tsx";
import { accountLabel } from "../domain/banks.ts";
import { brl } from "../domain/money.ts";
import { boletoNotice, placeBoleto } from "../domain/boletos.ts";
import { boletoNote, launchNote, notificationTx } from "../domain/notify.ts";
import { guessBill } from "../domain/payees.ts";
import { emailBoleto } from "./BoletoList.tsx";
import type { Tx } from "../domain/types.ts";
import { pushDayLimit } from "./DayLimit.tsx";
import { useToast } from "./kit.tsx";

/** O mesmo aviso sem som que o robô manda (mesma "tag": se os dois mandarem, fica um só). */
async function phoneNotice(tag: string, title: string, body: string, url: string) {
  if (typeof Notification === "undefined" || Notification.permission !== "granted" || !("serviceWorker" in navigator)) return;
  const reg = await navigator.serviceWorker.getRegistration().catch(() => undefined);
  await reg?.showNotification(title, {
    body, tag, silent: true, icon: "./icons/icon-192.png", badge: "./icons/badge-96.png", data: { url }, lang: "pt-BR",
  } as NotificationOptions).catch(() => {});
}

export function NotificationInbox() {
  const s = useStore();
  const toast = useToast();
  const seen = useRef(new Set<string>());
  const label = (id: string) => { const a = s.accById.get(id); return a ? accountLabel(a) : ""; };
  useEffect(() => {
    if (!s.ready) return;
    const items = s.inbox.filter((i) => i.type === "notificacao" && !seen.current.has(i.id)).sort((a, b) => a.createdAt - b.createdAt);
    if (!items.length) return;
    const txs = [...s.txs];
    let insts = s.billInstances;
    const added: Tx[] = [];
    const undo: (() => void)[] = [];
    for (const it of items) {
      seen.current.add(it.id);
      const r = notificationTx(it, { accounts: s.accounts, rules: s.rules, categories: s.categories, txs, bills: s.bills, billInstances: insts });
      if (r.status === "revisar") {
        // fica em Importar > "Do celular" para você decidir; avisa uma vez só por aparelho
        const key = `grana:avisou:${it.id}`;
        if (!localStorage.getItem(key)) {
          localStorage.setItem(key, "1");
          phoneNotice(`ntf_${it.id}`, "Para revisar no Grana", `${it.title ?? ""}: ${it.text ?? ""}`.slice(0, 200),
            boletoNotice(it.title ?? "", it.text ?? "") ? "./#/contas" : `./#/lancar/${encodeURIComponent(it.id)}`);
        }
        continue;
      }
      if (r.status === "boleto") { // conta a pagar: preenche a do mês (o gasto entra quando você pagar)
        s.upsert("billInstances", r.inst);
        insts = [...insts.filter((i) => i.id !== r.inst.id), r.inst];
        if (!r.repeated) {
          const n = boletoNote(r.inst, r.name);
          phoneNotice(`ntf_${it.id}`, n.title, n.body, "./#/contas");
          toast(`${n.title}. ${n.body}`);
        }
      }
      if (r.status === "lancar") {
        s.upsert("txs", r.tx);
        txs.push(r.tx);
        undo.push(() => s.removeIds("txs", [r.tx, ...(r.more ?? [])].map((t) => t.id)));
        for (const t of r.more ?? []) { s.upsert("txs", t); txs.push(t); } // compra parcelada: as próximas ficam previstas
        if (r.peer) { // a outra ponta: fatura no cartão, ou o Pix que saiu do outro banco seu (já estava lançado e muda)
          const peer = r.peer, at = txs.findIndex((t) => t.id === peer.id), was = at >= 0 ? txs[at] : null;
          s.upsert("txs", peer);
          if (was) txs[at] = peer; else txs.push(peer);
          undo.push(() => (was ? s.upsert("txs", was) : s.removeIds("txs", [peer.id])));
        }
        added.push(r.tx);
        if (r.billPaid) { // é a cobrança de uma conta fixa: a conta do mês fica paga com este lançamento
          s.upsert("billInstances", r.billPaid);
          insts = [...insts.filter((i) => i.id !== r.billPaid!.id), r.billPaid];
        }
        const cat = r.tx.categoryId ? s.categories.find((c) => c.id === r.tx.categoryId)?.name ?? null : null;
        const n = launchNote(r.tx, label(r.tx.accountId), cat, !!r.billPaid);
        phoneNotice(`ntf_${it.id}`, n.title, n.body, "./#/lancamentos");
      } else localStorage.removeItem(`grana:avisou:${it.id}`);
      s.remove("inbox", it.id);
    }
    // a barra do limite vai junto com o aviso de "Lançado", sem esperar a tela redesenhar
    if (added.length) pushDayLimit(s.settings.dayLimits, txs, s.today, s.categories);
    if (added.length === 1) {
      const t = added[0];
      toast(`Do celular: ${t.name} ${brl(Math.abs(t.amount))} (${label(t.accountId)})`, () => undo.reverse().forEach((f) => f()));
    } else if (added.length > 1) {
      toast(`Do celular: ${added.length} lançamentos`, () => undo.reverse().forEach((f) => f()));
    }
  }, [s.ready, s.inbox, s.txs, s.accounts, s.rules, s.categories, s.bills, s.billInstances]); // eslint-disable-line react-hooks/exhaustive-deps
  // o mesmo boleto que o celular já avisou chegou pelo e-mail: só completa o que faltava (vencimento, código, Pix).
  // Se o código for outro, não mexe: fica em "Boletos para conferir", com os dois lado a lado
  useEffect(() => {
    if (!s.ready) return;
    let insts = s.billInstances;
    for (const it of s.inbox) {
      if (it.type !== "boleto" || seen.current.has(it.id)) continue;
      const bill = guessBill(it.payee ?? "", s.bills, s.categories);
      const put = bill && placeBoleto(emailBoleto(it), bill, insts);
      if (!put?.repeated || put.clash) continue;
      seen.current.add(it.id);
      if (put.remove) s.remove("billInstances", put.remove);
      s.upsert("billInstances", put.inst);
      insts = [...insts.filter((i) => i.id !== put.inst.id && i.id !== put.remove), put.inst];
      s.remove("inbox", it.id);
    }
  }, [s.ready, s.inbox, s.bills, s.billInstances, s.categories]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
