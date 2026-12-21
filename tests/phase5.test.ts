import { test } from "node:test";
import assert from "node:assert/strict";
import { scam, score } from "../apps/web/risk";
import { flags } from "../apps/web/entitlements";
import { removeObject } from "../apps/web/moderation";
import { allowedEvents } from "@mrl/shared";
test("Tier gates never infer privileges from an unknown plan", () => {
  assert.equal(flags(["legacy"]).incoming, false);
  assert.equal(flags(["plus"]).incoming, true);
  assert.equal(flags(["plus"]).requests, false);
  assert.equal(flags(["premium"]).advanced, true);
  assert.equal(flags(["premium"]).boost, true);
});
test("Small samples shrink to cohort and declining a chat never increases risk", () => {
  const cohort = {
    reports: 10,
    conversations: 100,
    first: 100,
    replies: 50,
    matches: 100,
    twoWay: 50,
    photos: 100,
    passed: 90,
    devices: 0,
    scams: 0,
    rings: 0,
    age: 12,
  };
  const one = {
    ...cohort,
    reports: 1,
    conversations: 1,
    first: 1,
    replies: 0,
    matches: 1,
    twoWay: 0,
  };
  const risk = score(one, cohort);
  assert(risk.reportRate < 0.2 && risk.reportRate > 0.1);
  assert.equal(
    risk.points,
    score({ ...one, replies: 1, twoWay: 1 }, cohort).points,
  );
  assert(score({ ...one, scams: 1, rings: 1 }, cohort).points > risk.points);
  assert.equal(scam("Please wire money", false), "payment");
  assert.equal(scam("Try Telegram", true), "off-platform");
  assert.deepEqual(allowedEvents, [
    "signup_started",
    "dashboard_viewed",
    "signed_out",
  ]);
});
test("R2 adapter signs DELETE for an owned key, refuses unexpected paths and propagates failures", async () => {
  const saved = global.fetch;
  const env = { ...process.env };
  try {
    Object.assign(process.env, {
      LOCAL_SIMULATION: "0",
      R2_KEY: "fixture",
      R2_SECRET: "fixture",
      R2_ACCOUNT: "fixture",
    });
    let status = 204;
    const key = "550e8400-e29b-41d4-a716-446655440000.jpg";
    global.fetch = async (input) => {
      const req = input as Request;
      assert.equal(req.method, "DELETE");
      assert.equal(
        req.url,
        "https://fixture.r2.cloudflarestorage.com/mrl-media-approved/" + key,
      );
      assert(req.headers.has("authorization"));
      return new Response(null, { status });
    };
    await removeObject(key);
    await assert.rejects(removeObject("../" + key));
    status = 403;
    await assert.rejects(removeObject(key));
  } finally {
    global.fetch = saved;
    process.env = env;
  }
});
