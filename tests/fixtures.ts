// Dados de mentira para os testes (o repositório é público: nada dos valores reais aqui).
import type { Account, Bill, Tx } from "../src/domain/types.ts";
import { CATEGORIES } from "../src/data/seed.ts";
export { CATEGORIES };

const START = "2026-12-14";
const acc = (id: string, a: Partial<Account> & Pick<Account, "name" | "type" | "initial">): Account =>
  ({ id, icon: "Bank", color: "azul", initialDate: START, order: 0, ...a });

export const ACCOUNTS: Account[] = [
  acc("conta", { name: "Conta", type: "conta", initial: 5000 }),
  acc("cartao", { name: "Cartão", type: "cartao", initial: 0, initialDate: "2026-12-08", closingDay: 7, dueDay: 14 }),
  acc("cx_a", { name: "Caixinha A", type: "caixinha", initial: 100000, cdiPct: 110 }),
  acc("cx_b", { name: "Caixinha B", type: "caixinha", initial: 20000, cdiPct: 100 }),
  acc("btc", { name: "Bitcoin", type: "cripto", initial: 50000, qty: null }),
];

export const BILLS: Bill[] = [
  { id: "bill_streaming", name: "Streaming", amount: 1990, dueDay: 15, accountId: "cartao", categoryId: "seed_cat_assinaturas", autoDebit: false, active: true, icon: "MusicNotes" },
  { id: "bill_assinatura", name: "Assinatura", amount: 9900, dueDay: 18, accountId: "conta", categoryId: "seed_cat_assinaturas", autoDebit: true, active: true, icon: "Sparkle" },
  { id: "bill_luz", name: "Luz", amount: null, dueDay: 28, accountId: "conta", categoryId: "seed_cat_energia", autoDebit: false, active: true, icon: "Lightning" },
];

export const CARD_ITEMS: Tx[] = [["Almoço", 3200, "alimentacao"], ["Ônibus", 600, "transporte"], ["Show", 8000, "lazer"]].map(
  ([name, cents, c], i) => ({
    id: `fx_card_${i}`, date: START, amount: -(cents as number), accountId: "cartao", kind: "despesa", categoryId: `seed_cat_${c}`,
    description: name as string, name: name as string, status: "ok", source: "manual", createdAt: 0,
  }),
);
