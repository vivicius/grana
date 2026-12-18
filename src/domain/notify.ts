// Notificações do Nubank que o celular manda (MacroDroid) viram lançamentos.
// Os formatos variam; o leitor é tolerante e, na dúvida, deixa para você revisar em vez de lançar errado.
import { cleanName } from "./importer.ts";
import { today } from "./dates.ts";
import { categoryForName } from "./memory.ts";
import { brl, parseBRL } from "./money.ts";
import { matchRule } from "./rules.ts";
import { normalize } from "./text.ts";
import type { Account, Category, InboxItem, Rule, Tx } from "./types.ts";

export interface NotifParse { kind: "despesa" | "receita"; on: "cartao" | "conta"; amount: number; party: string }

const MONEY = /R\$\s*(\d{1,3}(?:\.\d{3})+,\d{2}|\d+,\d{2})/;
// mexe em dinheiro, mas não é um gasto/entrada: não lança
const IGNORE = /RENDEU|RENDIMENTO|LIMITE|RECUSAD|NEGAD|NAO (FOI )?APROVAD|NAO AUTORIZAD|NAO CONCLUID|CODIGO|SENHA|CASHBACK/;
// mexe em dinheiro de um jeito que eu não lanço sozinho (fatura, caixinha, investimento, estorno, boleto): você revisa
const REVIEW = /FATURA|ESTORN|AGENDAD|BOLETO|CAIXINHA|GUARDO|GUARDAD|RESGAT|APLICAC|INVESTI|CRIPTO|BITCOIN|BDR|DEVOLV/;
// aviso de cotação (alerta de preço do Nubank Cripto, dólar, ações): fala de um ativo que subiu/caiu/atingiu um valor,
// sem nenhuma ação sua (compra, venda, Pix...). Só informa: não lança nem pede revisão.
const ASSET = /CRIPTO|BITCOIN|\bBTC\b|ETHEREUM|\bETH\b|SOLANA|\bUSDC\b|\bXRP\b|LITECOIN|CARDANO|DOGECOIN|\bDOLAR\b|\bACOES\b|COTAC|ALERTA DE PRECO|PRECO D[OA]\b/;
const MOVE = /SUBIU|SUBIRAM|SUBINDO|CAIU|CAIRAM|CAINDO|VALORIZ|DESVALORIZ|\bALTA\b|\bQUEDA\b|COTAD|COTAC|ATINGIU|CHEGOU A|VARIA|VALENDO|\bVALE\b|\d\s?%|ALERTA/;
const ACTION = /\bCOMPRAS?\b|COMPROU|COMPRAD|\bVENDAS?\b|VENDEU|VENDID|APLIC|RESGAT|INVESTIU|\bPIX\b|TRANSFER|RECEB|PAGAMENTO|PAGOU|DEBITAD|CONCLUID|REALIZAD|EFETUAD/;
const END =/\s*(?:[.!;]|,|\s(?:PARA O CARTAO|NO CARTAO|COM O CARTAO|COM SEU CARTAO|NO CREDITO|NO DEBITO|VIA|FOI|ESTA|ESTÁ|EM\s+\d)\b|$)/;

function after(n: string, from: number, word: RegExp): string {
  const m = word.exec(n.slice(from));
  if (!m) return "";
  const rest = n.slice(from + m.index + m[0].length);
  const end = END.exec(rest);
  return rest.slice(0, end ? end.index : undefined).trim();
}

/** Lê uma notificação. "ignorar" = não é movimento; null = movimento que não sei lançar sozinho. */
export function parseNubank(title: string, text: string): NotifParse | "ignorar" | null {
  const n = normalize(`${title}. ${text}`);
  const m = MONEY.exec(n);
  if (!m) return "ignorar";
  if (IGNORE.test(n)) return "ignorar";
  if (ASSET.test(n) && MOVE.test(n) && !ACTION.test(n)) return "ignorar";
  if (REVIEW.test(n)) return null;
  const amount = parseBRL(m[1]);
  if (!amount || amount <= 0) return null;
  const pos = m.index + m[0].length;
  const pix = /\bPIX\b|TRANSFER/.test(n);
  if (pix && /RECEB/.test(n)) return { kind: "receita", on: "conta", amount, party: after(n, pos, /\bDE\s+/) };
  if (/PIX NO CREDITO|PIX (NO|COM O) CARTAO/.test(n)) return { kind: "despesa", on: "cartao", amount, party: after(n, pos, /\bPARA\s+/) };
  if (pix && /ENVI|REALIZ|FEZ|PAGOU|PAGAMENTO/.test(n)) return { kind: "despesa", on: "conta", amount, party: after(n, pos, /\bPARA\s+/) };
  if (/COMPRA|APROVAD|NUPAY/.test(n)) {
    return { kind: "despesa", on: /DEBITO/.test(n) ? "conta" : "cartao", amount, party: after(n, pos, /\b(?:APROVAD[AO]\s+)?(?:EM|NO ESTABELECIMENTO|NA LOJA)\s+(?!\d+\s*X\b)/) }; // "em 1x" é parcela, não a loja
  }
  return null;
}

