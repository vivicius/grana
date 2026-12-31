// Quem está cobrando? Liga o nome que o banco escreve ("COPEL-DIS") à conta fixa ("Copel", "Luz"...).
import { normalize } from "./text.ts";
import type { Bill, Category } from "./types.ts";

/** Só letras e números, separados por um espaço: "CLAUDE.AI*SUB" -> "CLAUDE AI SUB". */
export const loose = (s: string) => normalize(s).replace(/[^A-Z0-9]+/g, " ").trim();

/** O nome aparece no texto como palavra inteira ("Claude" em "CLAUDE.AI SUBSCRIPTION"; "Luz" não pega "LUZIA"). */
export function nameIn(name: string, text: string): boolean {
  const n = loose(name);
  return n.length >= 3 && ` ${loose(text)} `.includes(` ${n} `);
}

// empresas e palavras que dizem do que é a conta
const KINDS: string[][] = [
  ["LUZ", "ENERGIA", "ELETRICA", "ELETRICIDADE", "COPEL", "ENEL", "CEMIG", "CPFL", "CELESC", "EQUATORIAL", "ENERGISA", "NEOENERGIA", "COELBA", "EDP", "ELEKTRO", "CEEE"],
  ["AGUA", "ESGOTO", "SANEAMENTO", "SANEPAR", "SABESP", "COPASA", "CEDAE", "CASAN", "CORSAN", "EMBASA"],
  ["CONDOMINIO", "COND", "EDIFICIO", "RESIDENCIAL"],
  ["GAS", "COMGAS", "COMPAGAS", "ULTRAGAZ", "LIQUIGAS"],
  ["INTERNET", "VIVO", "TELEFONICA", "CLARO", "TIM", "LIGGA", "CELULAR"],
  ["ALUGUEL", "IMOBILIARIA", "LOCACAO"],
];
const kindsOf = (text: string) => {
  const words = new Set(loose(text).split(" "));
  return KINDS.filter((k) => k.some((w) => words.has(w)));
};
const sameKind = (a: string, b: string) => { const kb = kindsOf(b); return kindsOf(a).some((k) => kb.includes(k)); };

/** Dentro de Moradia: é condomínio ou luz? O nome manda; se ele não disser do que é, vale como o banco escreveu. */
export function homeKind(name: string, description = ""): "Condomínio" | "Luz" | null {
  const kinds = kindsOf(name).length ? kindsOf(name) : kindsOf(description);
  return kinds.length !== 1 ? null : kinds[0].includes("CONDOMINIO") ? "Condomínio" : kinds[0].includes("LUZ") ? "Luz" : null;
}

/** O que guardar de quem cobra: sem números (unidade, contrato). */
export const aliasOf = (payee: string) => loose(payee.replace(/\d+/g, " ")).slice(0, 60);

/** O texto fala desta conta: pelo nome, pelo que você ensinou ou pelo tipo (Copel = luz). */
export function billNamed(bill: Bill | undefined, name: string, text: string): boolean {
  const bare = text.replace(/\d+/g, " ");
  return nameIn(name, text) || (bill?.aliases ?? []).some((a) => nameIn(a, bare)) || sameKind(name, text);
}

/** De qual conta fixa é este boleto? Só responde quando uma única conta combina; na dúvida, null (você escolhe). */
export function guessBill(payee: string, bills: Bill[], categories: Category[]): Bill | null {
  const on = bills.filter((b) => b.active);
  const bare = payee.replace(/\d+/g, " ");
  const cat = new Map(categories.map((c) => [c.id, c.name]));
  const steps: ((b: Bill) => boolean)[] = [
    (b) => (b.aliases ?? []).some((a) => nameIn(a, bare)),
    (b) => nameIn(b.name, payee) || nameIn(payee, b.name),
    (b) => sameKind(b.name, payee),
    (b) => sameKind(cat.get(b.categoryId ?? "") ?? "", payee),
  ];
  for (const ok of steps) {
    const hits = on.filter(ok);
    if (hits.length) return hits.length === 1 ? hits[0] : null;
  }
  return null;
}
