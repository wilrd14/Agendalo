/** Contacts entered for a single booking; never load a global account profile. */
export interface AppointmentContact {
  client_contact_name: string | null;
  client_contact_email: string | null;
  client_contact_phone: string | null;
}

interface ContactAppointment extends AppointmentContact {
  id: string;
  client_id: string | null;
  client_identity_verified: boolean;
  status: string;
  date: string;
  start_time: string;
}

export interface ClientSummary {
  contact_id: string;
  full_name: string;
  email: string;
  phone: string | null;
  appointment_count: number;
  completed_count: number;
  last_appointment: string | null;
}

/** The supplied value is a single address, never a provider recipient list. */
export function appointmentRecipient(value: string | null | undefined): string | null {
  const email = value?.trim();
  return email && email.length <= 254 && /^[^\s<>,;:@]+@[^\s<>,;:@]+\.[^\s<>,;:@]+$/u.test(email) ? email : null;
}

/** Call only with rows selected for one business. No key derived from a global profile is exposed to the UI. */
export function aggregateBookingContacts(appointments: readonly ContactAppointment[]): ClientSummary[] {
  const summaries = new Map<string, ClientSummary>();
  const sorted = [...appointments].sort((a, b) =>
    b.date.localeCompare(a.date) || b.start_time.localeCompare(a.start_time) || b.id.localeCompare(a.id)
  );

  for (const appointment of sorted) {
    const email = appointmentRecipient(appointment.client_contact_email);
    const key = appointment.client_identity_verified && appointment.client_id
      ? "verified:" + appointment.client_id
      : email
        ? "guest:" + email.toLowerCase()
        : "booking:" + appointment.id;
    const existing = summaries.get(key);
    if (existing) {
      existing.appointment_count += 1;
      if (appointment.status === "completed") existing.completed_count += 1;
      continue;
    }

    summaries.set(key, {
      contact_id: appointment.id,
      full_name: appointment.client_contact_name?.trim() || "Cliente",
      email: email ?? "",
      phone: appointment.client_contact_phone?.trim() || null,
      appointment_count: 1,
      completed_count: appointment.status === "completed" ? 1 : 0,
      last_appointment: appointment.date,
    });
  }

  return Array.from(summaries.values()).sort((a, b) => a.full_name.localeCompare(b.full_name, "es-DO"));
}
