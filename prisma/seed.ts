import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  await prisma.account.upsert({
    where: { id: '1000000001' },
    update: {},
    create: {
      id: '1000000001',
      balance: 1000,
      riskScore: 10
    }
  });

  await prisma.account.upsert({
    where: { id: '1000000002' },
    update: {},
    create: {
      id: '1000000002',
      balance: 5000,
      riskScore: 30
    }
  });

  await prisma.account.upsert({
    where: { id: '1000000003' },
    update: {},
    create: {
      id: '1000000003',
      balance: 20000,
      riskScore: 85
    }
  });
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (e) => {
    console.error(e);
    await prisma.$disconnect();
    process.exit(1);
  });
