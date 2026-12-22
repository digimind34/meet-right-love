import { mediaUrl, checkMedia } from "../../../media-links";
import { z } from "zod";
import { db } from "@mrl/db";
import { client, identity, origin } from "../../../lib";
import { members, principal } from "../../../member";
import { record, restrict, risk, since } from "../../../trust";
import { sandbox } from "../../../sandbox";
async function authorize() {
  if (sandbox() && !process.env.STAFF_AUTH_IDS) throw Error();
  const auth = await client(true);
  const { user, step } = await identity(auth);
  if (
    !user ||
    step !== "dashboard" ||
    !process.env.STAFF_AUTH_IDS?.split(",").includes(user.id)
  )
    throw Error();
  if (
    (await auth.auth.mfa.getAuthenticatorAssuranceLevel()).data
      ?.currentLevel !== "aal2"
  )
    throw Error();
  const staff = await principal();
  if (staff.authId !== user.id || staff.status !== "active") throw Error();
  return staff.id;
}
export async function POST(req: Request) {
  try {
    if (req.headers.get("origin") !== origin()) throw Error();
    const actor = await authorize(),
      m = members();
    const { op, target, ref, reason } = z
      .object({
        op: z.enum([
          "queue",
          "lookup",
          "ban",
          "unban",
          "shadow",
          "revoke",
          "dismiss",
          "resolve",
          "approve",
          "reject",
          "appeal",
        ]),
        target: z.uuid().optional(),
        ref: z.uuid().optional(),
        reason: z
          .enum([
            "Scam",
            "Harassment",
            "Impersonation",
            "Underage",
            "Policy violation",
            "Review cleared",
            "Appeal upheld",
          ])
          .optional(),
      })
      .parse(await req.json());
    const reply = (x: unknown) =>
      Response.json(x, { headers: { "Cache-Control": "no-store" } });
    if (op === "queue") {
      const reports = await m.report.findMany({
        where: { state: "open" },
        orderBy: { createdAt: "asc" },
        take: 100,
        select: { id: true, subjectId: true, evidence: true },
      });
      const media = await m.media.findMany({
        where: { state: "review" },
        select: { id: true, ownerId: true },
        take: 100,
      });
      const signals = await m.safetyEvent.findMany({
        where: {
          kind: { in: ["appeal", "scam", "ring", "resolved"] },
          createdAt: { gte: since() },
        },
        orderBy: { createdAt: "desc" },
        take: 200,
      });
      const closed = new Set(
        signals.filter((x) => x.kind === "resolved").map((x) => x.detail),
      );
      const audit = await m.safetyEvent.findMany({
        where: { kind: "audit" },
        orderBy: { createdAt: "desc" },
        take: 60,
      });
      return reply({
        reports,
        media: media.map((x) => ({
          ...x,
          url: mediaUrl(actor, "review", x.id),
        })),
        signals: signals.filter(
          (x) => x.kind !== "resolved" && !closed.has(x.id),
        ),
        audit,
      });
    }
    if (!target || actor === target) throw Error();
    const u = await db.user.findUniqueOrThrow({
      where: { id: target },
      select: { status: true },
    });
    if (op === "lookup") {
      await record(target, "audit", "Account review", actor);
      return reply({
        ...u,
        risk: await risk(target),
        badges: await m.verification.findMany({
          where: { userId: target, status: "approved" },
          select: { id: true, badge: true },
        }),
      });
    }
    if (!reason) throw Error();
    if (op === "ban" || op === "unban" || op === "shadow") {
      await restrict(
        target,
        op === "ban" ? "banned" : op === "unban" ? "active" : "shadow",
        reason,
        actor,
      );
    } else {
      if (!ref) throw Error();
      await m.$transaction(async (t) => {
        if (op === "revoke") {
          const v = await t.verification.update({
            where: { id: ref, userId: target },
            data: { status: "revoked" },
          });
          if (v.type === "community")
            await t.vouch.updateMany({
              where: { recipientId: target },
              data: { active: false },
            });
          else
            await t.vouch.updateMany({
              where: { giverId: target },
              data: { active: false },
            });
        } else if (op === "dismiss" || op === "resolve")
          await t.report.update({
            where: { id: ref, subjectId: target, state: "open" },
            data: { state: op === "dismiss" ? "dismissed" : "resolved" },
          });
        else if (op === "approve" || op === "reject") {
          await t.media.update({
            where: { id: ref, ownerId: target, state: "review" },
            data: { state: op === "approve" ? "approved" : "rejected" },
          });
          await t.moderationReview.create({
            data: { mediaId: ref, reason, decision: op },
          });
        } else {
          await t.safetyEvent.findFirstOrThrow({
            where: {
              id: ref,
              subject: target,
              kind: { in: ["appeal", "ring", "scam"] },
            },
          });
          await t.safetyEvent.create({
            data: { subject: target, actor, kind: "resolved", detail: ref },
          });
        }
        await t.safetyEvent.create({
          data: {
            subject: target,
            actor,
            kind: "audit",
            detail: op + " · " + reason,
          },
        });
      });
    }
    return reply({ ok: true });
  } catch {
    return new Response(null, { status: 403 });
  }
}
export async function GET(req: Request) {
  try {
    const actor = await authorize();
    const row = await members().media.findUniqueOrThrow({
      where: {
        id: checkMedia(actor, "review", new URL(req.url).searchParams),
        state: "review",
      },
    });
    await record(row.ownerId, "audit", "Review image", actor);
    const { object } = await import("../../../moderation");
    return new Response(new Uint8Array(await object(row.objectKey)), {
      headers: { "Content-Type": "image/jpeg", "Cache-Control": "no-store" },
    });
  } catch {
    return new Response(null, { status: 403 });
  }
}
