export const tokens = {
  background: "#121b1a",
  surface: "#1c2a28",
  accent: "#ffba99",
  text: "#fff8ee",
  spacing: 8,
};
export const allowedEvents = [
  "signup_started",
  "dashboard_viewed",
  "signed_out",
] as const;
export function gate(
  user: { email_confirmed_at?: string; phone_confirmed_at?: string } | null,
  mfa = false,
) {
  if (!user) return "login";
  if (mfa) return "challenge";
  if (!user.email_confirmed_at) return "email";
  if (!user.phone_confirmed_at) return "phone";
  return "dashboard";
}
