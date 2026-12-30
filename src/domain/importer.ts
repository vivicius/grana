// Leitura de extratos do Nubank (CSV da conta, CSV da fatura, OFX) e montagem da lista de revisão.
import { invoiceOf, itemInvoiceMonth } from "./card.ts";
import { inStartingValue } from "./start.ts";
import { addMonths, daysBetween, shiftMonth } from "./dates.ts";
import { installmentGroup, installmentId, parseInstallment, projectInstallments } from "./installments.ts";
import { parseBRL } from "./money.ts";
import { matchRule } from "./rules.ts";
import { hash, normalize, titleCase } from "./text.ts";
import type { Account, Rule, Tx, TxKind } from "./types.ts";

export type FileKind = "conta" | "cartao" | "desconhecido";
export interface ParsedRow { date: string; amount: number; description: string; externalId: string; synthetic?: boolean } // synthetic: id montado por nós (o banco não deu)
export interface ParseResult { kind: FileKind; rows: ParsedRow[] }

/** CSV com aspas ("a, b" fica num campo só). Detecta , ou ; como separador. */
export function parseCsv(text: string): string[][] {
  text = text.replace(/^﻿/, "");
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const sep = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) { row.push(field); field = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      if (row.some((f) => f.trim() !== "")) rows.push(row);
      row = []; field = "";
    } else field += ch;
  }
  row.push(field);
  if (row.some((f) => f.trim() !== "")) rows.push(row);
  return rows.map((r) => r.map((f) => f.trim()));
}

/** "01/11/2026" | "2026-11-01" | "20261101..." -> "2026-11-01" */
export function parseDate(s: string): string {
  let m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{4})(\d{2})(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  throw new Error(`Data que não entendi: "${s}"`);
}

function cents(s: string): number {
  const v = parseBRL(s);
  if (v === null) throw new Error(`Valor que não entendi: "${s}"`);
  return v;
}

/** No OFX o ponto é sempre decimal ("1.500" = 1,50), ao contrário do que a pessoa digita. */
const ofxCents = (s: string) => (/^[-+]?\d+\.\d+$/.test(s) ? Math.round(Number(s) * 100) : cents(s));

/** Linhas sem identificador (fatura do cartão): id por data|valor|texto, repetições viram #1, #2… */
function withIds(rows: (Omit<ParsedRow, "externalId"> & { id: string })[]): ParsedRow[] {
  if (rows.every((r) => r.id)) return rows.map(({ id, ...r }) => ({ ...r, externalId: id }));
  const seen = new Map<string, number>();
  return rows.map(({ id: _id, ...r }) => {
    const base = `${r.date}|${r.amount}|${r.description}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return { ...r, externalId: `${base}#${n}`, synthetic: true };
  });
}

const findCol = (header: string[], ...names: string[]) =>
  header.findIndex((h) => names.some((n) => normalize(h).toLowerCase().startsWith(n)));

function fromCsv(text: string): ParseResult {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new Error("Esse arquivo não tem lançamentos.");
  const header = rows[0];
  const iDate = findCol(header, "data", "date");
  const iAmount = findCol(header, "valor", "amount", "value");
  const iDesc = findCol(header, "descri", "title", "titulo", "historico", "memo", "estabelecimento");
  const iId = findCol(header, "identificador", "id");
  if (iDate < 0 || iAmount < 0 || iDesc < 0) throw new Error(`Não reconheci as colunas: ${header.join(", ")}`);
  // Fatura do Nubank: colunas em inglês (date,title,amount) e a compra vem positiva.
  const isCard = header.some((h) => h.toLowerCase() === "title");
  const kind: FileKind = isCard ? "cartao" : iId >= 0 ? "conta" : "desconhecido";
  return {
    kind,
    rows: withIds(rows.slice(1).map((r) => ({
      date: parseDate(r[iDate]),
      amount: cents(r[iAmount]) * (isCard ? -1 : 1),
      description: r[iDesc],
      id: iId >= 0 ? r[iId] ?? "" : "",
    }))),
  };
}

