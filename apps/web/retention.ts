import { members, privacy, include, details } from "./member";
import { db } from "@mrl/db";
import { object, removeObject } from "./moderation";
import { decrypt } from "./comms";
import { revoke } from "./trust";
import { randomUUID, createHmac } from "node:crypto";
import { provider } from "./billing";
export async function exportData(id: string) {
  const u = await db.user.findUniqueOrThrow({ where: { id } });
  const m = members(),
    p = await m.profile.findUnique({ where: { userId: id }, include });
  const photos = [];
  for (const file of await m.media.findMany({
    where: { ownerId: id, state: "approved" },
  })) {
    photos.push({
      purpose: file.purpose,
      jpeg: (await object(file.objectKey)).toString("base64"),
    });
  }
  const messages = await m.message.findMany({
    where: { senderId: id },
    orderBy: { createdAt: "asc" },
  });
  return {
    id,
    joined: u.createdAt,
    dob: u.dob,
    hideChurch: u.hideChurch,
    profile: p ? details(p) : null,
    photos,
    messages: messages.map((x) => ({
      at: x.createdAt,
      body: x.ciphertext ? decrypt(x.conversationId, x.ciphertext) : null,
    })),
    badges: await m.verification.findMany({
      where: { userId: id },
      select: { type: true, status: true, expiresAt: true },
    }),
    consent: await m.safetyEvent.findMany({
      where: { subject: id, kind: "consent" },
      select: { createdAt: true, detail: true },
    }),
    purchases: await m.purchase.findMany({
      where: { userId: id },
      select: { item: true, state: true, until: true },
    }),
  };
}
async function removeAuth(id: string, authId: string) {
  if (authId.startsWith("walkthrough:")) return;
  if (
    process.env.SUPABASE_URL === "http://127.0.0.1:54321" &&
    !process.env.VERCEL &&
    process.env.LOCAL_SERVICE_ROLE
  ) {
    const key = process.env.LOCAL_SERVICE_ROLE;
    const r = await fetch(
      process.env.SUPABASE_URL + "/auth/v1/admin/users/" + authId,
      {
        method: "DELETE",
        headers: { apikey: key, Authorization: "Bearer " + key },
      },
    );
    if (!r.ok && r.status !== 404) throw Error();
    return;
  }
  if (
    !process.env.ERASURE_URL?.startsWith("https://") ||
    !process.env.ERASURE_SIGNING_KEY
  )
    throw Error();
  const body = JSON.stringify({ id, at: Date.now() });
  const r = await fetch(process.env.ERASURE_URL.trim(), {
    method: "POST",
    redirect: "error",
    body,
    headers: {
      "x-signature": createHmac(
        "sha256",
        process.env.ERASURE_SIGNING_KEY.trim(),
      )
        .update(body)
        .digest("hex"),
    },
  });
  if (!r.ok) throw Error();
}
export async function erase(id: string, inactiveBefore?: Date) {
  const user = await db.user.update({
    where: {
      id,
      ...(inactiveBefore ? { lastActive: { lt: inactiveBefore } } : {}),
    },
    data: { status: "deleting", consentVersion: randomUUID() },
  });
  const m = members();
  const removed = await Promise.all([
    privacy(id, { op: "save", text: "", name: "" }),
    revoke(id),
  ]);
  if (!removed[0].ok) throw Error();
  for (const f of await m.media.findMany({ where: { ownerId: id } }))
    await removeObject(f.objectKey);
  for (const p of await m.purchase.findMany({
    where: { userId: id, ref: { startsWith: "sub_" } },
  })) {
    const stripe = provider();
    const sub = await stripe.subscriptions.retrieve(p.ref);
    if (sub.status !== "canceled") await stripe.subscriptions.cancel(p.ref);
  }
  await removeAuth(id, user.authId);
  const [result] = await m.$queryRaw<
    { ok: boolean }[]
  >`SELECT public.purge_member(${id}::uuid) ok`;
  if (!result.ok) throw Error();
}
export async function retention(onlyId?: string) {
  const cutoff = new Date();
  cutoff.setUTCFullYear(cutoff.getUTCFullYear() - 1);
  const pending = await db.user.findMany({
    where: {
      id: onlyId,
      OR: [{ status: "deleting" }, { lastActive: { lt: cutoff } }],
    },
    orderBy: { lastActive: "asc" },
    take: 20,
  });
  let failed = 0;
  for (const u of pending) {
    try {
      await erase(u.id, u.status === "deleting" ? undefined : cutoff);
    } catch {
      failed++;
    }
  }
  return { processed: pending.length, failed };
}
