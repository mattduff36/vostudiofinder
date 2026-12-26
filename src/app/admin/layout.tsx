import AdminGuard from '@/components/admin/AdminGuard';
import { buildNoIndexMetadata } from '@/lib/seo/metadata';

export const metadata = buildNoIndexMetadata({
  title: 'Admin Dashboard - Voiceover Studio Finder',
  description: 'Administrative interface for Voiceover Studio Finder.',
});

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <AdminGuard>
      <div className="min-h-[calc(100vh-64px)] md:min-h-[calc(100vh-72px)]" style={{ backgroundColor: '#53282a17' }}>
        {process.env.VSF_SANDBOX === '1' && (
          <div className="bg-amber-100 px-4 py-2 text-center text-sm text-amber-950">
            <strong>Dev 3</strong> · Changes affect the shared test copy only. Mail is captured and Stripe is in test mode.{' '}
            <a className="font-semibold underline" href="/admin/review">Test inbox and payments</a>
          </div>
        )}
        {process.env.VSF_REVIEW_READ_ONLY === '1' && (
          <p className="bg-amber-100 px-4 py-2 text-center text-sm font-medium text-amber-950">
            Private preview. Changes, payments and outgoing messages are disabled.
          </p>
        )}
        {children}
      </div>
    </AdminGuard>
  );
}
