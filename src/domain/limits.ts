export type LimitState = "ok" | "alerta" | "estourou";

/** Alerta a partir de 80% do limite; "estourou" quando passa de 100%. Sem limite, sempre ok. */
export function limitStatus(spent: number, limit: number | null | undefined): LimitState {
  if (!limit || limit <= 0) return "ok";
  if (spent > limit) return "estourou";
  if (spent >= limit * 0.8) return "alerta";
  return "ok";
}
