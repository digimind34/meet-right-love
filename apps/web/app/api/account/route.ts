import { cookies } from "next/headers";
import { client, limit, origin } from "../../../lib";
import { principal, members, privacy } from "../../../member";
import { billing } from "../../../billing";
import { rights, spend } from "../../../entitlements";
import { erase, exportData } from "../../../retention";
import { record } from "../../../trust";
import { db } from "@mrl/db";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { sandbox } from "../../../sandbox";
const reply = (x: unknown, status = 200) =>
  Response.json(x, {
    status,
    headers: { "Cache-Control": "private,no-store" },
  });
export async function GET() {
  try {
    const u = await principal(),
      m = members();
    const state = await m.purchase.findMany({
      where: { userId: u.id },
      select: { item: true, state: true, until: true },
      orderBy: { createdAt: "desc" },
      take: 12,
    });
    const demo = sandbox()
      ? u.authId.startsWith("walkthrough:")
      : process.env.LOCAL_SIMULATION === "1" && !process.env.VERCEL;
    return reply({
      id: u.id,
      status: u.status,
      rights: await rights(u.id),
      state,
      demo,
      credits: await m.boost.count({
        where: { userId: u.id, start: null, credits: { gt: 0 } },
      }),
    });
  } catch {
    return reply({}, 403);
  }
}
export async function POST(req: Request) {
  try {
    if (req.headers.get("origin") !== origin()) return reply({}, 403);
    const raw = await req.json(),
      op = z
        .enum(["appeal", "billing", "boost", "forget", "consent"])
        .parse(raw.op);
    const u = await principal(),
      id = u.id;
    if (!(await limit("account:" + op, id))) return reply({}, 429);
    if (op === "appeal") {
      await record(
        id,
        "appeal",
        z
          .enum([
            "Mistaken restriction",
            "Compromised account",
            "Badge review",
            "Other",
          ])
          .parse(raw.reason),
      );
      return reply({ ok: true });
    }
    if (op === "consent") {
      await record(
        id,
        "consent",
        z.boolean().parse(raw.analytics)
          ? "analytics yes v1"
          : "analytics no v1",
      );
      return reply({ ok: true });
    }
    if (op === "forget") {
      if (!(await privacy(id, { op: "save", name: "", text: "" })).ok)
        throw Error();
      await db.user.update({
        where: { id },
        data: { consentVersion: randomUUID() },
      });
      return reply({ ok: true });
    }
    if (u.status !== "active") return reply({}, 403);
    return reply(op === "boost" ? await spend(id) : await billing(id, raw));
  } catch {
    return reply({}, 403);
  }
}
export async function PUT(req: Request) {
  if (req.headers.get("origin") !== origin()) return reply({}, 403);
  try {
    const u = await principal();
    if (!(await limit("export", u.id))) return reply({}, 429);
    const contacts = u.authId.startsWith("walkthrough:")
      ? undefined
      : (await (await client(true)).auth.getUser()).data.user;
    return reply({
      ...(await exportData(u.id)),
      email: contacts?.email,
      phone: contacts?.phone,
    });
  } catch {
    return reply({}, 503);
  }
}
export async function DELETE(req: Request) {
  if (
    req.headers.get("origin") !== origin() ||
    req.headers.get("x-confirm") !== "DELETE"
  )
    return reply({}, 403);
  try {
    const u = await principal();
    const auth = await client();
    try {
      await erase(u.id);
      const jar = await cookies();
      for (const key of [
        "__Host-walkthrough",
        "mrl_device",
        "mrl_analytics",
        "consent_receipt",
      ])
        jar.set(key, "", {
          maxAge: 0,
          path: "/",
          secure: !!process.env.VERCEL,
        });
    } finally {
      if (!u.authId.startsWith("walkthrough:"))
        await auth.auth.signOut({ scope: "global" });
    }
    return reply({ ok: true });
  } catch {
    return reply(
      {
        error: "Erasure could not be confirmed. Contact support for follow-up.",
      },
      503,
    );
  }
}
