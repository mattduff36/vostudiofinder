export const dev3 = () => process.env.VERCEL_ENV === 'preview' &&
  (process.env.VSF_PREVIEW_BRANCH || process.env.VERCEL_GIT_COMMIT_REF) === 'dev-3';

export const sandbox = () => dev3() && process.env.VSF_SANDBOX === '1' &&
  process.env.NEXT_PUBLIC_REVIEW_BUILD === '1' && process.env.VSF_REVIEW_READ_ONLY === '0';

export function checkSandbox() {
  if (!sandbox() || !process.env.VSF_DB_HOST || !process.env.VSF_LOGIN_KEY ||
      !process.env.NEXTAUTH_SECRET || !process.env.STRIPE_SECRET_KEY?.startsWith('sk_test_') ||
      !process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY?.startsWith('pk_test_') ||
      process.env.RESEND_API_KEY || process.env.CLOUDINARY_API_SECRET || process.env.SENTRY_AUTH_TOKEN ||
      process.env.NEXTAUTH_URL !== 'https://vostudiofinder-git-dev-3-mpdees-projects.vercel.app') {
    throw new Error('Missing Dev 3 isolation settings');
  }
  const url = new URL(process.env.DATABASE_URL || 'postgresql://invalid');
  if (url.hostname !== process.env.VSF_DB_HOST || url.username !== 'sandbox_vsf_dev3_261226' ||
      url.pathname !== '/vsf_dev3_261226') throw new Error('Incorrect sandbox database');
}
