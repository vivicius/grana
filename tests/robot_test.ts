import { assertEquals } from "jsr:@std/assert@1";
import { decodeFields, encodeFields } from "../robot/codec.ts";
import { type Data, markNotified, pickNotes, planDaily, planMarketNotes } from "../robot/plan.ts";
import { ACCOUNTS, BILLS, CARD_ITEMS, CATEGORIES } from "./fixtures.ts";
import type { Market, Tx } from "../src/domain/types.ts";

const market: Market = { updatedAt: 0, cdi: { date: "2026-12-12", dailyPct: 0.055131, annualPct: 14.9 } };
const base = (over: Partial<Data> = {}): Data => ({
  accounts: ACCOUNTS, txs: CARD_ITEMS, bills: BILLS, billInstances: [], categories: CATEGORIES, settings: null, market, ...over,
});
const txWrites = (w: ReturnType<typeof planDaily>["writes"]) => w.filter((x) => x.col === "txs").map((x) => x.data as unknown as Tx);

Deno.test("codec: ida e volta mantém tipos e some com undefined", () => {
  const o = { a: 1, b: 1.5, c: "x", d: null, e: [1, "y"], f: { g: true }, h: undefined };
  const back = decodeFields(encodeFields(o));
  assertEquals(back, { a: 1, b: 1.5, c: "x", d: null, e: [1, "y"], f: { g: true } });
  assertEquals(encodeFields({ n: 3 }).n, { integerValue: "3" });
});

Deno.test("rendimento: um lançamento por dia útil desde o valor inicial, e rodar de novo não duplica", () => {
  const r = planDaily(base(), "2026-12-16", 1);
  const cx = txWrites(r.writes).filter((t) => t.accountId === "cx_a");
  assertEquals(cx.map((t) => [t.id, t.amount]), [["yield_cx_a_2026-12-15", 61], ["yield_cx_a_2026-12-16", 61]]);
  const again = planDaily(base({ txs: [...CARD_ITEMS, ...txWrites(r.writes)] }), "2026-12-16", 2);
  assertEquals(txWrites(again.writes).filter((t) => t.id.startsWith("yield_")), []);
});

Deno.test("rendimento: fim de semana não rende", () => {
  const first = planDaily(base(), "2026-12-18", 1);
  const sat = planDaily(base({ txs: [...CARD_ITEMS, ...txWrites(first.writes)] }), "2026-12-19", 2);
  assertEquals(txWrites(sat.writes).filter((t) => t.id.startsWith("yield_")), []);
});

Deno.test("débito automático sem saldo: marca a falha e avisa uma vez", () => {
  const r = planDaily(base({ market: null }), "2026-12-18", 1);
  const inst = r.writes.find((w) => w.col === "billInstances");
  assertEquals(inst?.data.id, "bill_assinatura_2026-12");
  assertEquals(inst?.data.autoDebitFailed, true);
  assertEquals(r.notes.map((n) => n.key).includes("autofail_bill_assinatura_2026-12"), true);
  const again = planDaily(base({ market: null, billInstances: [inst!.data as never] }), "2026-12-18", 2);
  assertEquals(again.writes.filter((w) => w.col === "billInstances"), []);
});

Deno.test("débito automático: se a cobrança já veio pela notificação, só liga ela à conta (não cobra de novo)", () => {
  const ntf: Tx = { id: "ntf_9", date: "2026-12-18", amount: -9900, accountId: "conta", kind: "despesa", categoryId: null, description: "x", name: "x", status: "ok", source: "notificacao", createdAt: 0 };
  const r = planDaily(base({ market: null, txs: [...CARD_ITEMS, ntf] }), "2026-12-18", 1);
  assertEquals(txWrites(r.writes).some((t) => t.id === "bill_bill_assinatura_2026-12"), false);
  assertEquals(txWrites(r.writes).find((t) => t.id === "ntf_9")?.billInstanceId, "bill_assinatura_2026-12");
  const inst = r.writes.find((w) => w.col === "billInstances")!.data;
  assertEquals([inst.paid, inst.txId, inst.autoDebitFailed], [true, "ntf_9", false]);
});

Deno.test("débito automático com saldo: lança o pagamento com id fixo", () => {
  const pix: Tx = { id: "pix1", date: "2026-12-17", amount: 20000, accountId: "conta", kind: "receita", categoryId: null, description: "Pix", name: "Pix", status: "ok", source: "manual", createdAt: 0 };
  const r = planDaily(base({ market: null, txs: [...CARD_ITEMS, pix] }), "2026-12-18", 1);
  const pay = txWrites(r.writes).find((t) => t.id === "bill_bill_assinatura_2026-12");
  assertEquals(pay?.amount, -9900);
  assertEquals(r.writes.find((w) => w.col === "billInstances")?.data.paid, true);
});

Deno.test("lembretes: conta da conta corrente vence amanhã; assinatura no cartão não; valor variável 3 dias antes", () => {
  const r = planDaily(base({ market: null }), "2026-12-14", 1);
  assertEquals(r.notes.some((n) => n.key.startsWith("amanha_bill_streaming")), false);
  const luz = planDaily(base({ market: null }), "2026-12-25", 1);
  assertEquals(luz.notes.map((n) => n.key).includes("valor_bill_luz_2026-12"), true);
  const pix: Tx = { id: "pix1", date: "2026-12-16", amount: 50000, accountId: "conta", kind: "receita", categoryId: null, description: "", name: "", status: "ok", source: "manual", createdAt: 0 };
  const low = planDaily(base({ market: null }), "2026-12-17", 1);
  assertEquals(low.notes.map((n) => n.key).includes("saldo_bill_assinatura_2026-12"), true);
  const ok = planDaily(base({ market: null, txs: [...CARD_ITEMS, pix] }), "2026-12-17", 1);
  assertEquals(ok.notes.some((n) => n.key.startsWith("saldo_")), false);
});

