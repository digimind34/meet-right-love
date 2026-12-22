import {
  checkMedia,
  imageResponse,
  photoLinks,
  mediaUrl,
} from "../../../media-links";
import { chatVoice } from "../../../social";
import { assess, device, record, restrict } from "../../../trust";
import { scam } from "../../../risk";
import { social, chatImage } from "../../../social";
import { endPair } from "../../../comms";
import { db } from "@mrl/db";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { form, empty } from "@mrl/shared/profile";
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
import {
  configuredPoolCapacity,
  createRequestGate,
  poolSaturatedResponse,
} from "@mrl/shared/backpressure";
const reply = (data: unknown, status = 200) =>
  Response.json(status === 503 ? {} : data, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      ...(status === 503 ? { "Retry-After": "5" } : {}),
    },
  });
const closed = () => poolSaturatedResponse();
const requestGate = createRequestGate(
  configuredPoolCapacity([
    process.env.DATABASE_URL,
    process.env.MEMBER_DATABASE_URL,
  ]),
);
async function get(req: Request) {
  try {
    const user = await current(),
      id = user.id,
      m = members();
    const params = new URL(req.url).searchParams;
    if (params.has("voice"))
      return await chatVoice(id, checkMedia(id, "voice", params));
    if (params.has("attachment"))
      return await imageResponse(
        await chatImage(id, checkMedia(id, "attachment", params)),
        params,
      );
    if (params.has("photo")) {
      const photo = checkMedia(id, "photo", params);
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
      return await imageResponse(await object(media.objectKey), params);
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
      active: ["active", "shadow"].includes(user.status),
      local: local(),
      badges: proofs.map((v) => v.badge).filter(Boolean),
      configured: result.configured,
      photoLinks: photoLinks(id, p ? details(p).photos : []),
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
  if (!z.object({ acceptTerms: z.literal(true) }).safeParse(raw).success)
    return reply({ error: "Accept the terms before saving." }, 400);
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
  if (!user.dob) await record(id, "consent", "adult profile and terms v1");
  return reply({ ok: true });
}
async function post(req: Request) {
  try {
    if (req.headers.get("origin") !== origin()) return reply({}, 403);
    const user = await current(),
      id = user.id;
    if (
      user.status === "shadow" &&
      req.headers.get("content-type")?.startsWith("multipart")
    )
      return reply({}, 403);
    if (req.headers.get("content-type")?.startsWith("multipart/form-data")) {
      if (
        Number(req.headers.get("content-length")) > 4000000 ||
        !(await limit("photo", id))
      )
        return reply({ error: "Photo limit reached. Try later." }, 429);
      const uploaded = await upload(
        id,
        (await req.formData()) as unknown as FormData,
      );
      return reply(
        "id" in uploaded
          ? { ...uploaded, url: mediaUrl(id, "photo", uploaded.id) }
          : uploaded,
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
      await device(id);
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
      if (op === "report" && !(await limit("report", id)))
        return reply({}, 429);
      const target = z.uuid().parse(data.target);
      if (id === target) throw Error();
      const result = await endPair(id, target, op, data.reason);
      if (op === "report") await assess(target);
      return reply(result);
    }
    if (user.status === "shadow") {
      if (op === "like" || op === "pass") return reply({ matched: false });
      if (op === "inbox") return reply({ cards: [], notifications: [] });
      if (op !== "browse" && op !== "settings")
        return reply({ error: "Unavailable." }, 403);
    }
    if (!["active", "shadow"].includes(user.status))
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

    if (
      (op === "chat" || op === "request") &&
      typeof data?.message === "string"
    ) {
      const target = z.uuid().parse(data.target);
      const recent = await members().message.count({
        where: {
          senderId: id,
          createdAt: { gte: new Date(Date.now() - 60000) },
        },
      });
      if (recent >= 20) return reply({ error: "Slow down." }, 429);
      const hit = scam(
        data.message.slice(0, 300),
        recent >= 2 || op === "request" || /https?:/i.test(data.message),
      );
      if (hit) {
        await record(id, "scam", hit);
        if (
          (await members().safetyEvent.count({
            where: {
              subject: id,
              kind: "scam",
              createdAt: { gte: new Date(Date.now() - 600000) },
            },
          })) >= 3
        )
          await restrict(id, "shadow", "Repeated unsafe requests");
        return reply({
          error: "Keep conversations here and avoid requests for money.",
        });
      }
      if (target === id) throw Error();
    }
    const result = await social(id, op, data);
    return reply(
      result,
      "limited" in result ? 429 : "gone" in result ? 403 : 200,
    );
  } catch (e) {
    if (e instanceof z.ZodError)
      return reply({ error: "Check the information entered." }, 400);
    return closed();
  }
}

export function GET(req: Request) {
  return requestGate(() => get(req));
}

export function POST(req: Request) {
  return requestGate(() => post(req));
}
