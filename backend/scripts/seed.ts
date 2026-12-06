import { PrismaClient } from '@prisma/client';
import { seedBase } from '../src/seed';

try {
  process.loadEnvFile();
} catch {
  // rely on process environment
}

async function main() {
  const prisma = new PrismaClient();
  const adminEmail = process.env.SEED_ADMIN_EMAIL;
  const adminPassword = process.env.SEED_ADMIN_PASSWORD;
  if (!adminEmail || !adminPassword) throw new Error('SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD must be set');
  await seedBase(prisma, { adminEmail, adminPassword });
  await prisma.$disconnect();
  console.log('Seed complete');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
