import { notFound } from 'next/navigation';
import { requireAdmin } from '@/lib/actions/auth';
import { getInvoiceDocumentDetail } from '@/lib/actions/invoiceTracking';
import { AdminInvoiceDetailClient } from '@/components/AdminInvoiceDetailClient';

export const dynamic = 'force-dynamic';

export default async function AdminInvoiceDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireAdmin();
  const { id } = await params;

  try {
    const detail = await getInvoiceDocumentDetail(id);
    return (
      <div className="p-4 sm:p-6 md:p-8 max-w-6xl">
        <AdminInvoiceDetailClient
          document={detail.document}
          upload={detail.upload}
          items={detail.items}
          pagePreviews={detail.pagePreviews}
        />
      </div>
    );
  } catch {
    notFound();
  }
}
