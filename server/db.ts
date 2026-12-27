import { PrismaClient } from '@prisma/client';

const createClient = () => new PrismaClient({
  omit: { chickenBatch: { submissionHash: true, submissionKey: true } },
});
const globalForPrisma = globalThis as unknown as { prisma?: ReturnType<typeof createClient> };
export const prisma = globalForPrisma.prisma ?? createClient();
if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;
