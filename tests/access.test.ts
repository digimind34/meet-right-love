import { test } from "node:test";
import assert from "node:assert/strict";
import { gate } from "@mrl/shared";
const both = { email_confirmed_at: "yes", phone_confirmed_at: "yes" };
test("reject partial proofs", () => {
  assert.equal(gate(null), "login");
  assert.equal(gate({ phone_confirmed_at: "yes" }), "email");
  assert.equal(gate({ email_confirmed_at: "yes" }), "phone");
});
test("MFA precedes dashboard", () => {
  assert.equal(gate(both, true), "challenge");
  assert.equal(gate(both), "dashboard");
});
