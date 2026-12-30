// Validação do que a tarefa do Claude entrega na caixa de entrada (o Firestore valida de novo nas regras).
import type { InboxItem } from "../src/domain/types.ts";

const str = (v: unknown, max: number) => (typeof v === "string" && v.trim() && v.length <= max ? v.trim() : null);

/** "Empresa <Contas@Empresa.com>" -> "contas@empresa.com". O nome não vale: qualquer um escreve o que quiser nele. */
export function senderEmail(raw: unknown): string | null {
  const s = str(raw, 300) ?? "";
  const mail = (/<([^<>]*)>\s*$/.exec(s)?.[1] ?? s).trim().toLowerCase();
  return /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(mail) && mail.length <= 100 ? mail : null;
}

export function validateItem(raw: Record<string, unknown>, now: number): InboxItem {
  const id = String(raw.id ?? "");
  if (!/^mail_[A-Za-z0-9_-]{4,120}$/.test(id)) throw new Error(`id inválido: ${id.slice(0, 40)} (use mail_<id da mensagem do Gmail>)`);
  const base = { id, createdAt: now, emailSubject: str(raw.emailSubject, 200) ?? undefined, emailDate: str(raw.emailDate, 40) ?? undefined };
  if (raw.type === "boleto") {
    const payee = str(raw.payee, 80);
    const from = senderEmail(raw.emailFrom);
    if (!from) throw new Error(`${id}: falta "emailFrom" (o endereço de quem mandou o e-mail)`);
    if (!payee) throw new Error(`${id}: falta "payee" (quem cobra)`);
    const amount = raw.amount == null ? null : Number(raw.amount);
    if (amount != null && (!Number.isInteger(amount) || amount <= 0 || amount >= 10_000_000)) throw new Error(`${id}: "amount" tem que ser em centavos (ex.: 18745)`);
    const dueDate = raw.dueDate == null ? null : String(raw.dueDate);
    if (dueDate != null && !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) throw new Error(`${id}: "dueDate" no formato AAAA-MM-DD`);
    const digits = raw.barcode == null ? null : String(raw.barcode).replace(/\D/g, "");
    if (digits != null && (digits.length < 44 || digits.length > 48)) throw new Error(`${id}: código de barras com ${digits.length} dígitos (esperado 44 a 48)`);
    // o remetente vai na frente do assunto: campo novo seria recusado pelas regras do banco (senderOf separa de volta)
    const emailSubject = `${from} · ${base.emailSubject ?? ""}`.slice(0, 200);
    return { ...base, emailSubject, type: "boleto", payee, amount, dueDate, barcode: digits, pix: str(raw.pix, 600) };
  }
  if (raw.type === "extrato") {
    const fileName = str(raw.fileName, 120);
    if (!fileName || !/\.(csv|ofx)$/i.test(fileName)) throw new Error(`${id}: "fileName" tem que terminar em .csv ou .ofx`);
    const content = typeof raw.content === "string" ? raw.content : "";
    if (!content.trim() || content.length > 500_000) throw new Error(`${id}: extrato vazio ou grande demais`);
    return { ...base, type: "extrato", fileName, content };
  }
  throw new Error(`${id}: "type" tem que ser boleto ou extrato`);
}
