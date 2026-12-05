import { PrismaPg } from "@prisma/adapter-pg";

import { env } from "@/env";
import { PrismaClient } from "@/generated/prisma/client";

/**
 * Prisma 7 client.
 *
 * Two things changed from the Prisma 6 setup:
 *
 *  - The Rust query engine is gone, so the connection is supplied by a driver
 *    adapter (node-postgres here) rather than read from the schema's
 *    datasource `url`, which Prisma 7 rejects.
 *  - The client is generated into src/generated/prisma by the `prisma-client`
 *    generator instead of being resolved from node_modules/@prisma/client.
 *
 * The global cache keeps `next dev`'s module reloading from opening a new
 * connection pool on every edit.
 */
const createClient = () =>
  new PrismaClient({
    adapter: new PrismaPg({ connectionString: env.DATABASE_URL }),
    log: env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

const globalForPrisma = globalThis as unknown as {
  prisma: ReturnType<typeof createClient> | undefined;
};

export const client = globalForPrisma.prisma ?? createClient();

if (env.NODE_ENV !== "production") globalForPrisma.prisma = client;

/** Alias: `prisma` reads better at call sites than `client`. Both are the same instance. */
export const prisma = client;
