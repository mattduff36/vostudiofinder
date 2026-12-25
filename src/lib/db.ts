import { PrismaClient } from '@prisma/client';

if (process.env.VERCEL_ENV === 'preview' && ['dev-1', 'dev-2'].includes(process.env.VERCEL_GIT_COMMIT_REF ?? '')) {
  const branch = process.env.VERCEL_GIT_COMMIT_REF!.replace('-', '');
  const url = new URL(process.env.DATABASE_URL || 'postgresql://unconfigured');
  if (url.pathname !== '/vsf_' + branch + '_261225' || url.username !== 'review_vsf_' + branch + '_261225') {
    throw new Error('Preview database binding does not match this branch');
  }
}

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

export const db =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: ['error'],
  });

// Export as both 'db' and 'prisma' for compatibility
export const prisma = db;

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = db;
