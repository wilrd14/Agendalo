import { escapeReminderHtml, reminderContact } from "./booking-contact.ts";

function equal(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error("Unexpected reminder recipient");
}

Deno.test("uses the booked email and phone from the tenant snapshot", () => {
  equal(
    reminderContact({ client_contact_name: " Ana ", client_contact_email: " ana@example.com ", client_contact_phone: "(809) 555-0123" }),
    { name: "Ana", email: "ana@example.com", phone: "+18095550123" },
  );
});

Deno.test("legacy rows and invalid recipients never trigger notifications using a global profile", () => {
  const legacy = { client_contact_email: null, client_contact_phone: null, users: { email: "global@example.com", phone: "8095550123" } };
  equal(reminderContact(legacy), { name: "cliente", email: null, phone: null });
  equal(
    reminderContact({ client_contact_email: "first@example.com,second@example.com", client_contact_phone: "not a phone" }),
    { name: "cliente", email: null, phone: null },
  );
});

Deno.test("escapes all HTML metacharacters in booking values", () => {
  equal(escapeReminderHtml("Ana & <Amiga> \"'"), "Ana &amp; &lt;Amiga&gt; &quot;&#39;");
});
