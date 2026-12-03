import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import OnboardingForm from "@/components/onboarding/onboarding-form";
import DeleteAccount from "@/components/settings/delete-account";

export default async function OnboardingPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  if (!user.email_confirmed_at || !user.email) {
    redirect("/verify-email");
  }

  // If user already has a business, redirect to overview
  const { data: existing } = await supabase
    .from("businesses")
    .select("id")
    .eq("owner_id", user.id)
    .maybeSingle();

  if (existing) {
    redirect("/overview");
  }

  return (
    <div className="py-10">
      <OnboardingForm ownerName={typeof user.user_metadata.full_name === "string"
        ? user.user_metadata.full_name.trim().slice(0, 100)
        : ""} />
      <div className="mx-auto mt-10 max-w-2xl">
        <DeleteAccount />
      </div>
    </div>
  );
}
