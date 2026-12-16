// "Ordenar por": o mesmo menu na lista da pizza, em Lançamentos e no bloco da fatura.
type T = { date: string; amount: number; name: string; createdAt?: number };
export type TxOrder = "data" | "antiga" | "maior" | "menor" | "nome";
export const TX_ORDERS: [TxOrder, string][] = [["data", "Mais recente"], ["antiga", "Mais antiga"], ["maior", "Maior valor"], ["menor", "Menor valor"], ["nome", "Nome (A–Z)"]];
const newest = (a: T, b: T) => b.date.localeCompare(a.date) || (b.createdAt ?? 0) - (a.createdAt ?? 0);
export const TX_SORTS: Record<TxOrder, (a: T, b: T) => number> = {
  data: newest,
  antiga: (a, b) => -newest(a, b),
  maior: (a, b) => Math.abs(b.amount) - Math.abs(a.amount) || newest(a, b),
  menor: (a, b) => Math.abs(a.amount) - Math.abs(b.amount) || newest(a, b),
  nome: (a, b) => a.name.localeCompare(b.name, "pt-BR") || newest(a, b),
};
/** Ordem por data: a lista fica separada por dia. */
export const byDay = (o: TxOrder) => o === "data" || o === "antiga";

export function OrderSelect({ value, onChange }: { value: TxOrder; onChange: (o: TxOrder) => void }) {
  return (
    <label className="row small order-select" style={{ gap: 8 }}>
      <span className="muted">Ordenar por</span>
      <select className="select sm" value={value} onChange={(e) => onChange(e.target.value as TxOrder)} aria-label="Ordenar por">
        {TX_ORDERS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
      </select>
    </label>
  );
}
