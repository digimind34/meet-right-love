import { db } from "@mrl/db";
import { log } from "../../../lib";
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    await db.$queryRaw`SELECT 1`;
    return Response.json(
      { ok: true },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    log.error({ event: "database_unavailable" });
    return Response.json({ ok: false }, { status: 503 });
  }
}
