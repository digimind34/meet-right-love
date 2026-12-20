import assert from "node:assert/strict";
import { test } from "node:test";
import { age, empty, progress, form, questions } from "@mrl/shared/profile";
import { hiveDecision } from "../apps/web/moderation";
import { privacy } from "../apps/web/member";
test("age gate respects birthday, leap dates and future dates", () => {
  assert.equal(age("2008-03-31", "2026-03-30"), 17);
  assert.equal(age("2008-03-31", "2026-03-31"), 18);
  assert.equal(age("2009-02-29", "2026-03-31"), -1);
  assert.ok(age("2030-01-01", "2026-03-31") < 0);
});
test("optional identity and congregation do not lower completeness", () => {
  const profile = {
    ...empty,
    name: "Ada",
    gender: "Woman",
    orientation: "Straight",
    dob: "1990-05-03",
    denomination: "Other",
    interests: ["Reading"],
    photos: [crypto.randomUUID(), crypto.randomUUID()],
    intents: ["Dating"],
    prompts: [{ question: questions[0], answer: "Lunch with friends" }],
    city: "Toronto",
  };
  assert.equal(progress(profile).score, 100);
  assert.ok(form.safeParse(profile).success);
  assert.equal(
    form.safeParse({
      ...profile,
      photos: [profile.photos[0], profile.photos[0]],
    }).success,
    false,
  );
  assert.equal(
    form.safeParse({
      ...profile,
      prompts: [{ question: questions[0], answer: "My local parish" }],
    }).success,
    false,
  );
});
test("Hive requires known classes and rejects malformed scores", () => {
  const check = (score: number) =>
    hiveDecision([{ class: "yes_realistic_nsfw", score }]);
  assert.equal(check(0.01), "approved");
  assert.equal(check(0.8), "review");
  assert.throws(() => check(NaN));
  assert.throws(() => hiveDecision([]));
});
test("privacy failure never returns candidates", async () => {
  process.env.PRIVACY_BRIDGE = "test";
  process.env.PRIVACY_URL = "http://127.0.0.1:1";
  await assert.rejects(() => privacy("test", { op: "filter", targets: [] }));
});
