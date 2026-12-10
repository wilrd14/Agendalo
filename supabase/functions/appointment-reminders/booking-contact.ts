interface ReminderContactSnapshot {
  client_contact_name?: string | null;
  client_contact_email?: string | null;
  client_contact_phone?: string | null;
}

function normalizePhone(phone: string | null | undefined): string | null {
  const digits = phone?.replace(/[^\d+]/g, "") ?? "";
  const candidate = digits.startsWith("+") ? digits : digits.length === 10 ? "+1" + digits : "+" + digits;
  return /^\+[1-9]\d{7,14}$/.test(candidate) ? candidate : null;
}

export function reminderContact(snapshot: ReminderContactSnapshot) {
  const address = snapshot.client_contact_email?.trim() ?? "";
  const email = address.length <= 254 && /^[^\s<>,;:@]+@[^\s<>,;:@]+\.[^\s<>,;:@]+$/u.test(address)
    ? address
    : null;
  return {
    name: snapshot.client_contact_name?.trim() || "cliente",
    email,
    phone: normalizePhone(snapshot.client_contact_phone),
  };
}

export function escapeReminderHtml(text: string): string {
  return text.replace(/[&<>"']/g, (character) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character] ?? character
  );
}
