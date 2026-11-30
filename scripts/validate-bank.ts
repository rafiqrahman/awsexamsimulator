import { PrismaClient } from "@prisma/client";
import { getBankSummary } from "../src/server/exam/service";

const prisma = new PrismaClient();

async function main() {
  const summary = await getBankSummary(prisma);
  console.log(JSON.stringify(summary, null, 2));
}

main()
  .catch((err) => {
    console.error("Bank validation failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
