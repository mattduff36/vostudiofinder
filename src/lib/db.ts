import { checkSandbox } from './dev3';
import { PrismaClient } from '@prisma/client';

if (process.env.VSF_SANDBOX === '1') {
  checkSandbox();
} else if (process.env.VERCEL_ENV === 'preview' && ['dev-1', 'dev-2', 'dev-3'].includes(process.env.VSF_PREVIEW_BRANCH || process.env.VERCEL_GIT_COMMIT_REF || '')) {
  const branch = (process.env.VSF_PREVIEW_BRANCH || process.env.VERCEL_GIT_COMMIT_REF)!.replace('-', '');
  const url = new URL(process.env.DATABASE_URL || 'postgresql://unconfigured');
  if (branch === 'dev3' && (process.env.VSF_REVIEW_READ_ONLY !== '1' ||
      process.env.NEXT_PUBLIC_REVIEW_BUILD !== '1' || process.env.STRIPE_SECRET_KEY?.startsWith('sk_live_') ||
      process.env.RESEND_API_KEY || process.env.CLOUDINARY_API_SECRET)) {
    throw new Error('Unsafe review settings');
  }
  const expected = 'vsf_' + branch + (branch === 'dev3' ? '_261226' : '_261225');
  if (url.pathname !== '/' + expected || url.username !== 'review_' + expected) {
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
