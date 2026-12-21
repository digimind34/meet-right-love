import { fixtureId, sandbox } from "../../../sandbox";
import { db } from "@mrl/db";
import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { limit, origin as appOrigin } from "../../../lib";
export async function POST(req: Request) {
  const origin = appOrigin();
  if (!sandbox() || req.headers.get("origin") !== origin)
    return new Response(null, { status: 403 });
  const clear =
    ((await req.formData()) as unknown as FormData).get("mode") === "exit";
  if (!clear && !(await limit("walkthrough", randomBytes(8).toString("hex"))))
    return new Response("Try later", { status: 429 });
  const token = randomBytes(32).toString("hex");
  if (!clear) await db.user.create({ data: { authId: fixtureId(token) } });
  const result = NextResponse.redirect(
    new URL(clear ? "/" : "/onboarding", origin),
    303,
  );
  result.cookies.set("__Host-walkthrough", token, {
    path: "/",
    secure: true,
    httpOnly: true,
    sameSite: "lax",
    maxAge: clear ? 0 : 14400,
  });
  return result;
}
