import { addMonths, shiftMonth } from "./dates.ts";
import { hash, normalize } from "./text.ts";
import type { Tx } from "./types.ts";

const RX = /^(.*?)\s*-?\s*parcela\s+(\d{1,2})\s*\/\s*(\d{1,2})\s*$/i;

/** "Amazon - Parcela 2/10" -> { base: "Amazon", n: 2, total: 10 } */
export function parseInstallment(desc: string): { base: string; n: number; total: number } | null {
  const m = desc.trim().match(RX);
  if (!m) return null;
  const n = Number(m[2]);
  const total = Number(m[3]);
  if (total < 2 || n < 1 || n > total || !m[1].trim()) return null;
  return { base: m[1].trim(), n, total };
}

/**
 * Identidade da compra parcelada: mesma loja, mesmo nº de parcelas, mesmo valor da parcela.
 * Duas compras iguais são numeradas (`which` = 2, 3...); a primeira fica com a identidade de sempre.
 */
export const installmentGroup = (base: string, total: number, amount: number, which = 1) =>
  hash(`${normalize(base)}|${total}|${Math.abs(amount)}${which > 1 ? `|#${which}` : ""}`);

export const installmentId = (group: string, n: number) => `inst_${group}_${n}`;

/**
 * Cria as parcelas `fromN..total` como "previsto", um mês depois da outra a partir da parcela `first`.
 * Ids estáveis: quando a fatura de verdade chegar, a parcela importada substitui a prevista.
 */
export function projectInstallments(first: Tx, total: number, fromN: number): Tx[] {
  const inst = first.installment!;
  const base = parseInstallment(first.description)?.base ?? first.name;
  const out: Tx[] = [];
  for (let k = fromN; k <= total; k++) {
    out.push({
      ...first,
      id: installmentId(inst.group, k),
      date: addMonths(first.date, k - inst.n),
      description: `${base} - Parcela ${k}/${total}`,
      status: "previsto",
      source: first.source,
      installment: { group: inst.group, n: k, total },
      ...(first.invoiceMonth ? { invoiceMonth: shiftMonth(first.invoiceMonth, k - inst.n) } : {}),
    });
  }
  return out;
}
