import { sandbox, fixture } from "./sandbox";
import { PrismaClient, Prisma } from "@prisma/client";
import { db } from "@mrl/db";
import { boundedPoolUrl } from "@mrl/shared/backpressure";
import { client, identity } from "./lib";
import { createHmac } from "node:crypto";
const globalDb = globalThis as typeof globalThis & { memberDb?: PrismaClient };
export function members() {
  if (!process.env.MEMBER_DATABASE_URL) throw Error("Not configured");
  return (globalDb.memberDb ??= new PrismaClient({
    datasourceUrl: boundedPoolUrl(process.env.MEMBER_DATABASE_URL),
  }));
}
export const local = () =>
  sandbox() ||
  (process.env.LOCAL_SIMULATION === "1" &&
    !process.env.VERCEL &&
    process.env.SUPABASE_URL === "http://127.0.0.1:54321" &&
    new URL(process.env.MEMBER_DATABASE_URL!).hostname === "127.0.0.1");
export async function current() {
  const user = await principal();
  if (!["onboarding", "active", "shadow"].includes(user.status)) throw Error();
  if (Date.now() - user.lastActive.getTime() > 3600000)
    await db.user.update({
      where: { id: user.id },
      data: { lastActive: new Date() },
    });
  return user;
}
export async function principal() {
  const demo = await fixture();
  if (demo) {
    return demo;
  }
  const { user, step } = await identity(await client(true));
  if (!user || step !== "dashboard") throw Error();
  const account = await db.user.findUniqueOrThrow({
    where: { authId: user.id },
  });

  return account;
}
export async function privacy(id: string, body: object) {
  const raw = JSON.stringify({ ...body, id, at: Date.now() });
  const signature = createHmac("sha256", process.env.PRIVACY_BRIDGE!)
    .update(raw)
    .digest("hex");
  for (let i = 0; i < 2; i++) {
    let response: Response;
    try {
      response = await fetch(process.env.PRIVACY_URL!, {
        method: "POST",
        body: raw,
        headers: { "x-signature": signature },
        cache: "no-store",
        signal: AbortSignal.timeout(3000),
        redirect: "error",
      });
    } catch {
      if (i) throw Error("Privacy service unavailable");
      continue;
    }
    if (!response.ok) throw Error("Privacy service unavailable");
    const result = await response.json();
    if (typeof result.ok !== "boolean")
      throw Error("Privacy service unavailable");
    return result as {
      ok: boolean;
      ids?: string[];
      checked?: number;
      configured?: boolean;
    };
  }
  throw Error();
}
export const include = {
  denominationIdRef: true,
  relProfileIntentprofileId: { include: { intentIdRef: true } },
  relProfileInterestprofileId: { include: { interestIdRef: true } },
  relPhotoprofileId: {
    where: { mediaIdRef: { state: "approved" } },
    orderBy: { position: "asc" },
  },
} satisfies Prisma.ProfileInclude;
export function details(
  p: Prisma.ProfileGetPayload<{ include: typeof include }>,
) {
  return {
    name: p.displayName,
    gender: p.gender,
    city: p.city,
    denomination: p.denominationIdRef.slug,
    photos: p.relPhotoprofileId.map((i) => i.mediaId),
    intents: p.relProfileIntentprofileId.map((i) => i.intentIdRef.slug),
    interests: p.relProfileInterestprofileId.map((i) => i.interestIdRef.slug),
    prompts: p.prompts as { question: string; answer: string }[],
  };
}
export async function eligible(id: string, target?: string | string[]) {
  const m = members();
  const blocked = await m.block.findMany({
    where: { OR: [{ actorId: id }, { targetId: id }] },
  });
  const reports = await m.report.findMany({
    where: { OR: [{ reporterId: id }, { subjectId: id }] },
  });
  const ended = await m.match.findMany({
    where: { state: "ended", OR: [{ memberA: id }, { memberB: id }] },
  });
  const denied = [
    id,
    ...blocked.flatMap((b) => [b.actorId, b.targetId]),
    ...reports.flatMap((r) => [r.reporterId, r.subjectId]),
    ...ended.flatMap((x) => [x.memberA, x.memberB]),
  ];
  const people = await db.user.findMany({
    where: {
      status: "active",
      id: { notIn: denied, in: typeof target === "string" ? [target] : target },
    },
    select: { id: true, hideChurch: true, consentVersion: true },
    take: 50,
  });
  const viewer = await db.user.findFirstOrThrow({
    where: { id, status: { in: ["active", "shadow"] } },
  });
  const profiles = await m.profile.findMany({
    where: {
      publishedAt: { not: null },
      userId: { in: [id, ...people.map((p) => p.id)] },
    },
    include,
  });
  const ready = profiles.filter(
    (p) =>
      p.relPhotoprofileId.length >= 2 &&
      p.relProfileIntentprofileId.length > 0 &&
      Array.isArray(p.prompts) &&
      p.prompts.length > 0,
  );
  if (!ready.some((p) => p.userId === id)) throw Error();
  const result = await privacy(id, {
    op: "filter",
    hide: viewer.hideChurch,
    targets: people,
  });
  if (
    !result.ok ||
    !Array.isArray(result.ids) ||
    result.ids.some((x) => !people.some((p) => p.id === x)) ||
    result.checked !== people.length
  )
    throw Error();
  const fresh = await db.user.findMany({
    where: {
      id: { in: [id, ...people.map((p) => p.id)] },
      OR: [{ status: "active" }, { id, status: "shadow" }],
    },
  });
  if (
    !fresh.some(
      (p) => p.id === id && p.consentVersion === viewer.consentVersion,
    )
  )
    throw Error();
  return ready.filter(
    (p) =>
      p.userId !== id &&
      result.ids!.includes(p.userId) &&
      fresh.some(
        (u) =>
          u.id === p.userId &&
          u.consentVersion ===
            people.find((c) => c.id === u.id)?.consentVersion,
      ),
  );
}
