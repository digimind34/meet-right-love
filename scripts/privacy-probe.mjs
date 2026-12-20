// Run only against the disposable preview project with two synthetic accounts.
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
const url = "https://uxqakswhwrotwljjndkx.supabase.co/functions/v1/affiliation";
const bridge = process.env.PRIVACY_BRIDGE;
const [a, b] = process.argv.slice(2);
const marker = "Fixture" + randomUUID();
async function request(id, body, secret = bridge) {
  const raw = JSON.stringify({ id, at: Date.now(), ...body });
  const response = await fetch(url, {
    method: "POST",
    redirect: "error",
    body: raw,
    headers: {
      "x-signature": createHmac("sha256", secret).update(raw).digest("hex"),
    },
  });
  const text = await response.text();
  assert.ok(!text.toLowerCase().includes(marker.toLowerCase()));
  return {
    status: response.status,
    retry: response.headers.get("retry-after"),
    data: JSON.parse(text),
  };
}
const bad = await request(
  randomUUID(),
  { op: "filter", targets: [], hide: true },
  "invalid",
);
assert.deepEqual(bad, { status: 503, retry: "5", data: {} });
console.log(
  "Hosted service denies invalid signatures with 503 and Retry-After",
);
if (bridge && a && b) {
  assert.notEqual(a, b);
  for (const id of [a, b])
    assert.equal(
      (await request(id, { op: "save", name: marker, text: "" })).data
        .configured,
      true,
    );
  for (const [viewer, target] of [
    [a, b],
    [b, a],
  ]) {
    for (const [hide, hideChurch] of [
      [false, true],
      [true, false],
      [true, true],
      [false, false],
    ]) {
      const response = await request(viewer, {
        op: "filter",
        hide,
        targets: [{ id: target, hideChurch }],
      });
      assert.equal(response.status, 200);
      assert.deepEqual(response.data.ids, hide || hideChurch ? [] : [target]);
    }
  }
  console.log("Hosted same-congregation checks passed in both directions");
}
