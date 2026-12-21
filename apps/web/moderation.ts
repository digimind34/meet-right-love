import { sandbox } from "./sandbox";
import sharp from "sharp";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { AwsClient } from "aws4fetch";
import { db } from "@mrl/db";
import { members, local } from "./member";
export const hash = (b: Buffer | string) =>
  createHash("sha256").update(b).digest("hex");
export function hiveDecision(result: { class: string; score: number }[]) {
  if (
    !Array.isArray(result) ||
    !result.some(
      (c) => c.class === "yes_realistic_nsfw" && Number.isFinite(c.score),
    )
  )
    throw Error();
  if (
    result.some((c) => !Number.isFinite(c.score) || c.score < 0 || c.score > 1)
  )
    throw Error();
  return result.some(
    (c) =>
      /^yes_.*(nsfw|nudity|sexual_activity|explicit|sex_toy)/.test(c.class) &&
      c.score >= 0.35,
  )
    ? "review"
    : "approved";
}
async function screen(bytes: Buffer) {
  const { HIVE_TOKEN, SAFETY_SCREEN_URL, SAFETY_SCREEN_TOKEN } = process.env;
  if (
    !HIVE_TOKEN ||
    !SAFETY_SCREEN_TOKEN ||
    !SAFETY_SCREEN_URL?.startsWith("https://")
  )
    throw Error();
  const safety = await fetch(SAFETY_SCREEN_URL, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + SAFETY_SCREEN_TOKEN,
      "Content-Type": "image/jpeg",
    },
    body: new Uint8Array(bytes),
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  if (!safety.ok) throw Error();
  const verdict = await safety.json();
  if (verdict.csam === "match") return "blocked";
  if (verdict.csam !== "clear" || verdict.ocr !== "clear") throw Error();
  const data = new FormData();
  data.set(
    "media",
    new Blob([new Uint8Array(bytes)], { type: "image/jpeg" }),
    "image.jpg",
  );
  const res = await fetch("https://api.thehive.ai/api/v2/task/sync", {
    method: "POST",
    headers: { Authorization: "Token " + HIVE_TOKEN },
    body: data,
    signal: AbortSignal.timeout(10000),
    redirect: "error",
  });
  if (!res.ok) throw Error();
  return hiveDecision((await res.json()).status[0].response.output[0].classes);
}
const art = (color: string) =>
  `<svg width="720" height="900" xmlns="http://www.w3.org/2000/svg"><rect width="720" height="900" fill="#${color}"/><circle cx="490" cy="330" r="145" fill="#ffe6bb"/><path d="M0 700L220 360 590 900H0" fill="#417468"/><path d="M0 900L550 490 720 640V900" fill="#1a423b"/></svg>`;
