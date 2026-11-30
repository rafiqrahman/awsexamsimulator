import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { exportShareableBank } from "../src/server/questions/service";

const prisma = new PrismaClient();

async function main() {
  const approvedOnly = !process.argv.includes("--include-drafts");
  const outPath = path.resolve(process.cwd(), "bank", "approved-bank.json");
  fs.mkdirSync(path.dirname(outPath), { recursive: true });

  const bundle = await exportShareableBank(prisma, { approvedOnly });
  fs.writeFileSync(outPath, `${JSON.stringify(bundle, null, 2)}\n`, "utf8");
  console.log(
    `Exported ${bundle.questions.length} sanitized question(s) (approvedOnly=${approvedOnly}, includesSecrets=false) to ${outPath}`
  );
}

main()
  .catch((err) => {
    console.error("Bank export failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
