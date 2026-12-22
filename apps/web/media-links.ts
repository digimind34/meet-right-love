import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
export type MediaKind = "photo" | "attachment" | "voice" | "review";
const signature = (
  viewer: string,
  kind: MediaKind,
  id: string,
  expires: number,
) =>
  createHmac("sha256", process.env.CHAT_KEY!)
    .update(JSON.stringify(["media-v1", viewer, kind, id, expires]))
    .digest();
export function mediaUrl(viewer: string, kind: MediaKind, id: string) {
  const expires = (Math.floor(Date.now() / 60000) + 15) * 60;
  return (
    (kind === "review" ? "/api/admin" : "/api/member") +
    "?" +
    kind +
    "=" +
    id +
    "&exp=" +
    expires +
    "&sig=" +
    signature(viewer, kind, id, expires).toString("base64url")
  );
}
export function checkMedia(
  viewer: string,
  kind: MediaKind,
  p: URLSearchParams,
) {
  const id = z.uuid().parse(p.get(kind)),
    exp = z.coerce.number().int().positive().parse(p.get("exp"));
  const supplied = Buffer.from(
    z
      .string()
      .regex(/^[\w-]{43}$/)
      .parse(p.get("sig")),
    "base64url",
  );
  if (
    exp * 1000 <= Date.now() ||
    !timingSafeEqual(signature(viewer, kind, id, exp), supplied)
  )
    throw Error();
  return id;
}
export function photoLinks(viewer: string, ids: string[]) {
  return Object.fromEntries(
    ids.map((id) => [id, mediaUrl(viewer, "photo", id)]),
  );
}
export async function imageResponse(bytes: Uint8Array, p: URLSearchParams) {
  const width = z.enum(["160", "320", "480", "640"]).parse(p.get("w") || "640");
  const sharp = (await import("sharp")).default;
  const data = await sharp(bytes)
    .resize({ width: Number(width), withoutEnlargement: true })
    .webp({ quality: 80 })
    .toBuffer();
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": "image/webp",
      "Cache-Control": "private,no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
