import { normalize } from "./text.ts";
import type { Rule } from "./types.ts";

/**
 * Acha a regra que vale para um lançamento (valores em centavos). Trecho + valor ganha de só trecho
 * (o trecho mais longo ganha), que ganha de só valor (ex.: 6,25 = busão).
 */
export function matchRule(rules: Rule[], description: string, amount: number): Rule | null {
  const desc = normalize(description);
  let best: Rule | null = null;
  let bestScore = -1;
  for (const r of rules) {
    const pat = normalize(r.pattern);
    if (r.amount !== null && Math.abs(r.amount) !== Math.abs(amount)) continue;
    if (pat && !desc.includes(pat)) continue;
    if (!pat && r.amount === null) continue;
    const score = (pat ? 100 + pat.length : 0) + (r.amount !== null ? 50 : 0);
    if (score > bestScore) {
      best = r;
      bestScore = score;
    }
  }
  return best;
}
