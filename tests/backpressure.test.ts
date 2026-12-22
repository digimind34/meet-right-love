import { strict as assert } from "node:assert";
import { test } from "node:test";
import {
  boundedPoolUrl,
  configuredPoolCapacity,
  createRequestGate,
  poolSaturatedResponse,
} from "@mrl/shared/backpressure";

test("database pool wait is capped at three seconds", () => {
  assert.equal(
    new URL(
      boundedPoolUrl(
        "postgresql://member:fixture@127.0.0.1/db?connection_limit=8&pool_timeout=120",
      ),
    ).searchParams.get("pool_timeout"),
    "3",
  );
  assert.equal(
    new URL(
      boundedPoolUrl("postgresql://member:fixture@127.0.0.1/db?pool_timeout=2"),
    ).searchParams.get("pool_timeout"),
    "2",
  );
  assert.equal(
    configuredPoolCapacity([
      "postgresql://web:fixture@127.0.0.1/db?connection_limit=2",
      "postgresql://member:fixture@127.0.0.1/db?connection_limit=8",
    ]),
    2,
  );
});

test("pool saturation returns a cache-safe 503 with Retry-After", async () => {
  const response = poolSaturatedResponse();
  assert.equal(response.status, 503);
  assert.equal(response.headers.get("Retry-After"), "3");
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  assert.deepEqual(await response.json(), {});
});

test("request gate rejects excess work immediately and expires its short queue", async () => {
  const gate = createRequestGate(1, 1, 25);
  let finish!: (response: Response) => void;
  const active = gate(
    () =>
      new Promise<Response>((resolve) => {
        finish = resolve;
      }),
  );
  const queued = gate(async () => Response.json({ ok: true }));
  const started = performance.now();
  const overflow = await gate(async () => Response.json({ ok: true }));
  assert(overflow instanceof Response);
  assert.equal(overflow.status, 503);
  assert(performance.now() - started < 20);
  const expired = await queued;
  assert(expired instanceof Response);
  assert.equal(expired.status, 503);
  assert(performance.now() - started < 100);
  finish(Response.json({ ok: true }));
  const activeResult = await active;
  assert(activeResult instanceof Response);
  assert.equal(activeResult.status, 200);
});
