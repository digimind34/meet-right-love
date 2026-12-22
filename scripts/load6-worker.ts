import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

async function main() {
  const ids = JSON.parse(
    readFileSync(process.env.LOAD_IDS_FILE!, "utf8"),
  ) as string[];
  const start = Number(process.env.LOAD_START),
    count = Number(process.env.LOAD_COUNT);
  const { social } = await import("../apps/web/social");
  const chat: number[] = [],
    discovery: number[] = [],
    failures: Record<string, number> = {};
  await Promise.all(
    Array.from({ length: count }, async (_, offset) => {
      const i = start + offset,
        id = ids[i],
        writing = i < 500,
        began = performance.now();
      try {
        const res = await social(
          id,
          writing ? "chat" : "browse",
          writing
            ? {
                target: ids[(i + 250) % 500],
                message: "Hello from the multi-process load test",
              }
            : { intent: "Dating", denomination: "Anglican" },
        );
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
      }
    }),
  );
  assert.equal(
    chat.length +
      discovery.length +
      Object.values(failures).reduce((a, b) => a + b, 0),
    count,
  );
  console.log(JSON.stringify({ chat, discovery, failures }));
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
