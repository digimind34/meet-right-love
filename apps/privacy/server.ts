import { createServer } from "node:http";
import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { boundedPoolUrl } from "@mrl/shared/backpressure";
const db = new PrismaClient({
  datasourceUrl: boundedPoolUrl(process.env.DATABASE_URL!),
});
const master = Buffer.from(process.env.AFFILIATION_KEY!, "hex"),
  bridge = process.env.PRIVACY_BRIDGE!;
if (master.length !== 32 || !bridge)
  throw Error("Missing private configuration");
function seal(data: Buffer, key: Buffer, id: string) {
  const nonce = randomBytes(12),
    aes = createCipheriv("aes-256-gcm", key, nonce);
  aes.setAAD(Buffer.from(id));
  return Buffer.concat([
    nonce,
    aes.update(data),
    aes.final(),
    aes.getAuthTag(),
  ]);
}
function open(data: Buffer, key: Buffer, id: string) {
  const aes = createDecipheriv("aes-256-gcm", key, data.subarray(0, 12));
  aes.setAAD(Buffer.from(id));
  aes.setAuthTag(data.subarray(-16));
  return Buffer.concat([aes.update(data.subarray(12, -16)), aes.final()]);
}
const normalize = (x: string) =>
  x
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    let raw = "";
    req.setEncoding("utf8");
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 20000) throw Error();
    }
    const expected = createHmac("sha256", bridge).update(raw).digest();
    if (
      req.method !== "POST" ||
      !timingSafeEqual(
        expected,
        Buffer.from(String(req.headers["x-signature"]), "hex"),
      )
    )
      throw Error();
    const { id, at, op, name, targets, hide, text } = JSON.parse(raw);
    if (!id || !Number.isFinite(at) || Math.abs(Date.now() - at) > 10000)
      throw Error();
    if (op === "filter" && (!Array.isArray(targets) || targets.length > 50))
      throw Error();
    const rows = await db.churchAffiliation.findMany({
      where: {
        userId: {
          in: [
            id,
            ...(op === "filter"
              ? targets.map((p: { id: string }) => p.id)
              : []),
          ],
        },
      },
    });
    const byUser = new Map(rows.map((row) => [row.userId, row]));
    const read = async (userId: string) => {
      const row = byUser.get(userId);
      if (!row) return "";
      if (row.keyVersion !== 1) throw Error();
      const key = open(Buffer.from(row.wrappedKey), master, userId);
      return open(
        Buffer.concat([row.nonce, row.ciphertext]),
        key,
        userId,
      ).toString();
    };
    const mine = await read(id);
    if (op === "screen" || op === "save") {
      const value = name === undefined ? mine : normalize(name);
      if (name && value.length < 3) throw Error();
      if ([mine, value].some((v) => v && normalize(text).includes(v))) {
        res.end('{"ok":false}');
        return;
      }
      if (op === "save" && name !== undefined) {
        if (!value)
          await db.churchAffiliation.deleteMany({ where: { userId: id } });
        else {
          const key = randomBytes(32),
            encrypted = seal(Buffer.from(value), key, id);
          const data = {
            keyVersion: 1,
            nonce: encrypted.subarray(0, 12),
            ciphertext: encrypted.subarray(12),
            wrappedKey: seal(key, master, id),
          };
          await db.churchAffiliation.upsert({
            where: { userId: id },
            create: { userId: id, ...data },
            update: data,
          });
        }
      }
      res.end(JSON.stringify({ ok: true, configured: !!value }));
      return;
    }
    if (op !== "filter" || !Array.isArray(targets) || targets.length > 50)
      throw Error();
    const ids = [];
    for (const other of targets) {
      const theirs = await read(other.id);
      if (!mine || mine !== theirs || (!hide && !other.hideChurch))
        ids.push(other.id);
    }
    res.end(JSON.stringify({ ok: true, ids, checked: targets.length }));
  } catch {
    res.statusCode = 503;
    res.setHeader("Retry-After", "3");
    res.end("{}");
  }
}).listen(Number(process.env.LOCAL_PRIVACY_PORT || 4011), "127.0.0.1");
