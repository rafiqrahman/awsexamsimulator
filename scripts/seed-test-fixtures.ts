import { PrismaClient } from "@prisma/client";
import {
  clearSyntheticTestFixtures,
  seedSyntheticTestFixtures,
} from "../src/server/fixtures/synthetic-bank";

const prisma = new PrismaClient();

async function main() {
  const shouldClear = process.argv.includes("--clear");

  if (shouldClear) {
    const removed = await clearSyntheticTestFixtures(prisma);
    console.log(`Cleared ${removed} synthetic test fixture questions (and fixture exam sessions).`);
    return;
  }

  const res = await seedSyntheticTestFixtures(prisma);
  console.log(
    `Synthetic test fixtures ready: ${res.created} created, ${res.existing} already existed (${res.totalFixtures} total). NOTE: These are NON-PRODUCTION test fixtures for M1 engine testing only.`
  );
}

main()
  .catch((err) => {
    console.error("Synthetic fixture command failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
