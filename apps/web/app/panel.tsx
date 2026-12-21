"use client";
import { useState, useTransition, useEffect } from "react";
import { Button, Card, Input, Toast, Avatar } from "@mrl/ui";
import { submit } from "./actions";
import Script from "next/script";
import { track } from "../track";
const messages: Record<string, string> = {
  mail: "Check your email. Open the link in this browser.",
  failed: "We couldn't verify those details. Please try again.",
  slow: "Too many attempts. Try again in ten minutes.",
  out: "You’re signed out.",
};
export default function Panel({
  step,
  mode,
  notice,
  enrolled,
  active,
}: {
  step: string;
  mode?: string;
  notice?: string;
  enrolled: boolean;
  active: boolean;
}) {
  const [qr, setQr] = useState(""),
    [pending, start] = useTransition();
  const view =
    step === "challenge" || qr
      ? "challenge"
      : mode === "reset" && step !== "login"
        ? "reset"
        : step === "login" && ["signup", "forgot"].includes(mode || "")
          ? mode!
          : step === "phone" && mode === "verify"
            ? "verify"
            : step;
  useEffect(() => {
    if (view === "dashboard") void track("dashboard_viewed");
    if (view === "signup") void track("signup_started");
    if (notice === "out") void track("signed_out");
  }, [view, notice]);
  const titles: Record<string, string> = {
    login: "Welcome back",
    signup: "Create your account",
    forgot: "Reset your password",
    reset: "Choose a new password",
    phone: "Confirm your phone",
    verify: "Enter your SMS code",
    email: "Confirm your email",
    dashboard: "Your dashboard",
    challenge: "Authenticator code",
  };
  function button(action: string, label: string, secondary = false) {
    return (
      <Button
        name="action"
        value={action}
        formNoValidate={secondary}
        className={secondary ? "secondary" : ""}
      >
        {label}
      </Button>
    );
  }
  return (
    <Card>
      <h2>{titles[view]}</h2>
      {notice && messages[notice] && <Toast>{messages[notice]}</Toast>}
      <form
        action={(data) => {
          start(async () => {
            const result = await submit(data);
            setQr(result || "");
          });
        }}
      >
        {process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY &&
          ["signup", "login", "forgot", "phone"].includes(view) && (
            <>
              <Script src="https://challenges.cloudflare.com/turnstile/v0/api.js" />
              <div
                className="cf-turnstile"
                data-sitekey={process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY}
              />
            </>
          )}
        <fieldset disabled={pending}>
          {["login", "signup", "forgot"].includes(view) && (
            <Input
              label="Email address"
              type="email"
              name="email"
              autoComplete="email"
            />
          )}
          {["login", "signup", "reset"].includes(view) && (
            <Input
              label="Password"
              name="password"
              type="password"
              autoComplete={
                view === "login" ? "current-password" : "new-password"
              }
              minLength={view === "login" ? 1 : 10}
              placeholder={
                view === "login" ? "Your password" : "At least 10 characters"
              }
            />
          )}
          {view === "signup" && (
            <label>
              <input type="checkbox" required name="adult" /> I am 18 or older
              and accept the <a href="/terms">terms</a> and{" "}
              <a href="/privacy">privacy policy</a>
            </label>
          )}
          {view === "login" && <a href="/?mode=forgot">Forgot password?</a>}
          {["phone", "verify"].includes(view) && (
            <Input
              label={
                view === "verify" ? "Confirm mobile number" : "Mobile number"
              }
              type="tel"
              placeholder="+14165550123"
              name="phone"
            />
          )}
          {qr && (
            <img alt="Scan with your authenticator" width="190" src={qr} />
          )}
          {["verify", "challenge"].includes(view) && (
            <>
              <Input
                label="Six-digit code"
                inputMode="numeric"
                pattern="[0-9]{6}"
                autoComplete="one-time-code"
                name="token"
              />
              {mode === "reset" && (
                <input type="hidden" name="reset" value="1" />
              )}
            </>
          )}
          {view === "email" && (
            <p>Follow the link in your email to continue.</p>
          )}
          {view === "dashboard" && (
            <>
              <Avatar name="Member" />
              <h3>{active ? "Your profile is ready" : "No matches yet"}</h3>
              <a href="/onboarding">
                {active ? "Profile & verification →" : "Set up my profile →"}
              </a>
              <a href="/discover">Discover</a>
              <a href="/safety">Safety centre</a>
              <p>
                Your email and phone are confirmed.{" "}
                {!active &&
                  "Your profile stays private until onboarding is complete."}
              </p>
              {enrolled
                ? button("disable", "Disable authenticator", true)
                : button("enroll", "Set up authenticator", true)}
              {button("everywhere", "Sign out everywhere", true)}
            </>
          )}
          {!["email", "dashboard"].includes(view) &&
            button(
              view,
              pending
                ? "Please wait…"
                : (
                    {
                      login: "Log in",
                      signup: "Create account",
                      forgot: "Send reset link",
                      phone: "Send code",
                      reset: "Save password",
                    } as Record<string, string>
                  )[view] || "Verify code",
            )}
          {["login", "signup"].includes(view) && (
            <>
              <div className="providers">
                {button("google", "Google", true)}
                {button("apple", "Apple", true)}
              </div>
              <a href={view === "login" ? "/?mode=signup" : "/"}>
                {view === "login" ? "Create an account" : "Back to login"}
              </a>
            </>
          )}
          {view === "forgot" && <a href="/">Back to login</a>}
          {step !== "login" && button("logout", "Log out", true)}
        </fieldset>
      </form>
    </Card>
  );
}
