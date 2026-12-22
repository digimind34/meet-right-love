import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { PrismaClient } from "@prisma/client";
import { createHmac, randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { parseEnv } from "node:util";
import { readFileSync } from "node:fs";
import Stripe from "stripe";
const credentials = parseEnv(readFileSync(".env.dev-isolated", "utf8"));
process.env.MEMBER_DATABASE_URL =
  "postgresql://mrl_member:" + credentials.member + "@127.0.0.1:54322/postgres";
process.env.DATABASE_URL =
  "postgresql://mrl_web:" + credentials.web + "@127.0.0.1:54322/postgres";
process.env.PRIVACY_BRIDGE = credentials.bridge;
process.env.PRIVACY_URL = "http://127.0.0.1:4011";
process.env.STRIPE_PRICE_PREMIUM = "price_fixture";
const base = "http://127.0.0.1:3012",
  url = "http://127.0.0.1:54321";
const db = new PrismaClient({
  datasourceUrl: "postgresql://postgres:postgres@127.0.0.1:54322/postgres",
});
const staff = "f8b0ced6-9622-4621-97ec-365fb4fe6f06";
const admin = createClient(url, process.env.LOCAL_SERVICE_ROLE!).auth.admin;
const anon = parseEnv(
  readFileSync("apps/web/.env.local", "utf8"),
).SUPABASE_KEY!;
function totp(secret: string) {
  const bits = [...secret.replace(/=+$/, "")]
    .map((c) =>
      "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
        .indexOf(c)
        .toString(2)
        .padStart(5, "0"),
    )
    .join("");
  const key = Buffer.from(bits.match(/.{8}/g)!.map((x) => parseInt(x, 2)));
  const n = Buffer.alloc(8);
  n.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const bytes = createHmac("sha1", key).update(n).digest();
  return String(
    (bytes.readUInt32BE(bytes[19] & 15) & 0x7fffffff) % 1000000,
  ).padStart(6, "0");
}
async function main() {
  const ids: string[] = [],
    accounts: string[] = [];
  try {
    const jar = new Map<string, string>();
    const auth = createServerClient(url, anon, {
      cookies: {
        getAll: () => Array.from(jar, ([name, value]) => ({ name, value })),
        setAll: (items) => {
          for (const i of items) jar.set(i.name, i.value);
        },
      },
    });
    const api = async (data: object) =>
      fetch(base + "/api/admin", {
        method: "POST",
        headers: {
          Origin: base,
          Cookie: Array.from(jar, ([k, v]) => k + "=" + v).join("; "),
          "Content-Type": "application/json",
        },
        body: JSON.stringify(data),
      });
    const email = randomUUID() + "@example.test",
      password = randomUUID() + "Aa!";
    const r = await admin.createUser({
      id: staff,
      email,
      password,
      email_confirm: true,
      phone: "1416555" + String(Math.floor(1000 + Math.random() * 8999)),
      phone_confirm: true,
    });
    if (!r.data.user) throw Error("Local staff setup failed");
    accounts.push(r.data.user.id);
    assert.equal(r.data.user.id, staff);
    for (const authId of [
      staff,
      ...Array.from({ length: 4 }, () => randomUUID()),
    ]) {
      const row = await db.user.create({ data: { authId, status: "active" } });
      ids.push(row.id);
    }
    const target = ids[1];
    assert(!(await auth.auth.signInWithPassword({ email, password })).error);
    assert.equal((await api({ op: "queue" })).status, 403);
    const { data } = await auth.auth.mfa.enroll({ factorType: "totp" });
    if (!data) throw Error("MFA enrollment unavailable");
    assert(
      !(
        await auth.auth.mfa.challengeAndVerify({
          factorId: data.id,
          code: totp(data.totp.secret),
        })
      ).error,
    );
    const queue = await api({ op: "queue" });
    assert.equal(queue.status, 200, "MFA staff access");
    const lookup = async () => {
      const x = await api({ op: "lookup", target });
      assert.equal(x.status, 200, "lookup");
      return (await x.json()).risk;
    };
    const before = await lookup();
    const [memberA, memberB] = [target, ids[2]].sort();
    const pair = await db.match.create({ data: { memberA, memberB } });
    const conv = await db.conversation.create({ data: { matchId: pair.id } });
    await db.message.create({
      data: {
        conversationId: conv.id,
        senderId: target,
        clientId: randomUUID(),
        moderation: "chat",
      },
    });
    assert.equal((await lookup()).points, before.points);
    await db.safetyEvent.createMany({
      data: [
        { subject: target, kind: "scam", detail: "payment" },
        { subject: target, kind: "device", detail: pair.id },
        { subject: ids[2], kind: "device", detail: pair.id },
      ],
    });
    const report = await db.report.create({
      data: {
        subjectId: target,
        reporterId: ids[2],
        state: "open",
        evidence: "Scam",
        severity: 2,
      },
    });
    const after = await lookup();
    assert(
      after.points > before.points &&
        after.scams === 1 &&
        after.devices === 1 &&
        after.reports === 1,
    );
    assert(
      (await (await api({ op: "queue" })).json()).reports.some(
        (x: { id: string }) => x.id === report.id,
      ),
    );
    for (const [op, status] of [
      ["ban", "banned"],
      ["unban", "active"],
      ["shadow", "shadow"],
      ["unban", "active"],
    ]) {
      assert.equal((await api({ op, target, reason: "Scam" })).status, 200);
      assert.equal(
        (await db.user.findUniqueOrThrow({ where: { id: target } })).status,
        status,
      );
    }
    assert(
      (await db.safetyEvent.count({
        where: { subject: target, actor: ids[0], kind: "audit" },
      })) >= 4,
    );
    console.log(
      "Staff MFA, report review, risk, neutral non-response, device, suspension, reinstatement and audit passed",
    );
    const payload = JSON.stringify({
      id: "evt_fixture",
      type: "ignored",
      livemode: false,
      data: { object: {} },
    });
    const stripe = new Stripe("sk_test_fixture");
    for (const valid of [false, true]) {
      const sig = stripe.webhooks.generateTestHeaderString({
        payload,
        secret: valid ? "whsec_local_fixture" : "wrong",
      });
      assert.equal(
        (
          await fetch(base + "/api/stripe", {
            method: "POST",
            body: payload,
            headers: { "stripe-signature": sig },
          })
        ).status,
        valid ? 204 : 400,
      );
    }
    console.log("Signed and invalid webhook envelopes passed");
    const { reconcile } = await import("../apps/web/billing");
    const { rights } = await import("../apps/web/entitlements");
    const { vouchCycle, assess } = await import("../apps/web/trust");
    const { retention } = await import("../apps/web/retention");
    const { members } = await import("../apps/web/member");
    const ref = "sub_" + randomUUID();
    const sub = {
      metadata: { app: "mrl", owner: target },
      customer: "cus_fixture",
      status: "active",
      cancel_at_period_end: false,
      items: {
        data: [
          {
            price: { id: "price_fixture" },
            current_period_end: Math.floor(Date.now() / 1000) + 3600,
          },
        ],
      },
    };
    const stripeFixture = {
      webhooks: stripe.webhooks,
      subscriptions: { retrieve: async () => sub },
    } as unknown as Stripe;
    const event = {
      id: "evt_" + randomUUID(),
      livemode: false,
      type: "customer.subscription.updated",
      data: { object: { id: ref } },
    } as unknown as Stripe.Event;
    const { stripeWebhook } = await import("../apps/web/webhook");
    const signed = JSON.stringify(event);
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_local_fixture";
    const signature = stripe.webhooks.generateTestHeaderString({
      payload: signed,
      secret: process.env.STRIPE_WEBHOOK_SECRET,
    });
    const replay = (body: string) =>
      stripeWebhook(
        new Request(base + "/api/stripe", {
          method: "POST",
          body,
          headers: { "stripe-signature": signature },
        }),
        stripeFixture,
      );
    assert.equal((await replay(signed + " ")).status, 400);
    const deliveries = await Promise.all([replay(signed), replay(signed)]);
    assert.deepEqual(
      deliveries.map((x) => x.status),
      [204, 204],
    );
    assert.equal((await replay(signed)).status, 204);
    assert.equal(
      await db.paymentEvent.count({ where: { providerRef: event.id } }),
      1,
    );
    assert.equal(await db.purchase.count({ where: { ref } }), 1);
    console.log(
      "Three signed deliveries of the same event through stripeWebhook produced one ledger record",
    );
    assert.equal(await db.boost.count({ where: { userId: target } }), 1);
    assert.equal((await rights(target)).tier, "premium");
    sub.cancel_at_period_end = true;
    await reconcile({ ...event, id: randomUUID() }, stripeFixture);
    assert.equal(
      (await db.purchase.findUniqueOrThrow({ where: { ref } })).state,
      "ending",
    );
    assert.equal((await rights(target)).tier, "premium");
    sub.status = "past_due";
    sub.items.data[0].current_period_end += 3600;
    await reconcile({ ...event, id: randomUUID() }, stripeFixture);
    assert.equal(
      (await db.purchase.findUniqueOrThrow({ where: { ref } })).state,
      "past_due",
    );
    await db.purchase.update({ where: { ref }, data: { until: new Date(0) } });
    assert.equal((await rights(target)).tier, "free");
    console.log(
      "Duplicate subscription, one credit, cancel, dunning and expiry passed",
    );
    await db.vouch.create({ data: { giverId: ids[2], recipientId: ids[3] } });
    assert(await vouchCycle(ids[3], ids[2]));
    await db.vouch.create({ data: { giverId: ids[3], recipientId: ids[4] } });
    assert(await vouchCycle(ids[4], ids[2]));
    for (const other of ids.slice(3)) {
      const [memberA, memberB] = [target, other].sort();
      await db.match.create({ data: { memberA, memberB } });
      await db.report.create({
        data: {
          reporterId: other,
          subjectId: target,
          state: "open",
          severity: 2,
        },
      });
      await assess(target);
      assert.equal(
        (await db.user.findUniqueOrThrow({ where: { id: target } })).status,
        other === ids[4] ? "banned" : "active",
      );
    }
    const inactive = await db.user.create({
      data: {
        authId: "walkthrough:" + randomUUID(),
        lastActive: new Date("2020-01-01"),
      },
    });
    const logicalBackup = JSON.stringify(inactive);
    await retention(inactive.id);
    assert.equal(await db.user.count({ where: { id: inactive.id } }), 0);
    // Simulate an old backup without the later deletion ledger. Only this synthetic row is rolled back.
    await db.$transaction(async (t) => {
      const [receipt] = await t.$queryRaw<
        { digest: Uint8Array; recorded: Date }[]
      >`SELECT digest,recorded FROM mrl_recovery.erased WHERE digest=sha256(convert_to('auth:'||${inactive.authId}::text,'UTF8'))`;
      assert(receipt);
      await t.$executeRaw`DELETE FROM mrl_recovery.erased WHERE digest=${receipt.digest}`;
      await t.user.create({ data: JSON.parse(logicalBackup) });
      await t.$executeRaw`INSERT INTO mrl_recovery.erased(digest,recorded) VALUES(${receipt.digest},${receipt.recorded})`;
      const [result] = await t.$queryRaw<
        { n: number }[]
      >`SELECT mrl_recovery.quarantine() n`;
      assert.equal(result.n, 1);
      assert.equal(
        (await t.user.findUniqueOrThrow({ where: { id: inactive.id } })).status,
        "deleting",
      );
    });
    await retention(inactive.id);
    assert.equal(await db.user.count({ where: { id: inactive.id } }), 0);
    await assert.rejects(db.user.create({ data: JSON.parse(logicalBackup) }));
    console.log(
      "Quarantined logical restore, receipt replay, purge and reactivation denial passed",
    );
    await members().$disconnect();
    console.log(
      "Vouch cycles, independent report threshold and inactivity purge passed",
    );
  } finally {
    for (const id of ids) {
      await db.user.update({ where: { id }, data: { status: "deleting" } });
      await db.$queryRaw`SELECT purge_member(${id}::uuid)`;
    }
    for (const id of accounts) {
      await admin.deleteUser(id);
      // Release the fixed, local-only staff fixture for the next test.
      await db.$executeRaw`DELETE FROM mrl_recovery.erased WHERE digest=sha256(convert_to('auth:'||${id}::text,'UTF8'))`;
    }
    await db.$disconnect();
  }
}
main().catch((e) => {
  console.error(e.name, e.message.slice(0, 140));
  process.exitCode = 1;
});
