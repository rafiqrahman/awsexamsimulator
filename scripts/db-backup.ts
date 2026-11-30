import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { createSanitizedBackup } from "../src/server/backup/service";

const prisma = new PrismaClient();

async function main() {
  const exportsDir = path.resolve(process.cwd(), "exports");
  fs.mkdirSync(exportsDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const outPath = path.join(exportsDir, `saa-c03-backup-${stamp}.json`);

  const bundle = await createSanitizedBackup(prisma);
  fs.writeFileSync(outPath, `${JSON.stringify(bundle, null, 2)}\n`, "utf8");
  console.log(
    `Sanitized backup written to ${outPath} (checksum=${bundle.checksumSha256.slice(0, 12)}..., includesSecrets=false)`
  );
}

main()
  .catch((err) => {
    console.error("Backup failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