function fromOfx(text: string): ParseResult {
  const tag = (block: string, name: string) => block.match(new RegExp(`<${name}>([^<\\r\\n]*)`, "i"))?.[1].trim() ?? "";
  const blocks = text.split(/<STMTTRN>/i).slice(1);
  if (!blocks.length) throw new Error("Esse OFX não tem lançamentos.");
  return {
    kind: /<CREDITCARDMSGSRSV1>/i.test(text) ? "cartao" : "conta",
    rows: withIds(blocks.map((b) => ({
      date: parseDate(tag(b, "DTPOSTED")),
      amount: ofxCents(tag(b, "TRNAMT")),
      description: tag(b, "MEMO") || tag(b, "NAME"),
      id: tag(b, "FITID"),
    }))),
  };
}

/** Lê o arquivo e diz se é fatura do cartão ou extrato da conta. */
export function parseStatement(fileName: string, text: string): ParseResult {
  if (/\.ofx$/i.test(fileName) || /<OFX>/i.test(text)) return fromOfx(text);
  return fromCsv(text);
}

const PREFIX = /^(compra no d[ée]bito( via nupay)?|compra no cr[ée]dito|pagamento de boleto efetuado|pagamento efetuado|transfer[êe]ncia (enviada|recebida)( pelo pix)?|pix (enviado|recebido)|d[ée]bito em conta)\s*-\s*/i;

/** "Compra no débito - VIACAO CENTRAL" -> "Viacao Central"; "Ifood *Ifood" -> "Ifood" */
export function cleanName(desc: string): string {
  let s = desc.replace(PREFIX, "").split(/\s+-\s+/)[0].trim();
  if (s.includes("*")) {
    const [a, b] = s.split("*", 2).map((x) => x.trim());
    s = a.length >= 3 ? a : b || a;
  }
  return titleCase(s.replace(/\s+/g, " ").trim()) || desc.trim();
}

