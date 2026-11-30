/**
 * WhatsApp fee reminders — shared by Collect Fees (one student) and the
 * Fees Reminder page (bulk), so both send the same wording to the same number.
 */

/** A stored number as wa.me wants it: digits with the country code (India by default). */
export function waNumber(raw?: string): string {
  const digits = String(raw ?? "").replace(/\D/g, "").replace(/^0+/, "");
  if (digits.length === 10) return `91${digits}`;
  return digits.length > 10 ? digits : "";
}

/** Parent's WhatsApp number from a student record: WhatsApp first, then phone, then parents. */
export function studentWaNumber(s: { whatsapp?: string; phone?: string; fatherMobile?: string; motherMobile?: string }): string {
  return waNumber(s.whatsapp) || waNumber(s.phone) || waNumber(s.fatherMobile) || waNumber(s.motherMobile);
}

export const DEFAULT_TEMPLATES: Record<string, string> = {
  default:  "Dear Parent, This is a reminder that your {feeFor} payment of ₹{balance} for {name} (Class {class}) is due on {dueDate}. Kindly pay at the earliest. — Bharath Academy",
  overdue:  "Dear Parent, The {feeFor} payment of ₹{balance} for {name} (Class {class}) is OVERDUE since {dueDate}. Please clear immediately to avoid penalty. — Bharath Academy",
  final:    "Dear Parent, FINAL NOTICE: ₹{balance} for {name} (Class {class}) is pending. Non-payment may result in suspension of classes. — Bharath Academy",
};

/**
 * The fee's name as it reads in a message: "Exam Fee", the description for
 * "Other" ("Physics book set"), or plain "fee" when the record doesn't say.
 */
export function reminderFeeName(r: { feeFor?: string; description?: string }): string {
  if (r.feeFor && r.feeFor !== "Other") return r.feeFor;
  return r.description?.trim() || "fee";
}

/** Fill {name} {balance} {class} {dueDate} {feeFor} in a template. */
export function fillReminder(template: string, r: { name: string; balance?: number; class?: string; dueDate?: string; feeFor?: string; description?: string }): string {
  return template
    .replace("{feeFor}",  reminderFeeName(r))
    .replace("{name}",    r.name)
    .replace("{balance}", (r.balance ?? 0).toLocaleString("en-IN"))
    .replace("{class}",   r.class ?? "")
    .replace("{dueDate}", r.dueDate ?? "");
}

/**
 * Open WhatsApp with the reminder. With a number on file it goes straight to the
 * parent's chat; without one, WhatsApp asks which contact to send it to.
 */
export function openWhatsAppReminder(phone: string, message: string) {
  window.open(`https://wa.me/${phone}?text=${encodeURIComponent(message)}`, "_blank");
}
