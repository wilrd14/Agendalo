import { isAuthSessionMissingError } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";

export const BOOKING_EMAIL_MISMATCH = "Reserva con el correo verificado de tu cuenta.";

type BookingIdentity =
  | { allowed: true; clientId: string | null; email: string }
  | { allowed: false };

/**
 * A booking email is a contact snapshot, not proof of account ownership.
 * Link history only when Supabase confirms the current account and its email
 * matches the booking. Never resolve an identity by looking up a form email.
 */
export async function getBookingIdentity(inputEmail: string): Promise<BookingIdentity> {
  const email = inputEmail.trim().toLowerCase();
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();

  if (error && !isAuthSessionMissingError(error)) throw error;
  if (!user) return { allowed: true, clientId: null, email };
  if (!user.email_confirmed_at || user.email?.trim().toLowerCase() !== email) {
    return { allowed: false };
  }
  return { allowed: true, clientId: user.id, email };
}
