import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { importQuestionBankJson } from "../src/server/questions/service";

const prisma = new PrismaClient();

async function main() {
  const fileArg = process.argv.find((a) => a.endsWith(".json"));
  const filePath = fileArg
    ? path.resolve(process.cwd(), fileArg)
    : path.resolve(process.cwd(), "bank", "approved-bank.json");
  const commit = process.argv.includes("--commit");

  if (!fs.existsSync(filePath)) {
    console.error(`Import file not found: ${filePath}`);
    process.exit(1);
  }

  const raw = JSON.parse(fs.readFileSync(filePath, "utf8"));
  const report = await importQuestionBankJson(prisma, raw, { commit });
  console.log(JSON.stringify(report, null, 2));
}

main()
  .catch((err) => {
    console.error("Bank import failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
