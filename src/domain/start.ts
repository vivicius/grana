// O que já está dentro do valor que você informou no começo de cada conta (e por isso não soma de novo).
import { isPreAppItem, isPreAppPayment } from "./card.ts";
import type { Account, Tx } from "./types.ts";

/**
 * Cartão: compras e pagamentos de faturas de antes do começo.
 * Demais contas: o valor do começo é o saldo do fim daquele dia (como no extrato do banco), então as linhas
 * importadas daquele dia já estão dentro dele. O que você lança à mão no próprio dia conta: é coisa nova.
 */
export function inStartingValue(acc: Account, t: Pick<Tx, "date" | "source" | "kind" | "amount" | "invoiceMonth">): boolean {
  if (acc.type === "cartao") return isPreAppPayment(t as Tx, acc) || isPreAppItem(t as Tx, acc);
  return t.date < acc.initialDate || (t.date === acc.initialDate && t.source === "importacao");
}