export async function object(key: string, bytes?: Buffer) {
  if (sandbox() && /^sample-[a-f0-9]{6}$/.test(key))
    return sharp(Buffer.from(art(key.slice(7))))
      .jpeg()
      .toBuffer();
  if (!/^[a-f0-9-]{36}\.jpg$/.test(key)) throw Error();
  if (local()) {
    const dir = process.env.DEV_MEDIA_DIR!;
    if (bytes) {
      await mkdir(dir, { recursive: true });
      await writeFile(dir + "/" + key, bytes, { flag: "wx" });
      return bytes;
    }
    return readFile(dir + "/" + key);
  }
  const s3 = new AwsClient({
    accessKeyId: process.env.R2_KEY!,
    secretAccessKey: process.env.R2_SECRET!,
    service: "s3",
    region: "auto",
  });
  const r = await s3.fetch(
    "https://" +
      process.env.R2_ACCOUNT +
      ".r2.cloudflarestorage.com/mrl-media-approved/" +
      key,
    bytes
      ? {
          method: "PUT",
          body: new Uint8Array(bytes),
          headers: { "Content-Type": "image/jpeg" },
        }
      : {},
  );
  if (!r.ok) throw Error();
  return Buffer.from(await r.arrayBuffer());
}
export async function incident(id: string, digest: string) {
  await db.user.update({ where: { id }, data: { status: "suspended" } });
  const dedup = "safety:" + id + ":" + digest;
  await members().outbox.upsert({
    where: { dedup },
    update: {},
    create: {
      dedup,
      payload: {
        kind: "csam_specialist_review",
        userId: id,
        digest,
        priority: "urgent",
      },
    },
  });
}
export async function upload(id: string, f: FormData) {
  const m = members(),
    file = f.get("photo"),
    demo = f.get("demo");
  if (demo !== null && (demo !== "illustration" || file !== null || !local()))
    throw Error();
  let input: Buffer;
  const color = hash(id + randomUUID()).slice(0, 6);
  if (local() && demo === "illustration") {
    input = await sharp(
      Buffer.from(
        `<svg width="720" height="900" xmlns="http://www.w3.org/2000/svg"><rect width="720" height="900" fill="#${color}"/><circle cx="490" cy="330" r="145" fill="#ffe6bb"/><path d="M0 700L220 360 590 900H0" fill="#417468"/><path d="M0 900L550 490 720 640V900" fill="#1a423b"/></svg>`,
      ),
    )
      .jpeg()
      .toBuffer();
  } else {
    if (!(file instanceof File) || file.size > 3800000) throw Error();
    input = Buffer.from(await file.arrayBuffer());
    if (
      !(input[0] === 255 && input[1] === 216) &&
      !input.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))
    )
      throw Error();
  }
  const image = sharp(input, { limitInputPixels: 24000000 }).rotate();
  const source = await image
    .resize({
      width: 1800,
      height: 1800,
      fit: "inside",
      withoutEnlargement: true,
    })
    .jpeg({ quality: 92 })
    .toBuffer();
  const digest = hash(source);
  const { width, height } = await sharp(source).metadata();
  const fraction = (key: string) =>
    Math.min(1, Math.max(0, Number(f.get(key))));
  const w = Math.floor(Math.min(width, height * 0.8) / (1 + fraction("zoom"))),
    h = Math.floor(w * 1.25);
  if (w < 160) throw Error();
  const crop = sharp(source)
    .extract({
      width: w,
      height: h,
      left: Math.floor((width - w) * fraction("x")),
      top: Math.floor((height - h) * fraction("y")),
    })
    .resize(640, 800);
  const clear = await crop.jpeg().toBuffer();
  const final =
    f.get("blur") === "yes"
      ? await sharp(clear).blur(15).jpeg().toBuffer()
      : clear;
  let state = "approved";
  if (!local() || demo !== "illustration") {
    for (const bytes of [source, clear]) {
      const result = await screen(bytes);
      if (result === "blocked") {
        await incident(id, digest);
        return { error: "Account restricted for safety review." };
      }
      if (result === "review") state = "review";
    }
  }
  const key =
    sandbox() && demo === "illustration"
      ? "sample-" + color
      : randomUUID() + ".jpg";
  return m.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${digest}))`;
    const duplicate = await tx.media.findFirst({ where: { digest } });
    if (duplicate?.ownerId === id)
      return { error: "Choose a different photo." };
    if (duplicate) state = "review";
    await object(key, final);
    const row = await tx.media.create({
      data: {
        ownerId: id,
        purpose: f.get("purpose") === "chat" ? "chat" : "profile",
        digest,
        objectKey: key,
        state,
      },
    });
    await tx.moderationReview.create({
      data: {
        mediaId: row.id,
        decision: state,
        reason: duplicate
          ? "reused"
          : demo === "illustration"
            ? "local-illustration"
            : "screen",
      },
    });
    return state === "approved"
      ? { id: row.id }
      : { error: "This photo needs review. Choose another." };
  });
}
export async function removeObject(key: string) {
  if (/^sample-[a-f0-9]{6}$/.test(key)) return;
  if (!/^[0-9a-f-]{36}\.jpg$/.test(key)) throw Error();
  if (local() && !sandbox()) {
    const { rm } = await import("node:fs/promises");
    await rm(process.env.DEV_MEDIA_DIR! + "/" + key, { force: true });
    return;
  }
  const s3 = new AwsClient({
    accessKeyId: process.env.R2_KEY!,
    secretAccessKey: process.env.R2_SECRET!,
    service: "s3",
    region: "auto",
  });
  const r = await s3.fetch(
    "https://" +
      process.env.R2_ACCOUNT +
      ".r2.cloudflarestorage.com/mrl-media-approved/" +
      key,
    { method: "DELETE" },
  );
  if (!r.ok && r.status !== 404) throw Error();
}
