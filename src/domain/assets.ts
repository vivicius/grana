// O que dá para comprar: criptos, ações, FIIs, ETFs e BDRs da bolsa, e fundos (pelo CNPJ).
// Preços: criptos na Binance (ao vivo) e no CoinGecko (robô); bolsa no Yahoo/brapi (robô); fundos na CVM (robô).
import { normalize } from "./text.ts";
import type { Account, AccountType, Market } from "./types.ts";

export type AssetType = Extract<AccountType, "cripto" | "acao" | "fundo">;
export const ASSET_TYPES: AccountType[] = ["cripto", "acao", "fundo"];
export const isAsset = (a: Pick<Account, "type">) => ASSET_TYPES.includes(a.type);

export const COINS: [string, string][] = [
  ["BTC", "Bitcoin"], ["ETH", "Ethereum"], ["SOL", "Solana"], ["BNB", "BNB"], ["XRP", "XRP"], ["ADA", "Cardano"], ["DOGE", "Dogecoin"],
  ["USDT", "Tether (dólar)"], ["USDC", "USD Coin (dólar)"], ["TRX", "Tron"], ["AVAX", "Avalanche"], ["LINK", "Chainlink"], ["DOT", "Polkadot"],
  ["POL", "Polygon"], ["LTC", "Litecoin"], ["BCH", "Bitcoin Cash"], ["SHIB", "Shiba Inu"], ["UNI", "Uniswap"], ["XLM", "Stellar"], ["ATOM", "Cosmos"],
  ["NEAR", "Near"], ["APT", "Aptos"], ["SUI", "Sui"], ["TON", "Toncoin"], ["HBAR", "Hedera"], ["ICP", "Internet Computer"], ["ETC", "Ethereum Classic"],
  ["FIL", "Filecoin"], ["ARB", "Arbitrum"], ["OP", "Optimism"], ["AAVE", "Aave"], ["ALGO", "Algorand"], ["VET", "VeChain"], ["PEPE", "Pepe"],
  ["INJ", "Injective"], ["RENDER", "Render"], ["FET", "Fetch.ai"], ["SAND", "The Sandbox"], ["MANA", "Decentraland"], ["AXS", "Axie Infinity"], ["CHZ", "Chiliz"],
];

export const STOCKS: [string, string][] = [
  ["PETR4", "Petrobras PN"], ["PETR3", "Petrobras ON"], ["VALE3", "Vale"], ["ITUB4", "Itaú Unibanco"], ["ITSA4", "Itaúsa"], ["BBDC4", "Bradesco PN"], ["BBDC3", "Bradesco ON"],
  ["BBAS3", "Banco do Brasil"], ["SANB11", "Santander"], ["B3SA3", "B3"], ["ABEV3", "Ambev"], ["WEGE3", "WEG"], ["MGLU3", "Magazine Luiza"], ["TAEE11", "Taesa"],
  ["BBSE3", "BB Seguridade"], ["CMIG4", "Cemig"], ["CPLE6", "Copel"], ["EGIE3", "Engie"], ["SAPR11", "Sanepar"], ["KLBN11", "Klabin"], ["SUZB3", "Suzano"],
  ["GGBR4", "Gerdau"], ["CSNA3", "CSN"], ["PRIO3", "Prio"], ["RENT3", "Localiza"], ["RADL3", "Raia Drogasil"], ["LREN3", "Renner"], ["VIVT3", "Vivo"], ["TIMS3", "TIM"],
  ["BPAC11", "BTG Pactual"], ["PSSA3", "Porto Seguro"], ["SBSP3", "Sabesp"], ["ELET3", "Eletrobras"], ["JBSS32", "JBS"], ["ROXO34", "Nubank (BDR)"],
  ["HGLG11", "FII CSHG Logística"], ["MXRF11", "FII Maxi Renda"], ["KNRI11", "FII Kinea Renda"], ["XPML11", "FII XP Malls"], ["VISC11", "FII Vinci Shopping"],
  ["KNCR11", "FII Kinea Rendimentos"], ["HGRE11", "FII CSHG Real Estate"], ["BTLG11", "FII BTG Logística"], ["XPLG11", "FII XP Log"], ["CPTS11", "FII Capitânia"], ["IRDM11", "FII Iridium"],
  ["BOVA11", "ETF Ibovespa"], ["IVVB11", "ETF S&P 500"], ["SMAL11", "ETF Small Caps"], ["HASH11", "ETF Criptos"], ["DIVO11", "ETF Dividendos"], ["NASD11", "ETF Nasdaq"], ["GOLD11", "ETF Ouro"],
  ["AAPL34", "Apple (BDR)"], ["GOGL34", "Google (BDR)"], ["AMZO34", "Amazon (BDR)"], ["MSFT34", "Microsoft (BDR)"], ["TSLA34", "Tesla (BDR)"], ["NVDC34", "Nvidia (BDR)"], ["M1TA34", "Meta (BDR)"],
];

