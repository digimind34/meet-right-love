import { mediaUrl } from "./media-links";
import { rights } from "./entitlements";
import { openers } from "./openers";
import { client } from "./lib";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { members, privacy, eligible, details } from "./member";
import { feed, cards } from "./feed";
import {
  settings,
  encrypt,
  decrypt,
  denied,
  pair,
  key,
  notify,
  call,
  lock,
  share,
  endPair,
  usable,
  type Tx,
} from "./comms";
import { safeText } from "@mrl/shared/profile";
import { limit } from "./lib";
import { object } from "./moderation";

type Body = { text?: string; voice?: string; image?: string; opener?: number };
const schema = z.object({
  target: z.uuid(),
  message: safeText.optional(),
  voice: z.string().max(700000).optional(),
  image: z.uuid().optional(),
  opener: z.number().int().min(0).max(2).optional(),
  action: z.enum(["invite", "accept", "end", "join"]).optional(),
  clientId: z.uuid().optional(),
});
export const generic = "You have an update on Meet Right Love.";
export async function signal(
  id: string,
  target: string,
  kind: string,
  payload: Prisma.InputJsonValue,
) {
  return members().interaction.upsert({
    where: key(id, target, kind),
    create: { actorId: id, targetId: target, kind, payload },
    update: { payload },
  });
}
async function decide(id: string, target: string, op: string) {
  const m = members(),
    premium = (await rights(id)).unlimited;
  return m.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"votes:" + id}))`;
      const p = await lock(tx, id, target);
      if (await denied(tx, id, target)) throw Error();
      const where = { actorId_targetId: { actorId: id, targetId: target } };
      const prev = await tx.like.findUnique({ where });
      const matched = await tx.match.findUnique({
        where: { memberA_memberB: p },
      });
      if (matched) return { matched: matched.state === "active" };
      if (prev && prev.decision !== "rewound")
        return { matched: false, seen: true };
      const decision = op === "pass" ? "pass" : "like";
      const [counts] = await tx.$queryRaw<
        { day: number; minute: number }[]
      >`SELECT count(*) FILTER(WHERE decision='like' AND "createdAt">=date_trunc('day',now() AT TIME ZONE 'America/Toronto') AT TIME ZONE 'America/Toronto' AT TIME ZONE 'UTC')::int AS day,count(*) FILTER(WHERE "createdAt">now() AT TIME ZONE 'UTC'-interval '1 minute')::int AS minute FROM "Like" WHERE "actorId"=${id}::uuid AND "createdAt">=least(date_trunc('day',now() AT TIME ZONE 'America/Toronto') AT TIME ZONE 'America/Toronto' AT TIME ZONE 'UTC',now() AT TIME ZONE 'UTC'-interval '1 minute')`;
      if (counts.minute >= 30)
        return { error: "Slow down and try again in a minute.", limited: true };
      if (!premium && decision === "like" && counts.day >= 25)
        return {
          error: "You’ve used today’s 25 likes. Try again tomorrow.",
          limited: true,
        };
      await tx.like.upsert({
        where,
        create: { actorId: id, targetId: target, decision },
        update: { decision, createdAt: new Date() },
      });
      if (
        decision === "pass" ||
        !(await tx.like.findFirst({
          where: { actorId: target, targetId: id, decision: "like" },
        }))
      )
        return { matched: false };
      const match = await tx.match.create({ data: p });
      await tx.conversation.create({ data: { matchId: match.id } });
      await notify(tx, target, "match", id, "match:" + match.id + target);
      await notify(tx, id, "match", target, "match:" + match.id + id);
      return { matched: true };
    },
    { timeout: 10000 },
  );
}
async function chat(
  tx: Tx,
  id: string,
  target: string,
  cid: string,
  body: Body,
  clientId: string,
  receipts: boolean,
) {
  if (await denied(tx, id, target)) throw Error();
  if (body.text || body.image || body.voice) {
    if (body.image)
      await tx.media.findFirstOrThrow({
        where: {
          id: body.image,
          ownerId: id,
          purpose: "chat",
          state: "approved",
        },
      });
    if (
      body.voice &&
      !/^data:audio\/(webm|mp4|ogg)(;codecs=opus)?;base64,(GkXf|AAAA|T2dn)[A-Za-z0-9+/=]+$/.test(
        body.voice,
      )
    )
      throw Error();
    const ciphertext = encrypt(cid, body);
    const kind =
      body.opener !== undefined
        ? "opener-" + body.opener
        : body.image
          ? "image"
          : body.voice
            ? "voice"
            : "chat";
    const row = await tx.message.upsert({
      where: { senderId_clientId: { senderId: id, clientId } },
      create: {
        conversationId: cid,
        senderId: id,
        ciphertext,
        clientId,
        moderation: kind,
        mediaId: body.image,
      },
      update: {},
    });
    if (row.conversationId !== cid) throw Error();
    const opening = await tx.message.findFirst({
      where: {
        conversationId: cid,
        senderId: target,
        moderation: { startsWith: "opener-" },
        createdAt: { lt: row.createdAt },
      },
      orderBy: { createdAt: "desc" },
    });
    if (opening)
      await tx.interaction.upsert({
        where: key(target, id, "reply:" + opening.id),
        create: {
          actorId: target,
          targetId: id,
          kind: "reply:" + opening.id,
          payload: { variant: opening.moderation, replied: true },
        },
        update: {},
      });
    await notify(tx, target, "message", id, "message:" + row.id);
  }
  const updated = await tx.message.updateMany({
    where: { conversationId: cid, senderId: target, readAt: null },
    data: { readAt: new Date() },
  });
  if (updated.count) await notify(tx, target, "signal", id, "read:" + cid + id);
  const rows = await tx.message.findMany({
    where: { conversationId: cid },
    orderBy: { createdAt: "desc" },
    take: 30,
  });
  const typing = await tx.interaction.findFirst({
    where: {
      actorId: target,
      targetId: id,
      kind: "typing",
      updatedAt: { gt: new Date(Date.now() - 4000) },
    },
  });
  const activeCall = await tx.call.findFirst({
    where: { conversationId: cid, endedAt: null },
  });
  return {
    typing: !!typing,
    call: activeCall
      ? { state: activeCall.state, mine: activeCall.initiatorId === id }
      : null,
    messages: rows.reverse().map((row) => {
      const value = decrypt<Body | string>(cid, row.ciphertext!);
      return {
        ...(typeof value === "string"
          ? { text: value }
          : {
              ...value,
              imageUrl: value.image
                ? mediaUrl(id, "attachment", value.image)
                : undefined,
              voice: value.voice ? mediaUrl(id, "voice", row.id) : undefined,
            }),
        id: row.id,
        mine: row.senderId === id,
        read: receipts && row.senderId === id && !!row.readAt,
      };
    }),
  };
}
export async function social(id: string, op: string, raw: unknown) {
  const m = members();
  if (op === "browse") return feed(id, raw);
  if (op === "settings") {
    if (raw) {
      const prefs = z
        .object({
          match: z.boolean(),
          message: z.boolean(),
          call: z.boolean(),
          request: z.boolean(),
          push: z.boolean(),
          digest: z.boolean(),
          receipts: z.boolean(),
        })
        .parse(raw);
      const email = prefs.digest
        ? (await (await client(true)).auth.getUser()).data.user
        : undefined;
      if (prefs.digest && (!email?.email_confirmed_at || !email.email))
        return { error: "Confirm your email before enabling digests." };
      await m.$transaction(async (tx) => {
        await tx.device.updateMany({
          where: { userId: id, platform: "email", revokedAt: null },
          data: { revokedAt: new Date() },
        });
        if (email?.email)
          await tx.device.create({
            data: {
              userId: id,
              platform: "email",
              token: encrypt(id, email.email),
              preferences: {},
            },
          });
      });
      await signal(id, id, "settings", prefs);
    }
    return {
      settings: await settings(id),
      paid: (await rights(id)).rewind,
      features: await rights(id),
    };
  }
  if (op === "device") {
    const token = z
      .string()
      .regex(/^(Expo(nent)?PushToken)\[[\w-]+\]$/)
      .parse(raw);
    await m.device.create({
      data: {
        userId: id,
        platform: "expo",
        token: encrypt(id, token),
        preferences: {},
      },
    });
    return { ok: true };
  }
  if (op === "incoming") {
    if (!(await rights(id)).incoming) return { error: "Plus is required." };
    const likes = await m.like.findMany({
      where: { targetId: id, decision: "like" },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    const seen = await m.like.findMany({
      where: { actorId: id, decision: { not: "rewound" } },
    });
    const matched = await m.match.findMany({
      where: { OR: [{ memberA: id }, { memberB: id }] },
    });
    const skip = new Set([
      ...seen.map((x) => x.targetId),
      ...matched.flatMap((x) => [x.memberA, x.memberB]),
    ]);
    return {
      cards: await cards(
        id,
        likes.map((x) => x.actorId).filter((t) => !skip.has(t)),
      ),
    };
  }
  if (op === "inbox") {
    const matches = await m.match.findMany({
      where: { state: "active", OR: [{ memberA: id }, { memberB: id }] },
      orderBy: { createdAt: "desc" },
      take: 25,
    });
    const requests = await m.interaction.findMany({
      where: { targetId: id, kind: "request" },
      take: 25,
    });
    const targets = matches.map((p) =>
      p.memberA === id ? p.memberB : p.memberA,
    );
    const profiles = await cards(id, [
      ...new Set([...targets, ...requests.map((r) => r.actorId)]),
    ]);
    const notifications = await m.notification.findMany({
      where: {
        userId: id,
        state: "unread",
        resource: { in: profiles.map((p) => p.id) },
      },
      take: 50,
    });
    return {
      cards: profiles.map((p) => {
        const r = requests.find((x) => x.actorId === p.id);
        return {
          ...p,
          matched: targets.includes(p.id),
          unread: notifications.filter((n) => n.resource === p.id).length,
          request:
            r && !targets.includes(p.id)
              ? decrypt<string>(
                  p.id + id,
                  Buffer.from(
                    String((r.payload as { body: string }).body),
                    "base64",
                  ),
                )
              : undefined,
        };
      }),
      notifications: notifications.map((n) => ({
        type: n.type,
        time: n.createdAt,
      })),
    };
  }
  if (op === "rewind") {
    if (!(await rights(id)).rewind)
      return { error: "Rewind requires a subscription." };
    const last = await m.like.findFirst({
      where: { actorId: id, decision: "pass" },
      orderBy: { createdAt: "desc" },
    });
    if (!last || !(await usable(id, last.targetId)))
      return { error: "No eligible pass to rewind." };
    await m.like.update({
      where: { id: last.id },
      data: { decision: "rewound" },
    });
    return { ok: true };
  }
  const data = schema.parse(raw),
    target = data.target;
  if (target === id) throw Error();
  if (op === "unmatch") return endPair(id, target, op);
  const other = (await eligible(id, target))[0];
  if (!other) return { error: "This connection is unavailable.", gone: true };
  if (op === "like" || op === "pass") return decide(id, target, op);
  const p = pair(id, target);
  if (op === "request") {
    if (!(await rights(id)).requests)
      return { error: "Message requests require a subscription." };
    if (
      !data.message ||
      !(await limit("request", id)) ||
      !(await privacy(id, { op: "screen", text: data.message })).ok ||
      (await m.match.findFirst({ where: p }))
    )
      throw Error();
    await m.$transaction(async (tx) => {
      await lock(tx, id, target);
      if (await denied(tx, id, target)) throw Error();
      await tx.interaction.create({
        data: {
          actorId: id,
          targetId: target,
          kind: "request",
          payload: {
            body: encrypt(id + target, data.message).toString("base64"),
          },
        },
      });
      await notify(tx, target, "request", id);
    });
    return { ok: true };
  }
  if (op === "acceptRequest" || op === "declineRequest") {
    return m.$transaction(async (tx) => {
      await lock(tx, id, target);
      if (await denied(tx, id, target)) throw Error();
      const row = await tx.interaction.update({
        where: key(target, id, "request"),
        data: { kind: op === "acceptRequest" ? "accepted" : "declined" },
      });
      if (op === "declineRequest") return { ok: true };
      const match = await tx.match.upsert({
        where: { memberA_memberB: p },
        create: p,
        update: {},
      });
      const c = await tx.conversation.upsert({
        where: { matchId: match.id },
        create: { matchId: match.id },
        update: {},
      });
      const text = decrypt<string>(
        target + id,
        Buffer.from((row.payload as { body: string }).body, "base64"),
      );
      await tx.message.create({
        data: {
          senderId: target,
          clientId: row.id,
          conversationId: c.id,
          moderation: "chat",
          ciphertext: encrypt(c.id, { text }),
        },
      });
      await notify(tx, target, "match", id);
      return { matched: true };
    });
  }
  const match = await m.match.findFirstOrThrow({
    where: { ...p, state: "active" },
  });
  const c = await m.conversation.findUniqueOrThrow({
    where: { matchId: match.id },
  });
  if (op === "call") return call(id, target, c.id, data.action ?? "join");
  if (op === "share") return share(id, target, match.id, raw);
  if (op === "revoke") {
    await m.shareDateRecord.updateMany({
      where: { creatorId: id, matchId: match.id },
      data: { revokedAt: new Date() },
    });
    return { ok: true };
  }
  if (op === "openers") {
    const prompts = details(other)
      .prompts.slice(0, 3)
      .map((p) => p.answer);
    const text = prompts.join(" ");
    if (!(await privacy(target, { op: "screen", text })).ok) throw Error();
    return openers(prompts);
  }
  if (op === "typing") {
    await signal(id, target, "typing", {});
    await notify(m, target, "signal", id, "typing:" + id + target);
    return { ok: true };
  }
  if (op === "chat") {
    if (
      data.message &&
      !(await privacy(id, { op: "screen", text: data.message })).ok
    )
      throw Error();
    const receipts =
      (await rights(id)).receipts &&
      (await settings(id)).receipts &&
      (await settings(target)).receipts;
    return m.$transaction(
      async (tx) => {
        await lock(tx, id, target);
        await tx.notification.updateMany({
          where: { userId: id, resource: target, state: "unread" },
          data: { state: "read" },
        });
        return chat(
          tx,
          id,
          target,
          c.id,
          {
            text: data.message,
            image: data.image,
            voice: data.voice,
            opener: data.opener,
          },
          data.clientId ?? randomUUID(),
          receipts,
        );
      },
      { timeout: 12000 },
    );
  }
  throw Error();
}
export async function chatImage(id: string, mediaId: string) {
  const m = members();
  const message = await m.message.findUniqueOrThrow({
    where: { mediaId },
    include: {
      mediaIdRef: true,
      conversationIdRef: { include: { matchIdRef: true } },
    },
  });
  const match = message.conversationIdRef.matchIdRef;
  if (
    ![match.memberA, match.memberB].includes(id) ||
    match.state !== "active" ||
    message.mediaIdRef?.state !== "approved" ||
    !(await usable(id, id === match.memberA ? match.memberB : match.memberA))
  )
    throw Error();
  return object(message.mediaIdRef.objectKey);
}
export async function chatVoice(id: string, messageId: string) {
  const msg = await members().message.findUniqueOrThrow({
    where: { id: messageId },
    include: { conversationIdRef: { include: { matchIdRef: true } } },
  });
  const pair = msg.conversationIdRef.matchIdRef;
  if (
    pair.state !== "active" ||
    ![pair.memberA, pair.memberB].includes(id) ||
    !(await usable(id, id === pair.memberA ? pair.memberB : pair.memberA))
  )
    throw Error();
  const { voice } = decrypt<Body>(msg.conversationId, msg.ciphertext!);
  const match = voice?.match(
    /^data:(audio\/(?:webm|mp4|ogg))(?:;codecs=opus)?;base64,(.+)$/,
  );
  if (!match) throw Error();
  return new Response(new Uint8Array(Buffer.from(match[2], "base64")), {
    headers: {
      "Content-Type": match[1],
      "Cache-Control": "private,no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
