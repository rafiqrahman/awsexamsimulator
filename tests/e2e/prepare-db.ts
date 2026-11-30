import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

const dbPath = path.resolve(process.cwd(), ".local-data", "e2e-test.db");
fs.mkdirSync(path.dirname(dbPath), { recursive: true });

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