Deno.test("limite: 85% gasto avisa o de 80%", () => {
  const cats = CATEGORIES.map((c) => (c.id === "seed_cat_mercado" ? { ...c, limit: 10000 } : c));
  const t: Tx = { id: "m1", date: "2026-12-14", amount: -8500, accountId: "conta", kind: "despesa", categoryId: "seed_cat_mercado", description: "", name: "Mercado", status: "ok", source: "manual", createdAt: 0 };
  const r = planDaily(base({ market: null, categories: cats, txs: [...CARD_ITEMS, t] }), "2026-12-14", 1);
  assertEquals(r.notes.filter((n) => n.kind === "limits").map((n) => n.key), ["lim_seed_cat_mercado_2026-12_80"]);
});

Deno.test("notificações: respeita o que ele ligou e não repete", () => {
  const notes = [
    ...planMarketNotes({ updatedAt: 0, btc: { usd: 45000, brl: 250000, ch24: -9.2 } }, "2026-12-14"),
    { key: "amanha_x", kind: "bills" as const, title: "", body: "", url: "", tag: "" },
  ];
  assertEquals(pickNotes(notes, null).map((n) => n.key), ["btc_2026-12-14", "amanha_x"]);
  assertEquals(pickNotes(notes, { theme: "auto", notify: { bills: true, limits: true, btcMovePct: 10 } }).map((n) => n.key), ["amanha_x"]);
  assertEquals(pickNotes(notes, { theme: "auto", notified: { amanha_x: 1 } }).map((n) => n.key), ["btc_2026-12-14"]);
  const now = 100 * 86400000;
  assertEquals(markNotified({ velho: 1, novo: now - 1000 }, ["x"], now), { novo: now - 1000, x: now });
});

// A rodada das 23:40 às vezes só começa depois da meia-noite.
const fimDoMes = { ...BILLS[1], id: "bill_dia31", name: "Internet", dueDay: 31 };
const entrada: Tx = { id: "pix9", date: "2026-12-20", amount: 50000, accountId: "conta", kind: "receita", categoryId: null, description: "Pix", name: "Pix", status: "ok", source: "manual", createdAt: 0 };
const virada = (today: string, over: Partial<Data> = {}) => planDaily(base({ market: null, bills: [fimDoMes], txs: [entrada], ...over }), today, 1);
const debitos = (r: ReturnType<typeof planDaily>) => txWrites(r.writes).map((t) => [t.id, t.date, t.amount]);

Deno.test("virada do mês: o débito do dia 31 é lançado mesmo se o robô rodar em janeiro, com a data do vencimento", () => {
  for (const day of ["2027-01-01", "2027-01-02"]) assertEquals(debitos(virada(day)), [["bill_bill_dia31_2026-12", "2026-12-31", -9900]], day);
  assertEquals(debitos(virada("2026-12-31")), [["bill_bill_dia31_2026-12", "2026-12-31", -9900]]);
  // rodou no dia 31 e de novo depois da virada: não paga duas vezes
  const first = virada("2026-12-31");
  const paid = first.writes.find((w) => w.col === "billInstances")!.data as never;
  assertEquals(virada("2027-01-01", { billInstances: [paid], txs: [entrada, ...txWrites(first.writes)] }).writes, []);
  // a cobrança que o banco já avisou é só ligada
  const ntf: Tx = { ...entrada, id: "ntf_31", date: "2026-12-31", amount: -9900, kind: "despesa", source: "notificacao" };
  assertEquals(debitos(virada("2027-01-01", { txs: [entrada, ntf] })), [["ntf_31", "2026-12-31", -9900]]);
});

Deno.test("virada do mês: não ressuscita conta antiga do mês passado nem de antes de o app começar", () => {
  assertEquals(virada("2027-01-01", { bills: [{ ...fimDoMes, dueDay: 20 }] }).writes, []);
  const novo = ACCOUNTS.map((a) => ({ ...a, initialDate: "2027-01-01" }));
  assertEquals(virada("2027-01-01", { accounts: novo }).writes, []);
});

Deno.test("virada do mês: sem saldo, avisa uma vez dizendo o dia em que venceu", () => {
  const r = virada("2027-01-01", { txs: [] });
  assertEquals(r.notes.map((n) => [n.key, n.body.startsWith("Venceu dia 31/12")]), [["autofail_bill_dia31_2026-12", true]]);
});

Deno.test("lembrete: rodada que pulou um dia avisa no dia do vencimento, e nunca duas vezes", () => {
  const agua = { ...BILLS[1], id: "agua", name: "Água", autoDebit: false, dueDay: 15 };
  const on = (day: string) => virada(day, { bills: [agua] }).notes;
  assertEquals(on("2027-01-13"), []);
  assertEquals(on("2027-01-14").map((n) => [n.key, n.title]), [["amanha_agua_2027-01", "Água vence amanhã"]]);
  assertEquals(on("2027-01-15").map((n) => [n.key, n.title]), [["amanha_agua_2027-01", "Água vence hoje"]]);
  assertEquals(pickNotes(on("2027-01-15"), { theme: "auto", notified: { "amanha_agua_2027-01": 1 } }), []);
  const luz = (day: string) => virada(day, { bills: [{ ...agua, amount: null }] }).notes.map((n) => n.key);
  assertEquals([luz("2027-01-11"), luz("2027-01-12"), luz("2027-01-13")], [[], ["valor_agua_2027-01"], ["valor_agua_2027-01"]]);
});
