import { PrismaClient } from "@prisma/client";
import fs from "node:fs";
import path from "node:path";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
  prismaPragmasInitialized: boolean | undefined;
};

function ensureSqliteDirExists() {
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl || !dbUrl.startsWith("file:")) return;
  const rawPath = dbUrl.slice("file:".length).split("?")[0] ?? "";
  if (!rawPath || rawPath === ":memory:") return;

  // Prisma resolves relative SQLite URLs relative to prisma/schema.prisma
  const resolved = path.isAbsolute(rawPath)
    ? rawPath
    : path.resolve(process.cwd(), "prisma", rawPath);
  const dir = path.dirname(resolved);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

ensureSqliteDirExists();

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}

export async function ensureSqlitePragmas(client: PrismaClient = prisma): Promise<void> {
  if (client === prisma && globalForPrisma.prismaPragmasInitialized) return;
  try {
    await client.$queryRawUnsafe("PRAGMA journal_mode = WAL;");
    await client.$executeRawUnsafe("PRAGMA foreign_keys = ON;");
    await client.$queryRawUnsafe("PRAGMA busy_timeout = 5000;");
    if (client === prisma) {
      globalForPrisma.prismaPragmasInitialized = true;
    }
  } catch {
    // Ignore pragma errors in non-standard environments
  }
}
