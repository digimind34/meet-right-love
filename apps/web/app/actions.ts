"use server";
import { redirect } from "next/navigation";
import { client, identity, limit, origin, log } from "../lib";
import { z } from "zod";

export async function submit(f: FormData) {
  const get = (key: string) => String(f.get(key) || "");
  const action = z
    .enum([
      "signup",
      "login",
      "forgot",
      "reset",
      "google",
      "apple",
      "phone",
      "verify",
      "enroll",
      "challenge",
      "logout",
      "everywhere",
      "disable",
      "cancel",
    ])
    .parse(get("action"));
  const email = get("email").trim().toLowerCase(),
    password = get("password"),
    phone = get("phone").trim(),
    token = get("token").trim();
  const fail = () => redirect("/?notice=failed");
  const c = await client(),
    a = c.auth;
  if (action === "logout" || action === "everywhere") {
    const { error } = await a.signOut({
      scope: action === "logout" ? "local" : "global",
    });
    if (error) return fail();
    redirect("/?notice=out");
  }
  if (!(await limit(action, email || phone))) redirect("/?notice=slow");
  if (["signup", "login", "forgot", "phone"].includes(action)) {
    const secret = process.env.TURNSTILE_SECRET;
    if (secret) {
      const check = await fetch(
        "https://challenges.cloudflare.com/turnstile/v0/siteverify",
        {
          method: "POST",
          body: new URLSearchParams({
            secret,
            response: get("cf-turnstile-response"),
          }),
          signal: AbortSignal.timeout(6000),
        },
      );
      const result = await check.json();
      if (
        !check.ok ||
        !result.success ||
        result.hostname !== new URL(origin()).hostname
      )
        return fail();
    } else if (process.env.VERCEL_ENV === "production") return fail();
  }
  const callback = origin() + "/auth/callback";
  if (action === "google" || action === "apple") {
    const { data, error } = await a.signInWithOAuth({
      provider: action,
      options: { redirectTo: callback },
    });
    if (error) return fail();
    redirect(data.url);
  }
  if (
    ["signup", "login", "forgot"].includes(action) &&
    !z.email().safeParse(email).success
  )
    return fail();
  if (action === "signup") {
    if (password.length < 10 || !get("adult")) return fail();
    const { error } = await a.signUp({
      email,
      password,
      options: { emailRedirectTo: callback },
    });
    if (error) return fail();
    redirect("/?notice=mail");
  }
  if (action === "forgot") {
    await a.resetPasswordForEmail(email, { redirectTo: callback + "?reset=1" });
    redirect("/?notice=mail");
  }
  if (action === "login") {
    const { error } = await a.signInWithPassword({ email, password });
    if (error) return fail();
    redirect("/");
  }
  const { user, step } = await identity(c);
  if (!user) return fail();
  if (!(await limit("member:" + action, user.id))) redirect("/?notice=slow");
  if (action === "challenge") {
    const factor =
      user.factors?.find(
        (x) => x.factor_type === "totp" && x.status === "verified",
      ) || user.factors?.find((x) => x.factor_type === "totp");
    if (!factor) return fail();
    const { error } = await a.mfa.challengeAndVerify({
      factorId: factor.id,
      code: token,
    });
    if (error) return fail();
    redirect(get("reset") ? "/?mode=reset" : "/");
  }
  if (step === "challenge") return fail();
  if (action === "reset") {
    if (password.length < 10) return fail();
    const { error } = await a.updateUser({ password });
    if (error) return fail();
    await a.signOut();
    redirect("/?notice=out");
  }
  if (action === "phone" && step === "phone") {
    if (!/^\+[1-9]\d{7,14}$/.test(phone)) return fail();
    const { error } = await a.updateUser({ phone });
    if (error) return fail();
    redirect("/?mode=verify");
  }
  if (action === "verify" && step === "phone") {
    const { error } = await a.verifyOtp({ phone, token, type: "phone_change" });
    if (error) return fail();
    redirect("/");
  }
  if (step !== "dashboard") return fail();
  if (action === "disable" || action === "cancel") {
    const factor = user.factors?.find(
      (x) =>
        x.factor_type === "totp" &&
        x.status === (action === "disable" ? "verified" : "unverified"),
    );
    if (!factor) return fail();
    const { error } = await a.mfa.unenroll({ factorId: factor.id });
    if (error) return fail();
    redirect("/");
  }
  if (action === "enroll") {
    for (const x of user.factors || [])
      if (x.status === "unverified") await a.mfa.unenroll({ factorId: x.id });
    const { data, error } = await a.mfa.enroll({
      factorType: "totp",
      issuer: "Meet Right Love",
    });
    if (error) return fail();
    return data.totp.qr_code;
  }
  log.info({ event: "auth_denied" });
  return fail();
}
