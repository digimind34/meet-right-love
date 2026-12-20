import { db } from "@mrl/db";
import { z } from "zod";
import {
  randomUUID,
  createCipheriv,
  createDecipheriv,
  randomBytes,
} from "node:crypto";
import { form, empty, safeText } from "@mrl/shared/profile";
import {
  current,
  privacy,
  members,
  local,
  details,
  eligible,
  include,
} from "../../../member";
import {
  verify,
  valid,
  redeem,
  credential,
  refreshVouches,
} from "../../../verification";
import { upload, object } from "../../../moderation";
import { limit, origin } from "../../../lib";
const reply = (data: unknown, status = 200) =>
  Response.json(status === 503 ? {} : data, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      ...(status === 503 ? { "Retry-After": "5" } : {}),
    },
  });
const closed = () =>
  reply({ error: "We couldn't complete that safely. Please try again." }, 503);
export async function GET(req: Request) {
  try {
    const user = await current(),
      id = user.id,
      m = members();
    const photo = new URL(req.url).searchParams.get("photo");
    if (photo) {
      const media = await m.media.findFirstOrThrow({
        where: {
          id: z.uuid().parse(photo),
          purpose: "profile",
          state: "approved",
        },
      });
      if (
        media.ownerId !== id &&
        !(await eligible(id, media.ownerId)).some((p) =>
          details(p).photos.includes(photo),
        )
      )
        throw Error();
      return new Response(new Uint8Array(await object(media.objectKey)), {
        headers: {
          "Content-Type": "image/jpeg",
          "Cache-Control": "private,no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
    const p = await m.profile.findUnique({ where: { userId: id }, include });
    await refreshVouches(id);
    const proofs = await m.verification.findMany({
      where: { userId: id, ...valid() },
      select: { badge: true },
    });
    const result = await privacy(id, { op: "screen", text: "" });
    if (!result.ok) throw Error();
    return reply({
      active: user.status === "active",
      local: local(),
      badges: proofs.map((v) => v.badge).filter(Boolean),
      configured: result.configured,
      draft: p
        ? {
            ...details(p),
            orientation: (p.preferences as { orientation: string }).orientation,
            dob: user.dob?.toISOString().slice(0, 10),
            hide: user.hideChurch,
          }
        : { ...empty, hide: user.hideChurch },
    });
  } catch {
    return closed();
  }
}
async function save(id: string, raw: unknown) {
  const parsed = form.safeParse(raw);
  if (!parsed.success)
    return reply(
      {
        error: "Check your age, photos, denomination, intentions and prompts.",
      },
      400,
    );
  const data = parsed.data,
    m = members();
  const user = await db.user.findUniqueOrThrow({ where: { id } });
  if (user.dob && user.dob.toISOString().slice(0, 10) !== data.dob)
    throw Error();
  const count = await m.media.count({
    where: {
      ownerId: id,
      id: { in: data.photos },
      state: "approved",
      purpose: "profile",
    },
  });
  if (count !== data.photos.length) throw Error();
  const text = [data.name, ...data.prompts.map((p) => p.answer)].join(" ");
  const check = await privacy(id, { op: "screen", name: data.church, text });
  if (!check.ok)
    return reply(
      { error: "Remove congregation details from your public profile." },
      400,
    );
  const version = randomUUID();
  await db.user.update({
    where: { id, status: { in: ["onboarding", "active"] } },
    data: { status: "onboarding", consentVersion: version },
  });
  if (!(await privacy(id, { op: "save", name: data.church, text })).ok)
    throw Error();
  await m.$transaction(async (tx) => {
    const denomination = await tx.denomination.upsert({
      where: { slug: data.denomination },
      create: { slug: data.denomination },
      update: {},
    });
    const values = {
      displayName: data.name,
      gender: data.gender,
      preferences: { orientation: data.orientation },
      denominationId: denomination.id,
      prompts: data.prompts,
      city: data.city,
      publishedAt: new Date(),
    };
    const { id: profileId } = await tx.profile.upsert({
      where: { userId: id },
      create: { userId: id, ...values },
      update: values,
    });
    await tx.profileIntent.deleteMany({ where: { profileId } });
    await tx.profileInterest.deleteMany({ where: { profileId } });
    await tx.photo.deleteMany({ where: { profileId } });
    for (const slug of new Set(data.intents)) {
      const item = await tx.intent.upsert({
        where: { slug },
        create: { slug },
        update: {},
      });
      await tx.profileIntent.create({ data: { profileId, intentId: item.id } });
    }
    for (const slug of new Set(data.interests)) {
      const item = await tx.interest.upsert({
        where: { slug },
        create: { slug },
        update: {},
      });
      await tx.profileInterest.create({
        data: { profileId, interestId: item.id },
      });
    }
    await tx.photo.createMany({
      data: data.photos.map((mediaId, position) => ({
        mediaId,
        position,
        profileId,
      })),
    });
  });
  await db.user.update({
    where: { id, status: "onboarding", consentVersion: version },
    data: {
      status: "active",
      dob: new Date(data.dob),
      hideChurch: data.hide,
      consentVersion: randomUUID(),
    },
  });
  return reply({ ok: true });
}
export async function POST(req: Request) {
  try {
    if (req.headers.get("origin") !== origin()) return reply({}, 403);
    const user = await current(),
      id = user.id,
      m = members();
    if (req.headers.get("content-type")?.startsWith("multipart/form-data")) {
      if (
        Number(req.headers.get("content-length")) > 4000000 ||
        !(await limit("photo", id))
      )
        return reply({ error: "Photo limit reached. Try later." }, 429);
      return reply(
        await upload(id, (await req.formData()) as unknown as FormData),
      );
    }
    if (!req.headers.get("content-type")?.startsWith("application/json"))
      throw Error();
    const { op, data } = await req.json();
    if (op === "save") {
      if (!(await limit("save", id)))
        return reply({ error: "Please wait before editing again." }, 429);
      if (data?.church !== undefined && !(await limit("affiliation", id)))
        throw Error();
      return await save(id, data);
    }
    if (op === "privacy") {
      const hide = z.boolean().parse(data.hide);
      if (data.remove === true) {
        if (!(await privacy(id, { op: "save", text: "", name: "" })).ok)
          throw Error();
      }
      await db.user.update({
        where: { id },
        data: { hideChurch: hide, consentVersion: randomUUID() },
      });
      return reply({ ok: true });
    }
    if (op === "report" || op === "block") {
      const targetId = z.uuid().parse(data.target);
      if (targetId === id) throw Error();
      if (op === "report")
        await m.report.create({
          data: {
            reporterId: id,
            subjectId: targetId,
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
              .parse(data.reason),
          },
        });
      else
        await m.block.upsert({
          where: { actorId_targetId: { actorId: id, targetId } },
          create: { actorId: id, targetId },
          update: {},
        });
      return reply({ ok: true });
    }
    if (user.status !== "active")
      return reply({ error: "Complete your profile before discovery." }, 403);
    if (op === "verify" || op === "redeem") {
      if (!(await limit(op, id))) throw Error();
      if (op === "verify")
        return reply(await verify(id, z.enum(["selfie", "id"]).parse(data)));
      await redeem(id, z.string().max(300).parse(data));
      return reply({ ok: true });
    }
    if (op === "invite") return reply({ code: credential("invite", id) });
    if (op === "demo" && local()) return reply({ code: credential("partner") });
    if (op === "browse") {
      const profiles = await eligible(id);
      const cards = await Promise.all(
        profiles.map(async (p) => {
          const target = p.userId;
          await refreshVouches(target);
          const badges = await m.verification.findMany({
            where: { userId: target, ...valid() },
            select: { badge: true },
          });
          const [memberA, memberB] = [id, target].sort();
          const match = await m.match.findUnique({
            where: { memberA_memberB: { memberA, memberB } },
          });
          const liked = await m.like.findFirst({
            where: { actorId: id, targetId: target, decision: "like" },
          });
          return {
            ...details(p),
            id: target,
            badges: badges.map((b) => b.badge).filter(Boolean),
            matched: match?.state === "active",
            liked: !!liked,
          };
        }),
      );
      return reply({ cards });
    }
    const targetId = z.uuid().parse(data.target);
    if (!(await eligible(id, targetId)).length) throw Error();
    const [memberA, memberB] = [id, targetId].sort(),
      pair = { memberA, memberB };
    if (op === "like") {
      return reply(
        await m.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${memberA + memberB}))`;
          await tx.like.upsert({
            where: { actorId_targetId: { actorId: id, targetId } },
            create: { actorId: id, targetId, decision: "like" },
            update: { decision: "like" },
          });
          if (
            !(await tx.like.findFirst({
              where: { actorId: targetId, targetId: id, decision: "like" },
            }))
          )
            return { matched: false };
          const match = await tx.match.upsert({
            where: { memberA_memberB: pair },
            create: pair,
            update: {},
          });
          await tx.conversation.upsert({
            where: { matchId: match.id },
            create: { matchId: match.id },
            update: {},
          });
          return { matched: true };
        }),
      );
    }
    if (op === "chat") {
      const match = await m.match.findFirstOrThrow({
        where: { ...pair, state: "active" },
      });
      const c = await m.conversation.findUniqueOrThrow({
        where: { matchId: match.id },
      });
      const key = Buffer.from(process.env.CHAT_KEY!, "hex");
      if (data.message) {
        const text = safeText.parse(data.message);
        if (!(await privacy(id, { op: "screen", text })).ok) throw Error();
        const iv = randomBytes(12),
          aes = createCipheriv("aes-256-gcm", key, iv);
        aes.setAAD(Buffer.from(c.id));
        const ciphertext = Buffer.concat([
          iv,
          aes.update(text),
          aes.final(),
          aes.getAuthTag(),
        ]);
        await m.message.create({
          data: {
            conversationId: c.id,
            senderId: id,
            clientId: randomUUID(),
            ciphertext,
            moderation: "text",
          },
        });
      }
      const rows = await m.message.findMany({
        where: { conversationId: c.id, moderation: "text" },
        orderBy: { createdAt: "desc" },
        take: 30,
      });
      return reply({
        messages: rows.reverse().map((row) => {
          const bytes = Buffer.from(row.ciphertext!),
            aes = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12));
          aes.setAAD(Buffer.from(c.id));
          aes.setAuthTag(bytes.subarray(-16));
          return {
            mine: row.senderId === id,
            text: Buffer.concat([
              aes.update(bytes.subarray(12, -16)),
              aes.final(),
            ]).toString(),
          };
        }),
      });
    }
    throw Error();
  } catch {
    return closed();
  }
}
