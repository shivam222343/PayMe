import { PrismaClient, ExpenseCategoryType } from '@prisma/client';
import { DEFAULT_EXPENSE_CATEGORIES } from '@payme/types';

const prisma = new PrismaClient();

async function seedSystemExpenseCategories(): Promise<void> {
  for (const name of DEFAULT_EXPENSE_CATEGORIES) {
    const existing = await prisma.expenseCategory.findFirst({
      where: {
        name,
        categoryType: ExpenseCategoryType.SYSTEM,
        merchantId: null,
      },
    });

    if (!existing) {
      await prisma.expenseCategory.create({
        data: {
          name,
          categoryType: ExpenseCategoryType.SYSTEM,
          merchantId: null,
        },
      });
    }
  }
}

async function main(): Promise<void> {
  await seedSystemExpenseCategories();
  console.log('Seeded PayMe system expense categories.');
}

main()
  .catch((error) => {
    console.error('Seed failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
