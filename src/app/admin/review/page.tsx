import { notFound } from 'next/navigation';
import { requireRole } from '@/lib/auth-guards';
import { Role } from '@prisma/client';
import { sandbox } from '@/lib/dev3';
import { AdminTabs } from '@/components/admin/AdminTabs';
import ReviewTools from './ReviewTools';

export default async function Page() {
  if (!sandbox()) notFound();
  await requireRole(Role.ADMIN);
  return <><AdminTabs activeTab="sandbox" /><ReviewTools /></>;
}
