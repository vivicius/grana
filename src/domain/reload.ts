const AGAIN = 30_000;

/** Pode recarregar sozinho? Não, se acabou de recarregar: evita ficar em círculo quando o problema é outro. */
export const canReload = (last: string | null, now: number) => !(Number(last) > now - AGAIN);
