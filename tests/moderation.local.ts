// Synthetic solid-colour images only. Local Postgres with provider HTTP calls stubbed.
import { strict as assert } from "node:assert";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { readFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { db } from "@mrl/db";
import { members } from "../apps/web/member";
import { upload } from "../apps/web/moderation";
async function test() {
  const url =
    process.env.GITHUB_ACTIONS === "true"
      ? "postgresql://postgres:local_ci@127.0.0.1:5432/postgres"
      : "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
  if (process.env.DATABASE_URL !== url) throw Error("Local DB only");
  const dir = await mkdtemp(tmpdir() + "/mrl-");
  Object.assign(process.env, {
    MEMBER_DATABASE_URL: url,
    LOCAL_SIMULATION: "1",
    SUPABASE_URL: "http://127.0.0.1:54321",
    DEV_MEDIA_DIR: dir,
    HIVE_TOKEN: "test",
    SAFETY_SCREEN_TOKEN: "test",
    SAFETY_SCREEN_URL: "https://stub.invalid/check",
  });
  let mode = "clear";
  global.fetch = async (url) =>
    String(url).includes("stub.invalid")
      ? Response.json({
          csam: mode === "match" ? "match" : "clear",
          ocr: "clear",
        })
      : Response.json({
          status: [
            {
              response: {
                output: [
                  {
                    classes: [
                      {
                        class: "yes_realistic_nsfw",
                        score: mode === "review" ? 0.9 : 0.01,
                      },
                    ],
                  },
                ],
              },
            },
          ],
        });
  const a = await db.user.create({ data: { authId: randomUUID() } }),
    b = await db.user.create({ data: { authId: randomUUID() } });
  async function sample() {
    const bytes = await sharp({
      create: {
        width: 800,
        height: 900,
        channels: 3,
        background: "#" + randomUUID().slice(0, 6),
      },
    })
      .withExif({ IFD0: { Artist: "Test metadata" } })
      .jpeg()
      .toBuffer();
    const form = new FormData();
    form.set("photo", new File([new Uint8Array(bytes)], "synthetic.jpg"));
    form.set("blur", "yes");
    form.set("zoom", ".4");
    return form;
  }
  const shared = await sample();
  const clean = await upload(a.id, shared);
  assert.ok("id" in clean);
  const m = members();
  const row = await m.media.findUniqueOrThrow({ where: { id: clean.id } });
  const meta = await sharp(
    await readFile(dir + "/" + row.objectKey),
  ).metadata();
  assert.equal(meta.exif, undefined);
  assert.equal(meta.width, 640);
  assert.equal(meta.height, 800);
  assert.ok((await upload(b.id, shared)).error);
  assert.ok(
    await m.moderationReview.findFirst({
      where: {
        decision: "review",
        reason: "reused",
        mediaIdRef: { ownerId: b.id },
      },
    }),
  );
  mode = "review";
  assert.ok((await upload(a.id, await sample())).error);
  mode = "match";
  assert.ok((await upload(b.id, await sample())).error);
  assert.equal(
    (await db.user.findUniqueOrThrow({ where: { id: b.id } })).status,
    "suspended",
  );
  const outbox = await m.outbox.findFirstOrThrow({
    where: { dedup: { startsWith: "safety:" + b.id } },
  });
  // Prevent a synthetic incident ever entering an operational queue.
  await m.outbox.update({
    where: { id: outbox.id },
    data: { deliveredAt: new Date() },
  });
  console.log(
    "PASS: crop/blur, EXIF removal, duplicate hold, explicit-content hold, synthetic safety suspension and outbox",
  );
}
test().finally(async () => {
  await db.$disconnect();
  await members().$disconnect();
});
