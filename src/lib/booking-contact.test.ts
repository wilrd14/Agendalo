import { describe, expect, it } from "vitest";
import { aggregateBookingContacts, appointmentRecipient } from "./booking-contact";

const row = {
  id: "a1",
  client_id: null,
  client_identity_verified: false,
  client_contact_name: null,
  client_contact_email: null,
  client_contact_phone: null,
  status: "pending",
  date: "2026-12-03",
  start_time: "10:00",
};

describe("tenant-local booking contacts", () => {
  it("uses a verified identity only when the booking actually marks it verified", () => {
    const verified = { client_id: "auth-1", client_identity_verified: true, client_contact_email: "a@example.com" };
    const summaries = aggregateBookingContacts([
      { ...row, ...verified, id: "newest", date: "2026-12-04", client_contact_name: "Cuenta Confirmada" },
      { ...row, ...verified, id: "earlier", client_contact_email: "old@example.com", status: "completed" },
      { ...row, id: "guest", client_id: "auth-1", client_contact_email: "a@example.com", client_contact_name: "Invitada" },
    ]);
    expect(summaries).toHaveLength(2);
    expect(summaries).toContainEqual({
      contact_id: "newest", full_name: "Cuenta Confirmada", email: "a@example.com", phone: null,
      appointment_count: 2, completed_count: 1, last_appointment: "2026-12-04",
    });
    expect(summaries.find((c) => c.contact_id === "guest")?.appointment_count).toBe(1);
    expect(JSON.stringify(summaries)).not.toContain("auth-1");
  });

  it("groups guests by normalized booking email, using only the most recent booking snapshot", () => {
    const summaries = aggregateBookingContacts([
      { ...row, id: "old", date: "2026-12-02", client_contact_name: "Old", client_contact_email: "Guest@example.com", client_contact_phone: "8095551111" },
      { ...row, id: "new", client_contact_name: "Invitada", client_contact_email: " guest@example.com " },
    ]);
    expect(summaries).toEqual([{
      contact_id: "new", full_name: "Invitada", email: "guest@example.com", phone: null,
      appointment_count: 2, completed_count: 0, last_appointment: "2026-12-03",
    }]);
  });

  it("does not reuse a legacy association or profile for an anonymous booking", () => {
    const legacy = { ...row, client_id: "someone-else", users: { email: "global@example.com", full_name: "Personal account" } };
    const summaries = aggregateBookingContacts([legacy, { ...legacy, id: "a2" }]);
    expect(summaries).toHaveLength(2);
    for (const c of summaries) {
      expect(c).toMatchObject({ full_name: "Cliente", email: "", phone: null, appointment_count: 1 });
    }
  });

  it("accepts one trimmed address and rejects an invalid or multiline recipient", () => {
    expect(appointmentRecipient(" a+booking@example.com ")).toBe("a+booking@example.com");
    expect(appointmentRecipient("broken")).toBeNull();
    expect(appointmentRecipient("a@example.com,other@example.com")).toBeNull();
    expect(appointmentRecipient("a@example.com\nother@example.com")).toBeNull();
  });
});
