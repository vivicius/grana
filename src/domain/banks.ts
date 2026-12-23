// Bancos e corretoras: de quem é a conta e de qual aplicativo veio a notificação do celular.
import { normalize } from "./text.ts";
import type { Account } from "./types.ts";

export interface Bank {
  id: string;
  name: string;
  color: string; // cor do bloco no app
  apps: string[]; // pacotes do Android (conferidos na Play Store em 12/2026)
  match: RegExp; // como o nome aparece no aplicativo ou no texto (já sem acento, maiúsculo)
  kind: "banco" | "corretora";
}

const b = (id: string, name: string, color: string, apps: string[], match: RegExp, kind: Bank["kind"] = "banco"): Bank => ({ id, name, color, apps, match, kind });

export const BANKS: Bank[] = [
  b("nubank", "Nubank", "roxo", ["com.nu.production"], /NUBANK|NU BANK|COM\.NU\./),
  b("bradesco", "Bradesco", "salmao", ["com.bradesco", "br.com.bradesco.cartoes"], /BRADESCO(?!.*NEXT)/),
  b("itau", "Itaú", "laranja", ["com.itau"], /\bITAU\b|COM\.ITAU/),
  b("bb", "Banco do Brasil", "amarelo", ["br.com.bb.android"], /BANCO DO BRASIL|^BB\b|COM\.BB\./),
  b("caixa", "Caixa", "azul", ["br.com.gabba.Caixa", "br.gov.caixa.tem"], /\bCAIXA( TEM)?$|^CAIXA\b|GABBA\.CAIXA|GOV\.CAIXA/),
  b("santander", "Santander", "salmao", ["com.santander.app"], /SANTANDER/),
  b("inter", "Inter", "laranja", ["br.com.intermedium"], /\bINTER\b|BANCO INTER|INTERMEDIUM/),
  b("c6", "C6 Bank", "cinza", ["com.c6bank.app"], /\bC6\b|C6BANK/),
  b("picpay", "PicPay", "menta", ["com.picpay"], /PICPAY/),
  b("mercadopago", "Mercado Pago", "azul", ["com.mercadopago.wallet"], /MERCADO ?PAGO/),
  b("pagbank", "PagBank", "menta", ["br.com.uol.ps.myaccount"], /PAGBANK|PAGSEGURO|UOL\.PS/),
  b("sicredi", "Sicredi", "verde", ["br.com.sicredimobi.smart"], /SICREDI/),
  b("sicoob", "Sicoob", "menta", ["br.com.sicoobnet"], /SICOOB/),
  b("next", "next", "verde", ["br.com.bradesco.next"], /^NEXT\b|BRADESCO\.NEXT/),
  b("neon", "Neon", "azul", ["br.com.neon"], /\bNEON\b/),
  b("btg", "BTG Pactual", "azul", ["com.btg.pactual.banking"], /\bBTG\b/),
  b("xp", "XP", "amarelo", ["br.com.xp.carteira"], /^XP\b|XP INVEST|COM\.XP\./, "corretora"),
  b("rico", "Rico", "laranja", ["br.com.rico.mobile"], /^RICO\b|COM\.RICO/, "corretora"),
  b("binance", "Binance", "amarelo", ["com.binance.dev"], /BINANCE/, "corretora"),
  b("mercadobitcoin", "Mercado Bitcoin", "laranja", ["br.com.mercadobitcoin.android"], /MERCADO ?BITCOIN/, "corretora"),
  b("coinbase", "Coinbase", "azul", ["com.coinbase.android"], /COINBASE/, "corretora"),
  b("bitso", "Bitso", "verde", ["com.bitso.wallet"], /BITSO/, "corretora"),
];

const byId = new Map(BANKS.map((x) => [x.id, x]));

/** O banco pelo nome (ou pacote) do aplicativo, ou pelo que a pessoa digitou. null = não conheço. */
export function bankOf(text: string | null | undefined): Bank | null {
  if (!text?.trim()) return null;
  const direct = byId.get(text.trim().toLowerCase());
  if (direct) return direct;
  const pkg = BANKS.find((x) => x.apps.includes(text.trim()));
  if (pkg) return pkg;
  const n = normalize(text);
  return BANKS.find((x) => normalize(x.name) === n) ?? BANKS.find((x) => x.match.test(n)) ?? null;
}

/** O que guardar na conta: o id de um banco conhecido, ou o nome como foi digitado (ex.: "Carteira Ledger"). */
export const bankKey = (text: string): string | undefined => bankOf(text)?.id ?? (text.trim() || undefined);
export const bankName = (key: string | null | undefined): string => (key ? byId.get(key)?.name ?? key : "");
export const bankColor = (key: string | null | undefined): string => (key ? byId.get(key)?.color ?? "areia" : "cinza");

/** "Conta" no Bradesco -> "Conta (Bradesco)"; se o nome já diz o banco, fica só o nome. */
export function accountLabel(a: Pick<Account, "name" | "bank">): string {
  const n = bankName(a.bank);
  return !n || normalize(a.name).includes(normalize(n)) ? a.name : `${a.name} (${n})`;
}

export interface BankGroup { key: string; name: string; color: string; accounts: Account[]; money: number; invested: number; debt: number }

const INVESTED = ["caixinha", "tesouro", "acao", "fundo", "cripto"];

/** Quanto tem em cada banco: na conta, guardado/investido e devendo no cartão. Maior primeiro; sem banco por último. */
export function byBank(accounts: Account[], value: (id: string) => number): BankGroup[] {
  const m = new Map<string, BankGroup>();
  for (const a of accounts) {
    if (a.archived) continue;
    const key = a.bank ?? "";
    let g = m.get(key);
    if (!g) m.set(key, g = { key, name: bankName(key) || "Sem banco", color: bankColor(key), accounts: [], money: 0, invested: 0, debt: 0 });
    g.accounts.push(a);
    const v = value(a.id);
    if (a.type === "cartao") g.debt += Math.max(0, -v);
    else if (INVESTED.includes(a.type)) g.invested += v;
    else g.money += v;
  }
  return [...m.values()].sort((x, y) => (x.key ? 0 : 1) - (y.key ? 0 : 1) || (y.money + y.invested) - (x.money + x.invested));
}

/**
 * A conta (ou o cartão) deste banco para um aviso do celular.
 * Com bancos cadastrados, só vale a conta daquele banco: na dúvida devolve null e a pessoa escolhe.
 * Quem não separa por banco (uma conta só) continua como sempre: a primeira.
 */
export function accountForBank(accounts: Account[], type: "conta" | "cartao", bank: string | null): Account | null {
  const list = accounts.filter((a) => a.type === type && !a.archived);
  if (!list.length) return null;
  const anyBank = accounts.some((a) => a.bank && ["conta", "cartao"].includes(a.type));
  if (!bank) return anyBank && list.length > 1 ? null : list[0];
  const mine = list.filter((a) => a.bank === bank);
  if (mine.length) return mine[0];
  // sem o banco marcado: só dá para ter certeza se nenhuma conta diz de que banco é
  if (anyBank) return null;
  const named = list.filter((a) => normalize(a.name).includes(normalize(bankName(bank))));
  if (named.length) return named[0];
  return bank === "nubank" ? list[0] : null; // quem nunca separou por banco começou no Nubank
}
