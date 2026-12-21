import { cookies } from "next/headers";
import { randomUUID } from "node:crypto";
import { origin, limit } from "../../../lib";
import { principal } from "../../../member";
import { record } from "../../../trust";
import { z } from "zod";
export async function POST(req: Request) {
  if (req.headers.get("origin") !== origin())
    return new Response(null, { status: 403 });
  const jar = await cookies();
  const id = z.uuid().safeParse(jar.get("consent_receipt")?.value);
  const receipt = id.success ? id.data : randomUUID();
  if (!(await limit("consent", receipt)))
    return new Response(null, { status: 429 });
  const { analytics } = z
    .object({ analytics: z.boolean() })
    .parse(await req.json());
  const u = await principal().catch(() => null);
  await record(
    u?.id ?? receipt,
    "consent",
    analytics ? "analytics opted in v1" : "analytics declined v1",
  );
  jar.set("consent_receipt", receipt, {
    httpOnly: true,
    secure: !!process.env.VERCEL,
    sameSite: "lax",
    maxAge: 15552000,
  });
  return new Response(null, { status: 204 });
}
