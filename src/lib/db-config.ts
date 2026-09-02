// Single source of truth for the libSQL connection, used by both the app's
// Prisma client (db.ts) and the seed script. Reads env only — safe to import
// from scripts without pulling in the Prisma client.
export function resolveDbConfig(): { url: string; authToken?: string } {
  if (process.env.DB_PROVIDER === "turso") {
    const url = process.env.TURSO_URL;
    if (!url) throw new Error("TURSO_URL is required when DB_PROVIDER=turso");
    const authToken = process.env.TURSO_AUTH_TOKEN;
    return authToken ? { url, authToken } : { url };
  }
  return { url: process.env.DATABASE_URL ?? "file:./prisma/dev.db" };
}
