import { cookies } from "next/headers";
import { db } from "@mrl/db";
import { createHash } from "node:crypto";
export const sandbox = () =>
  process.env.VERCEL_ENV === "preview" &&
  process.env.SUPABASE_URL === "https://uxqakswhwrotwljjndkx.supabase.co" &&
  !!process.env.MEMBER_DATABASE_URL;
export const fixtureId = (token: string) =>
  "walkthrough:" + createHash("sha256").update(token).digest("hex");
export async function fixture() {
  if (!sandbox()) return null;
  const token = (await cookies()).get("__Host-walkthrough")?.value;
  return token
    ? db.user.findUnique({ where: { authId: fixtureId(token) } })
    : null;
}