const coinName = new Map(COINS);
const stockName = new Map(STOCKS);

export const onlyDigits = (s: string) => s.replace(/\D/g, "");
/** 12345678000190 -> 12.345.678/0001-90 */
export const cnpjFmt = (d: string) => d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
/** Confere os dois dígitos do CNPJ (pega erro de digitação antes de procurar a cota). */
export function validCnpj(text: string): boolean {
  const d = onlyDigits(text);
  if (d.length !== 14 || /^(\d)\1+$/.test(d)) return false;
  const digit = (n: number) => {
    let w = n - 7, s = 0;
    for (let i = 0; i < n; i++) { s += Number(d[i]) * w--; if (w < 2) w = 9; }
    const r = s % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return digit(12) === Number(d[12]) && digit(13) === Number(d[13]);
}

export interface AssetGuess { type: AssetType; ticker: string; name: string; sure: boolean }

/** "eth", "Ethereum", "petr4", "ETH - Ethereum" ou um CNPJ -> o que é. sure=false: não está nas listas, é palpite pelo formato. */
export function guessAsset(text: string): AssetGuess | null {
  const raw = text.trim();
  if (!raw) return null;
  if (validCnpj(raw)) return { type: "fundo", ticker: onlyDigits(raw), name: `Fundo ${cnpjFmt(onlyDigits(raw))}`, sure: true };
  const n = normalize(raw);
  const code = n.split(/\s+[-–—·]\s+|\s/)[0];
  for (const [list, type] of [[COINS, "cripto"], [STOCKS, "acao"]] as const) {
    const hit = list.find(([t]) => t === n) ?? list.find(([t]) => t === code) ?? list.find(([, name]) => normalize(name) === n);
    if (hit) return { type, ticker: hit[0], name: type === "cripto" ? hit[1].replace(/ \(.*\)$/, "") : `${hit[1]}`, sure: true };
  }
  if (/^[A-Z][A-Z0-9]{3}\d{1,2}$/.test(code)) return { type: "acao", ticker: code, name: code, sure: true }; // código da bolsa: 4 letras + número
  if (/^[A-Z0-9]{2,10}$/.test(n)) return { type: "cripto", ticker: n, name: n, sure: false };
  return null;
}

export const tickerOf = (a: Pick<Account, "type" | "ticker">): string => a.ticker || (a.type === "cripto" ? "BTC" : "");
export const tickerLabel = (a: Pick<Account, "type" | "ticker">): string => (a.type === "fundo" ? cnpjFmt(a.ticker ?? "") : tickerOf(a));
export const assetName = (type: AccountType, ticker: string): string => (type === "cripto" ? coinName.get(ticker) : stockName.get(ticker))?.replace(/ \(dólar\)$/, "") ?? ticker;
export const unitOf = (a: Pick<Account, "type" | "ticker">): string => (a.type === "cripto" ? tickerOf(a) : "cotas");

export interface Price { brl: number; usd?: number; ch24?: number; at?: number; date?: string }

/** Cotação de agora em reais por unidade. null = ainda não chegou. */
export function priceOf(a: Pick<Account, "type" | "ticker">, m: Market | null | undefined): Price | null {
  const t = tickerOf(a);
  if (a.type === "cripto") {
    if (t === "BTC" && m?.btc?.brl) return { brl: m.btc.brl, usd: m.btc.usd, ch24: m.btc.ch24, at: m.updatedAt };
    const c = m?.coins?.[t];
    return c?.brl ? c : null;
  }
  if (a.type === "acao" || a.type === "fundo") {
    const q = m?.quotes?.[t];
    return q?.price ? { brl: q.price, ch24: q.ch, at: q.at, date: q.date } : null;
  }
  return null;
}
