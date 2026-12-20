import { createServerClient } from "@supabase/ssr";
import { cookies, headers } from "next/headers";
import { createHmac } from "node:crypto";
import { db } from "@mrl/db";
import { gate } from "@mrl/shared";
import pino from "pino";
export const log = pino({ base: undefined });
export const origin = () =>
  process.env.APP_URL || "https://" + process.env.VERCEL_URL;
export async function client(readOnly = false) {
  const jar = await cookies();
  return createServerClient(
    process.env.SUPABASE_URL!,
    process.env.SUPABASE_KEY!,
    {
      cookies: {
        getAll: () => jar.getAll(),
        setAll: (items) => {
          if (!readOnly)
            for (const { name, value, options } of items)
              jar.set(name, value, {
                ...options,
                httpOnly: true,
                sameSite: "lax",
                secure: origin().startsWith("https"),
              });
        },
      },
    },
  );
}
export async function identity(c: Awaited<ReturnType<typeof client>>) {
  const {
    data: { user },
  } = await c.auth.getUser();
  if (!user) return { user: null, step: "login" };
  const { data, error } = await c.auth.mfa.getAuthenticatorAssuranceLevel();
  if (error || !data) throw Error("Session unavailable");
  return {
    user,
    step: gate(user, data.nextLevel === "aal2" && data.currentLevel !== "aal2"),
  };
}
export async function limit(action: string, subject = "") {
  const h = await headers();
  const ip = h.get("x-vercel-forwarded-for") || "local";
  const period = 600000,
    window = Math.floor(Date.now() / period);
  for (const [value, max] of [
    ["ip:" + ip, 30],
    ["account:" + (subject || ip), 6],
  ] as const) {
    const key = createHmac("sha256", process.env.RATE_SECRET!)
      .update(JSON.stringify([action, value, window]))
      .digest("hex");
    const rows = await db.$queryRaw<
      { hits: number }[]
    >`INSERT INTO "RateBucket" (id,key,hits,"expiresAt") VALUES(gen_random_uuid(),${key},1,${new Date((window + 1) * period)}) ON CONFLICT(key) DO UPDATE SET hits="RateBucket".hits+1 RETURNING hits`;
    if (rows[0].hits > max) return false;
  }
  return true;
}