/** Trecho para "lembrar": sem prefixos do banco, sem números e pontuação. */
export function suggestPattern(desc: string): string {
  return desc
    .replace(PREFIX, "")
    .split(/\s+-\s+/)[0]
    .replace(/[•*\d./-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase()
    .slice(0, 30);
}

/** Tipo provável do lançamento e, se for transferência, a outra conta. */
export function guessKind(desc: string, amount: number, acc: Account, accounts: Account[]): { kind: TxKind; peerAccountId?: string } {
  const d = normalize(desc);
  const first = (t: Account["type"]) => accounts.find((a) => a.type === t && !a.archived)?.id;
  if (acc.type === "cartao") {
    if (amount > 0 && /PAGAMENTO (RECEBIDO|DA FATURA|EFETUADO)/.test(d)) return { kind: "transferencia", peerAccountId: first("conta") };
    return { kind: "despesa" };
  }
  if (/PAGAMENTO DE FATURA/.test(d)) return { kind: "transferencia", peerAccountId: first("cartao") };
  if (/APLICACAO RDB|RESGATE RDB|DINHEIRO GUARDADO|DINHEIRO RESGATADO|CAIXINHA/.test(d)) return { kind: "transferencia" };
  if (amount > 0 && /^RENDIMENTO/.test(d)) return { kind: "rendimento" };
  return { kind: amount > 0 ? "receita" : "despesa" };
}

export interface Draft {
  tx: Tx;
  suggested: boolean; // uma regra preencheu nome/categoria
  duplicate: boolean; // já existe (mesmo id, ou lançado à mão com mesmo valor e data próxima)
  matchId?: string; // o lançamento manual que parece ser este
  movedFrom?: string; // já importado antes com outra data (o banco mudou o dia da compra)
  beforeStart?: boolean; // já está dentro do valor do começo da conta: entra só como histórico, não mexe no saldo
  confirmsForecast?: boolean; // é uma parcela que estava prevista
}

export interface ImportContext { accounts: Account[]; rules: Rule[]; now: number }

export const importId = (accountId: string, externalId: string) => `imp_${accountId}_${hash(externalId)}`;

/** Monta a lista de revisão: ids estáveis, repetidos marcados, parcelas futuras projetadas. */
export function toDrafts(rows: ParsedRow[], acc: Account, existing: Tx[], ctx: ImportContext): { drafts: Draft[]; projections: Tx[]; staleSeeds: Tx[] } {
  const byId = new Map(existing.map((t) => [t.id, t]));
  const cd = acc.closingDay ?? 7, dd = acc.dueDay ?? 14;

  // fatura "do arquivo": a mais comum entre as compras que não são parcela
  let fileInvoice: string | null = null;
  if (acc.type === "cartao") {
    const count = new Map<string, number>();
    for (const r of rows) if (!parseInstallment(r.description)) {
      const m = invoiceOf(r.date, cd, dd).month;
      count.set(m, (count.get(m) ?? 0) + 1);
    }
    fileInvoice = [...count].sort((a, b) => b[1] - a[1] || b[0].localeCompare(a[0]))[0]?.[0] ?? null;
  }

  // lançamentos feitos à mão nesta conta que podem ser a mesma coisa
  const ownPrefix = `imp_${acc.id}_`;
  const candidates = existing.filter((t) => t.accountId === acc.id && t.status === "ok" && !t.id.startsWith(ownPrefix) && !t.id.startsWith("inst_"));
  const used = new Set<string>();
  // Sem identificador do banco (fatura do cartão), o id leva a data. Se o banco muda o dia da compra entre
  // a fatura parcial e a final, o id muda. Então: o que já foi importado da mesma fatura e que este arquivo
  // não reconhece pelo id pode ser a mesma compra com outra data.
  const fileIds = new Set(rows.map((r) => importId(acc.id, r.externalId)));
  const ownStray = acc.type === "cartao"
    ? existing.filter((t) => t.accountId === acc.id && t.status === "ok" && t.id.startsWith(ownPrefix) && !fileIds.has(t.id))
    : [];

  // Parcelas: qual delas é a linha do arquivo? Pode haver duas compras iguais (mesma loja, valor e nº de parcelas).
  const monthOfInvoice = (t: Tx) => itemInvoiceMonth(t, cd, dd);
  /** Mesma parcela: mesma fatura, ou data vizinha (alguns arquivos repetem em toda parcela a data da compra). */
  const sameParcel = (c: Tx, tx: Tx) => monthOfInvoice(c) === monthOfInvoice(tx) || Math.abs(daysBetween(c.date, tx.date)) <= 3
    || Math.abs(daysBetween(addMonths(c.date, 1 - c.installment!.n), tx.date)) <= 3;
  const startOf = (t: Tx) => shiftMonth(monthOfInvoice(t), 1 - t.installment!.n); // fatura da 1ª parcela
  const parcels = existing.filter((t) => t.accountId === acc.id && t.installment);
  const groups = new Map<string, Tx[]>();
  const join = (t: Tx) => groups.set(t.installment!.group, [...(groups.get(t.installment!.group) ?? []), t]);
  parcels.forEach(join);
  const usedParcels = new Set<string>(); // ids já dados a uma linha deste arquivo

  /** Parcela lançada à mão ou avisada pelo celular: mesmo número, mesmo valor (fora os centavos da divisão). */
  function ownParcel(tx: Tx): Tx | null {
    const { n, total } = tx.installment!;
    let best: Tx | null = null;
    const score = (c: Tx) => Math.abs(c.amount - tx.amount) * 100 + Math.abs(daysBetween(c.date, tx.date));
    for (const c of parcels) {
      if (c.id.startsWith("inst_") || used.has(c.id) || c.installment!.n !== n || c.installment!.total !== total) continue;
      if (Math.sign(c.amount) !== Math.sign(tx.amount) || Math.abs(c.amount - tx.amount) > total || !sameParcel(c, tx)) continue;
      if (!best || score(c) < score(best)) best = c;
    }
    return best;
  }

  const drafts: Draft[] = rows.map((r): Draft => {
    const d = draftOf(r);
    return inStartingValue(acc, d.tx) ? { ...d, beforeStart: true } : d;
  });
  function draftOf(r: ParsedRow): Draft {
    const inst = parseInstallment(r.description);
    const { kind, peerAccountId } = guessKind(r.description, r.amount, acc, ctx.accounts);
    const rule = kind === "transferencia" ? null : matchRule(ctx.rules, r.description, r.amount);
    const id = importId(acc.id, r.externalId);
    const tx: Tx = {
      id, date: r.date, amount: r.amount, accountId: acc.id, kind,
      categoryId: rule?.categoryId ?? null, description: r.description,
      name: rule?.name || cleanName(inst?.base ?? r.description),
      status: "ok", source: "importacao", createdAt: ctx.now,
      ...(inst ? { installment: { group: "", n: inst.n, total: inst.total } } : {}), // a compra é escolhida logo abaixo
      ...(kind === "transferencia" ? { transferId: id, ...(peerAccountId ? { peerAccountId } : {}) } : {}),
    };
    if (inst && fileInvoice && invoiceOf(r.date, cd, dd).month < fileInvoice) tx.invoiceMonth = fileInvoice;

    /** A linha é esta parcela, que já existe: troca a prevista pela de verdade, ou marca como repetida. */
    const settle = (prev: Tx): Draft => {
      if (prev.status !== "previsto") return { tx, suggested: !!rule, duplicate: true };
      // nome e categoria: os da última parcela confirmada (é nela que você corrige), senão os da prevista
      const from = parcels.filter((t) => t.installment!.group === prev.installment?.group && t.status === "ok").sort((a, b) => b.date.localeCompare(a.date))[0] ?? prev;
      tx.categoryId ??= from.categoryId;
      if (!rule) tx.name = from.name;
      if (prev.note) tx.note = prev.note;
      return { tx, suggested: !!rule || !!tx.categoryId, duplicate: false, confirmsForecast: true };
    };

    let fresh: (() => void) | null = null; // compra parcelada que ainda não existe: ganha identidade própria
    if (inst) {
      const options = Array.from({ length: 30 }, (_, i) => {
        const group = installmentGroup(inst.base, inst.total, r.amount, i + 1);
        const id = installmentId(group, inst.n);
        return { group, id, prev: byId.get(id) };
      }).filter((o) => !usedParcels.has(o.id));
      const take = (o: { group: string; id: string }) => {
        tx.id = o.id;
        tx.installment = { ...tx.installment!, group: o.group };
        usedParcels.add(o.id);
      };
      const hit = options.find((o) => o.prev && sameParcel(o.prev, tx));
      if (hit) { take(hit); return settle(hit.prev!); }
      const own = ownParcel(tx);
      if (own) {
        used.add(own.id);
        if (own.status !== "previsto") { take(options.find((o) => !o.prev) ?? options[0]); return { tx, suggested: !!rule, duplicate: true, matchId: own.id }; }
        take({ id: own.id, group: own.installment!.group });
        return settle(own);
      }
      const waiting = options.find((o) => o.prev?.status === "previsto"); // o banco mudou o mês, mas é a parcela esperada
      if (waiting) { take(waiting); return settle(waiting.prev!); }
      fresh = () => {
        // a mesma compra tem a 1ª parcela na mesma fatura; se não bate, é outra compra igual
        take(options.find((o) => !o.prev && (groups.get(o.group) ?? []).every((t) => startOf(t) === startOf(tx))) ?? options[options.length - 1]);
        join(tx);
      };
    } else {
      const prev = byId.get(id);
      if (prev) return settle(prev);
    }

    // Lançado à mão: até 3 dias de diferença. Lançado no começo (fatura em aberto quando o app começou):
    // todos têm a data do começo, então vale qualquer compra de até 40 dias antes.
    // No cartão, o anotado no começo só vale para compras da mesma fatura (uma fatura antiga tem os mesmos busões de R$ 6,25).
    const rowInvoice = acc.type === "cartao" ? itemInvoiceMonth(tx, cd, dd) : null;
    const fits = (c: Tx) => {
      const gap = daysBetween(r.date, c.date); // positivo = o lançamento é depois da linha do arquivo
      if (c.source !== "inicial") return Math.abs(gap) <= 3;
      if (rowInvoice && itemInvoiceMonth(c, cd, dd) !== rowInvoice) return false;
      return gap >= -3 && gap <= 40;
    };
    let best: Tx | null = null;
    for (const c of candidates) {
      if (used.has(c.id) || c.amount !== r.amount || !fits(c)) continue;
      if (inst && c.installment && (c.installment.n !== inst.n || c.installment.total !== inst.total)) continue;
      if (!best || Math.abs(daysBetween(c.date, r.date)) < Math.abs(daysBetween(best.date, r.date))) best = c;
    }
    fresh?.();
    if (best) {
      used.add(best.id);
      return { tx, suggested: !!rule, duplicate: true, matchId: best.id };
    }
    if (r.synthetic && rowInvoice) {
      const closer = (c: Tx, b: Tx) => (c.description === r.description) !== (b.description === r.description)
        ? c.description === r.description
        : Math.abs(daysBetween(c.date, r.date)) < Math.abs(daysBetween(b.date, r.date));
      let moved: Tx | null = null;
      for (const c of ownStray) {
        if (used.has(c.id) || c.amount !== r.amount || Math.abs(daysBetween(r.date, c.date)) > 3) continue;
        if (itemInvoiceMonth(c, cd, dd) !== rowInvoice) continue;
        if (!moved || closer(c, moved)) moved = c;
      }
      if (moved) {
        used.add(moved.id);
        return { tx, suggested: !!rule, duplicate: true, movedFrom: moved.date };
      }
    }
    return { tx, suggested: !!rule, duplicate: false };
  }

  const spot = (t: Tx) => (t.installment ? [`${t.installment.group}|${t.installment.n}`] : []); // a lançada à mão tem outro id
  const taken = new Set([...existing, ...drafts.map((d) => d.tx)].flatMap((t) => [t.id, ...spot(t)]));
  const projections: Tx[] = [];
  for (const d of drafts) {
    const i = d.tx.installment;
    if (!i || d.duplicate || i.n >= i.total) continue;
    for (const p of projectInstallments(d.tx, i.total, i.n + 1)) {
      if (taken.has(p.id) || spot(p).some((k) => taken.has(k))) continue;
      taken.add(p.id);
      projections.push(p);
    }
  }

  // Fatura em aberto quando o app começou: os gastos anotados à mão que o arquivo da mesma fatura não confirmou
  // eram aproximações (valor digitado diferente, por exemplo). O arquivo é a fatura de verdade, então saem.
  const staleSeeds = acc.type === "cartao" && fileInvoice
    ? existing.filter((t) => t.accountId === acc.id && t.source === "inicial" && t.status === "ok" && !used.has(t.id) && itemInvoiceMonth(t, cd, dd) === fileInvoice)
    : [];
  return { drafts, projections, staleSeeds };
}

/** O que gravar: os itens escolhidos, a outra ponta das transferências e as parcelas futuras com a categoria escolhida. */
export function finalizeImport(chosen: Tx[], projections: Tx[]): Tx[] {
  const out: Tx[] = [];
  const byGroup = new Map<string, Tx>();
  for (const t of chosen) {
    out.push(t);
    if (t.installment) byGroup.set(t.installment.group, t);
    if (t.kind === "transferencia" && t.peerAccountId) {
      out.push({
        ...t, id: `${t.id}_par`, accountId: t.peerAccountId, peerAccountId: t.accountId, amount: -t.amount,
        transferId: t.transferId ?? t.id, invoiceMonth: undefined, installment: undefined,
      });
    }
  }
  for (const p of projections) {
    const src = p.installment && byGroup.get(p.installment.group);
    if (!src) continue; // a parcela de origem não foi importada
    out.push({ ...p, categoryId: src.categoryId, name: src.name });
  }
  return out.map((t) => JSON.parse(JSON.stringify(t))); // tira os undefined (o Firestore não aceita)
}
