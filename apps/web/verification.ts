import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { members, local } from "./member";
import { badges } from "@mrl/shared/profile";
import { db } from "@mrl/db";
export const valid = () => ({
  status: "approved",
  OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
});
function mac(value: string) {
  return createHmac("sha256", process.env.PARTNER_KEY!)
    .update(value)
    .digest("base64url");
}
export function credential(
  kind: "invite" | "partner",
  subject = randomUUID() as string,
) {
  const value = kind + "." + subject + "." + (Date.now() + 86400000);
  return value + "." + mac(value);
}
export async function award(
  id: string,
  type: keyof typeof badges,
  ref: string,
) {
  const m = members();
  const row = await m.verification.findFirst({
    where: { userId: id, type, ...valid() },
  });
  if (!row)
    await m.verification.create({
      data: {
        userId: id,
        type,
        badge: badges[type],
        status: "approved",
        providerRef: ref,
        expiresAt: new Date(Date.now() + 31536000000),
      },
    });
}
export async function redeem(id: string, code: string) {
  const [kind, subject, exp, sig, ...rest] = code.split(".");
  if (
    rest.length ||
    !sig ||
    !Number.isFinite(+exp) ||
    +exp < Date.now() ||
    !timingSafeEqual(
      Buffer.from(sig),
      Buffer.from(mac([kind, subject, exp].join("."))),
    )
  )
    throw Error();
  const m = members();
  if (kind === "partner") {
    await m.partnerRedemption.create({ data: { digest: mac(code) } });
    await award(id, "community", "registration");
    return;
  }
  if (
    kind !== "invite" ||
    subject === id ||
    !(await m.verification.findFirst({
      where: { userId: id, type: { in: ["id", "selfie"] }, ...valid() },
    }))
  )
    throw Error();
  const { vouchCycle } = await import("./trust");
  const accepted = await m.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('mrl-vouch-graph'))`;
    if (await vouchCycle(id, subject, tx)) return false;
    await tx.vouch.upsert({
      where: { giverId_recipientId: { giverId: id, recipientId: subject } },
      create: { giverId: id, recipientId: subject },
      update: { active: true },
    });
    return true;
  });
  if (!accepted) throw Error();
  await refreshVouches(subject);
}
export async function refreshVouches(id: string) {
  const m = members();
  const vouches = await m.vouch.findMany({
    where: { recipientId: id, active: true },
  });
  const users = await db.user.findMany({
    where: { status: "active", id: { in: vouches.map((v) => v.giverId) } },
  });
  const proofs = await m.verification.findMany({
    where: {
      userId: { in: users.map((u) => u.id) },
      type: { in: ["selfie", "id"] },
      ...valid(),
    },
  });
  if (new Set(proofs.map((p) => p.userId)).size >= 2)
    await award(id, "community", "peers");
  else
    await m.verification.updateMany({
      where: { userId: id, providerRef: "peers", status: "approved" },
      data: { status: "revoked" },
    });
}
export async function verify(id: string, type: "selfie" | "id") {
  if (local()) {
    await award(id, type, "local-simulation");
    return { ok: true };
  }
  const token = process.env.PERSONA_API_KEY,
    template =
      type === "selfie"
        ? process.env.PERSONA_LIVENESS_TEMPLATE
        : process.env.PERSONA_ID_TEMPLATE;
  if (
    !token ||
    !template ||
    process.env.PERSONA_ID_TEMPLATE === process.env.PERSONA_LIVENESS_TEMPLATE
  )
    throw Error();
  const m = members();
  const existing = await m.verification.findFirst({
    where: { userId: id, type, status: "pending" },
  });
  const res = await fetch(
    "https://api.withpersona.com/api/v1/inquiries" +
      (existing ? "/" + existing.providerRef : ""),
    {
      method: existing ? "GET" : "POST",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: existing
        ? undefined
        : JSON.stringify({
            data: {
              attributes: {
                "inquiry-template-id": template,
                "reference-id": id,
              },
            },
          }),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    },
  );
  if (!res.ok) throw Error();
  const { data } = await res.json();
  if (
    !/^inq_[A-Za-z0-9]+$/.test(data.id) ||
    data.attributes["reference-id"] !== id
  )
    throw Error();
  if (!existing) {
    await m.verification.create({
      data: { userId: id, type, providerRef: data.id, status: "pending" },
    });
    return {
      url: "https://inquiry.withpersona.com/verify?inquiry-id=" + data.id,
    };
  }
  if (data.id !== existing.providerRef) throw Error();
  if (data.attributes.status === "approved") {
    await m.verification.update({
      where: { id: existing.id },
      data: {
        status: "approved",
        badge: badges[type],
        expiresAt: new Date(Date.now() + 31536000000),
      },
    });
    return { ok: true };
  }
  if (["expired", "failed", "declined"].includes(data.attributes.status))
    await m.verification.update({
      where: { id: existing.id },
      data: { status: "failed" },
    });
  return {
    error:
      "No approval yet. Return after the provider has reviewed your check.",
  };
}
