import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import {
  configuredPoolCapacity,
  createRequestGate,
  poolSaturatedResponse,
} from "@mrl/shared/backpressure";

async function main() {
  const ids = JSON.parse(
    readFileSync(process.env.LOAD_IDS_FILE!, "utf8"),
  ) as string[];
  const start = Number(process.env.LOAD_START),
    count = Number(process.env.LOAD_COUNT);
  const { social } = await import("../apps/web/social");
  const gate = createRequestGate(
    configuredPoolCapacity([
      process.env.DATABASE_URL,
      process.env.MEMBER_DATABASE_URL,
    ]),
  );
  const chat: number[] = [],
    discovery: number[] = [],
    failureDurations: number[] = [];
  let mapped503 = 0;
  const failures: Record<string, number> = {};
  await Promise.all(
    Array.from({ length: count }, async (_, offset) => {
      const i = start + offset,
        id = ids[i],
        writing = i < 500,
        began = performance.now();
      try {
        const res = await gate(() =>
          social(
            id,
            writing ? "chat" : "browse",
            writing
              ? {
                  target: ids[(i + 250) % 500],
                  message: "Hello from the multi-process load test",
                }
              : { intent: "Dating", denomination: "Anglican" },
          ),
        );
        if (res instanceof Response) {
          assert.equal(res.status, 503);
          assert.equal(res.headers.get("Retry-After"), "3");
          failures["admission:503"] = (failures["admission:503"] || 0) + 1;
          failureDurations.push(Math.round(performance.now() - began));
          mapped503++;
          return;
        }
        if (
          writing
            ? !("messages" in res && res.messages?.length)
            : !("cards" in res && res.cards?.length)
        ) {
          const reason =
            "error" in res && typeof res.error === "string"
              ? res.error
              : "empty " + Object.keys(res).join(",");
          failures["result:" + reason.slice(0, 80)] =
            (failures["result:" + reason.slice(0, 80)] || 0) + 1;
          failureDurations.push(Math.round(performance.now() - began));
          return;
        }
        (writing ? chat : discovery).push(
          Math.round(performance.now() - began),
        );
      } catch (error) {
        const code = String(
          (error as { code?: string; message?: string }).code ||
            (error as { message?: string }).message?.slice(0, 80) ||
            "failed",
        );
        failures[code] = (failures[code] || 0) + 1;
        failureDurations.push(Math.round(performance.now() - began));
        if (code === "P2024") {
          const response = poolSaturatedResponse();
          assert.equal(response.status, 503);
          assert.equal(response.headers.get("Retry-After"), "3");
          mapped503++;
        }
      }
    }),
  );
  assert.equal(
    chat.length +
      discovery.length +
      Object.values(failures).reduce((a, b) => a + b, 0),
    count,
  );
  console.log(
    JSON.stringify({ chat, discovery, failureDurations, failures, mapped503 }),
  );
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
