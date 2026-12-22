import { PrismaClient } from "@prisma/client";
import { boundedPoolUrl } from "@mrl/shared/backpressure";
const g = globalThis as typeof globalThis & { db?: PrismaClient };
const url = process.env.DATABASE_URL;
export const db = (g.db ??= new PrismaClient(
  url ? { datasourceUrl: boundedPoolUrl(url) } : undefined,
));
