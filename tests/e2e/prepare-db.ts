import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

const dbPath = path.resolve(process.cwd(), ".local-data", "e2e-test.db");
fs.mkdirSync(path.dirname(dbPath), { recursive: true });

// Clear isolated E2E Next.js build cache so Turbopack never triggers stale HMR reload loops
const e2eDistDir = path.resolve(process.cwd(), ".next-e2e");
if (fs.existsSync(e2eDistDir)) {
  try {
    fs.rmSync(e2eDistDir, { recursive: true, force: true });
  } catch {
    // ignore
  }
}

for (const suffix of ["", "-wal", "-shm", "-journal"]) {
  const file = `${dbPath}${suffix}`;
  if (fs.existsSync(file)) {
    try {
      fs.unlinkSync(file);
    } catch {
      // ignore if locked
    }
  }
}

const dbUrl = `file:${dbPath.replace(/\\/g, "/")}`;
execSync("npx prisma migrate deploy", {
  stdio: "inherit",
  env: { ...process.env, DATABASE_URL: dbUrl },
});
execSync("npx tsx prisma/seed.ts", {
  stdio: "inherit",
  env: { ...process.env, DATABASE_URL: dbUrl },
});
