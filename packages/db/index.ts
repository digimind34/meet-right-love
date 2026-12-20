import { PrismaClient } from "@prisma/client";
const g = globalThis as typeof globalThis & { db?: PrismaClient };
export const db = (g.db ??= new PrismaClient());