/** Rascunho de lançamento para uma notificação que ficou para revisar (abre a tela de lançar já preenchida).
 *  Categoria: a da regra, ou a do mesmo nome da última vez, e na falta delas Alimentação (gasto). */
export function notificationPreset(item: InboxItem, ctx: NotifCtx): {
  kind: "despesa" | "receita"; amount: number | null; accountId?: string; name: string; date: string; categoryId: string | null;
} {
  const n = normalize(`${item.title ?? ""}. ${item.text ?? ""}`);
  const p = parseNubank(item.title ?? "", item.text ?? "");
  const m = MONEY.exec(n);
  const kind = p && p !== "ignorar" ? p.kind : /RECEB|ESTORN|DEVOLV|RESGAT/.test(n) ? "receita" : "despesa";
  const amount = p && p !== "ignorar" ? p.amount : m ? parseBRL(m[1]) : null;
  const on = p && p !== "ignorar" ? p.on : kind === "receita" ? "conta" : /CARTAO|CREDITO|FATURA/.test(n) ? "cartao" : "conta";
  const accountId = ctx.accounts.find((a) => a.type === on && !a.archived)?.id;
  const party = p && p !== "ignorar" ? p.party : "";
  const rule = party ? matchRule(ctx.rules, party, kind === "despesa" ? -(amount ?? 0) : amount ?? 0) : null;
  const name = rule?.name || (party ? cleanName(party) : "");
  const usable = (id: string | null | undefined) => id && ctx.categories.some((c) => c.id === id && c.kind === kind) ? id : null;
  const food = ctx.categories.find((c) => c.kind === "despesa" && (c.id === "alimentacao" || normalize(c.name).startsWith("ALIMENT")))?.id ?? null;
  const categoryId = usable(rule?.categoryId) ?? (name ? categoryForName(name, ctx.txs, ctx.categories, kind) : null) ?? (kind === "despesa" ? food : null);
  const when = item.createdAt < 1e12 ? item.createdAt * 1000 : item.createdAt;
  return { kind, amount: amount && amount > 0 ? amount : null, accountId, name, date: today(new Date(when || Date.now())), categoryId };
}

/** Texto do aviso "lançado" (o celular avisa sem som). */
export function launchNote(tx: Tx, accName: string, catName: string | null): { title: string; body: string } {
  const v = brl(Math.abs(tx.amount));
  return {
    title: tx.kind === "receita" ? `Entrou: ${tx.name} ${v}` : `Lançado: ${tx.name} ${v}`,
    body: `${accName} · ${catName ?? "sem categoria (toque para escolher)"}`,
  };
}

export interface NotifCtx { accounts: Account[]; rules: Rule[]; categories: Category[]; txs: Tx[] }
export type NotifResult = { status: "lancar"; tx: Tx; parsed: NotifParse } | { status: "repetida" | "revisar" | "ignorar"; tx?: undefined; parsed?: NotifParse };

const WINDOW = 10 * 60_000; // 10 min: a mesma compra avisada de novo, ou lançada à mão na hora

export function notificationTx(item: InboxItem, ctx: NotifCtx): NotifResult {
  const p = parseNubank(item.title ?? "", item.text ?? "");
  if (p === "ignorar") return { status: "ignorar" };
  if (!p) return { status: "revisar" };
  const acc = ctx.accounts.find((a) => a.type === p.on && !a.archived);
  if (!acc) return { status: "revisar", parsed: p };
  const id = item.id.startsWith("ntf_") ? item.id : `ntf_${item.id}`;
  const amount = p.kind === "despesa" ? -p.amount : p.amount;
  const when = item.createdAt < 1e12 ? item.createdAt * 1000 : item.createdAt;
  const twin = ctx.txs.find((t) => t.id === id || (t.accountId === acc.id && t.amount === amount && t.status === "ok"
    && ["notificacao", "manual", "atalho"].includes(t.source) && Math.abs(t.createdAt - when) <= WINDOW));
  if (twin) return { status: "repetida", parsed: p };
  const rule = matchRule(ctx.rules, p.party, amount);
  const fallback = p.kind === "receita" ? "Pix recebido" : p.on === "conta" ? "Pix enviado" : "Compra no cartão";
  const name = rule?.name || (p.party ? cleanName(p.party) : fallback);
  const description = `${item.title ?? ""} · ${item.text ?? ""}`.trim();
  const tx: Tx = {
    id, date: today(new Date(when)), amount, accountId: acc.id, kind: p.kind,
    categoryId: rule?.categoryId ?? categoryForName(name, ctx.txs, ctx.categories, p.kind),
    name, description, status: "ok", source: "notificacao", createdAt: when,
  };
  return { status: "lancar", tx, parsed: p };
}
