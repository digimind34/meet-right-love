import { Prisma } from "@prisma/client";
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  randomUUID,
} from "node:crypto";
import { members, eligible, privacy, local } from "./member";
import { valid, refreshVouches } from "./verification";
import { AccessToken, RoomServiceClient } from "livekit-server-sdk";
import { z } from "zod";
import { hash, object } from "./moderation";
import { safeText } from "@mrl/shared/profile";
import { origin } from "./lib";
import sharp from "sharp";
export type Tx = Prisma.TransactionClient;
export const paid = async (id: string) =>
  !!(await members().subscription.findFirst({
    where: { userId: id, state: "active", validUntil: { gt: new Date() } },
  }));
export async function verified(id: string) {
  await refreshVouches(id);
  return !!(await members().verification.findFirst({
    where: {
      userId: id,
      ...valid(),
      badge: { in: ["ID Verified", "Community Vouched", "Real Person"] },
    },
  }));
}
export function encrypt(scope: string, value: unknown) {
  const nonce = randomBytes(12),
    aes = createCipheriv(
      "aes-256-gcm",
      Buffer.from(process.env.CHAT_KEY!, "hex"),
      nonce,
    );
  aes.setAAD(Buffer.from(scope));
  return Buffer.concat([
    nonce,
    aes.update(JSON.stringify(value)),
    aes.final(),
    aes.getAuthTag(),
  ]);
}
export function decrypt<T>(scope: string, data: Uint8Array): T {
  const aes = createDecipheriv(
    "aes-256-gcm",
    Buffer.from(process.env.CHAT_KEY!, "hex"),
    data.slice(0, 12),
  );
  aes.setAAD(Buffer.from(scope));
  aes.setAuthTag(data.slice(-16));
  return JSON.parse(
    Buffer.concat([aes.update(data.slice(12, -16)), aes.final()]).toString(),
  );
}
export const key = (actorId: string, targetId: string, kind: string) => ({
  actorId_targetId_kind: { actorId, targetId, kind },
});
export const defaults = {
  match: true,
  message: true,
  call: true,
  request: true,
  push: false,
  digest: false,
  receipts: false,
};
export async function settings(id: string, m: Tx = members()) {
  const row = await m.interaction.findUnique({
    where: key(id, id, "settings"),
  });
  return { ...defaults, ...(row?.payload as Partial<typeof defaults>) };
}
export async function notify(
  m: Tx,
  userId: string,
  type: keyof typeof defaults | "signal",
  resource: string,
  dedup = randomUUID() as string,
) {
  const prefs = await settings(userId, m);
  const visible = type !== "signal" && prefs[type];
  const row = await m.notification.upsert({
    where: { dedup },
    create: {
      userId,
      type,
      resource,
      dedup,
      state: visible ? "unread" : "silent",
    },
    update: { resource },
  });
  if (visible && (prefs.push || prefs.digest)) {
    await m.outbox.upsert({
      where: { dedup },
      create: { dedup, payload: { kind: "notice", id: row.id } },
      update: {},
    });
  }
}
export async function usable(id: string, target: string) {
  return (await eligible(id, target)).length === 1;
}
export function pair(id: string, target: string) {
  const [memberA, memberB] = [id, target].sort();
  return { memberA, memberB };
}
export async function lock(m: Tx, id: string, target: string) {
  const p = pair(id, target);
  await m.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${p.memberA + p.memberB}))`;
  return p;
}
export async function denied(m: Tx, id: string, target: string) {
  return !!(
    (await m.block.findFirst({
      where: {
        OR: [
          { actorId: id, targetId: target },
          { actorId: target, targetId: id },
        ],
      },
    })) ||
    (await m.report.findFirst({
      where: {
        OR: [
          { reporterId: id, subjectId: target },
          { reporterId: target, subjectId: id },
        ],
      },
    })) ||
    (await m.match.findFirst({
      where: { ...pair(id, target), state: "ended" },
    }))
  );
}
export const rooms = () =>
  new RoomServiceClient(
    process.env.LIVEKIT_URL!.replace(/^ws/, "http"),
    process.env.LIVEKIT_API_KEY!,
    process.env.LIVEKIT_API_SECRET!,
  );
export async function endRoom(room: string) {
  try {
    await rooms().deleteRoom(room);
  } catch {
    await members().outbox.upsert({
      where: { dedup: "end:" + room },
      create: { dedup: "end:" + room, payload: { kind: "end-room", room } },
      update: {},
    });
  }
}
export async function endPair(
  id: string,
  target: string,
  op: string,
  reason?: string,
) {
  const roomIds = await members().$transaction(async (tx) => {
    const p = await lock(tx, id, target);
    if (op === "block")
      await tx.block.upsert({
        where: { actorId_targetId: { actorId: id, targetId: target } },
        create: { actorId: id, targetId: target },
        update: {},
      });
    if (op === "report")
      await tx.report.create({
        data: {
          reporterId: id,
          subjectId: target,
          state: "open",
          severity: 2,
          evidence: z
            .enum([
              "Harassment",
              "Impersonation",
              "Underage",
              "Scam",
              "Unsafe image",
              "Other",
            ])
            .parse(reason),
        },
      });
    const match = await tx.match.findFirst({
      where: { ...p, state: "active" },
    });
    if (!match) return [];
    await tx.match.update({
      where: { id: match.id },
      data: { state: "ended" },
    });
    await tx.shareDateRecord.updateMany({
      where: { matchId: match.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    const c = await tx.conversation.findUniqueOrThrow({
      where: { matchId: match.id },
    });
    const calls = await tx.call.findMany({
      where: { conversationId: c.id, endedAt: null },
    });
    await tx.call.updateMany({
      where: { conversationId: c.id, endedAt: null },
      data: { state: "ended", endedAt: new Date() },
    });
    await notify(tx, target, "signal", id);
    return calls.filter((r) => r.state === "active").map((r) => r.room);
  });
  await Promise.all(roomIds.map(endRoom));
  return { ok: true };
}
export async function call(
  id: string,
  target: string,
  cid: string,
  action: string,
) {
  const m = members();
  if (
    !process.env.LIVEKIT_API_KEY ||
    !process.env.LIVEKIT_API_SECRET ||
    !process.env.LIVEKIT_URL
  )
    return { error: "Video is not configured here." };
  if (action === "invite" && !(await verified(id)))
    return { error: "A badge is required to start a call." };
  const c = await m.$transaction(async (tx) => {
    const p = await lock(tx, id, target);
    await tx.match.findFirstOrThrow({ where: { ...p, state: "active" } });
    const existing = await tx.call.findFirst({
      where: { conversationId: cid, endedAt: null },
    });
    if (action === "invite" && !existing) {
      const row = await tx.call.create({
        data: {
          initiatorId: id,
          conversationId: cid,
          room: randomUUID(),
          consent: { caller: true },
          state: "ringing",
        },
      });
      await notify(tx, target, "call", id);
      return row;
    }
    if (!existing) throw Error();
    if (action === "end") {
      await notify(tx, target, "signal", id);
      return tx.call.update({
        where: { id: existing.id },
        data: { state: "ended", endedAt: new Date() },
      });
    }
    if (
      action === "accept" &&
      existing.initiatorId === target &&
      existing.state === "ringing"
    ) {
      await notify(tx, target, "signal", id);
      return tx.call.update({
        where: { id: existing.id },
        data: { state: "active", consent: { caller: true, recipient: true } },
      });
    }
    return existing;
  });
  if (c.state === "ended") {
    await endRoom(c.room);
    return { ended: true };
  }
  if (c.state !== "active") return { ringing: true };
  if (!(await verified(c.initiatorId)))
    return { error: "Caller verification is no longer valid." };
  const jwt = new AccessToken(
    process.env.LIVEKIT_API_KEY,
    process.env.LIVEKIT_API_SECRET,
    { identity: id, ttl: 45 },
  );
  jwt.addGrant({
    room: c.room,
    roomJoin: true,
    canPublish: true,
    canSubscribe: true,
    canPublishData: false,
    roomRecord: false,
  });
  return { url: process.env.LIVEKIT_URL, token: await jwt.toJwt() };
}
type Snapshot = {
  name: string;
  venue: string;
  time: string;
  image: string;
  contact: string;
};
export async function share(
  id: string,
  target: string,
  matchId: string,
  raw: unknown,
) {
  if (!(await verified(id)))
    return { error: "A badge is required to share a date." };
  const f = z
    .object({
      contacts: z
        .array(z.union([z.email(), z.string().regex(/^\+[1-9]\d{7,14}$/)]))
        .min(1)
        .max(3),
      venue: safeText,
      time: z.iso.datetime(),
    })
    .parse(raw);
  const date = Date.parse(f.time),
    now = Date.now();
  if (date <= now || date >= now + 72 * 3600000)
    return { error: "Choose a future time within 72 hours." };
  if (!(await privacy(id, { op: "screen", text: f.venue })).ok) throw Error();
  const expiresAt = new Date(Math.min(date + 12 * 3600000, now + 72 * 3600000));
  const m = members(),
    profile = await m.profile.findUniqueOrThrow({ where: { userId: target } });
  const photo = await m.photo.findFirstOrThrow({
    where: { profileId: profile.id, mediaIdRef: { state: "approved" } },
    orderBy: { position: "asc" },
    include: { mediaIdRef: true },
  });
  const image = (
    await sharp(await object(photo.mediaIdRef.objectKey))
      .resize(150, 180)
      .jpeg()
      .toBuffer()
  ).toString("base64");
  const links = await m.$transaction(async (tx) => {
    await lock(tx, id, target);
    await tx.match.findFirstOrThrow({
      where: { id: matchId, state: "active" },
    });
    const links = [];
    for (const contact of new Set(f.contacts)) {
      const token = randomBytes(32).toString("base64url"),
        tokenDigest = hash(token);
      const snapshot = encrypt(tokenDigest, {
        name: profile.displayName,
        venue: f.venue,
        time: f.time,
        image,
        contact,
      });
      const row = await tx.shareDateRecord.create({
        data: { creatorId: id, matchId, snapshot, tokenDigest, expiresAt },
      });
      const url = origin() + "/date#" + token;
      const body =
        "Please check in with me after my date. Open the private details and set a reminder: " +
        url;
      links.push({
        id: row.id,
        url,
        contact,
        href:
          (contact.startsWith("+")
            ? "sms:" + contact + "?body="
            : "mailto:" + contact + "?subject=My%20date&body=") +
          encodeURIComponent(body),
      });
    }
    return links;
  });
  return { links, expiresAt };
}
export async function reveal(token: string) {
  const tokenDigest = hash(z.string().length(43).parse(token));
  const row = await members().shareDateRecord.findFirstOrThrow({
    where: {
      tokenDigest,
      expiresAt: { gt: new Date() },
      revokedAt: null,
      matchIdRef: { state: "active" },
    },
    include: { matchIdRef: true },
  });
  const id = row.creatorId,
    target =
      id === row.matchIdRef.memberA
        ? row.matchIdRef.memberB
        : row.matchIdRef.memberA;
  if (!(await usable(id, target))) throw Error();
  const { name, time, venue, image } = decrypt<Snapshot>(
    tokenDigest,
    row.snapshot,
  );
  return { name, time, venue, image, expiresAt: row.expiresAt };
}
export const simulation = local;
