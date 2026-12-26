import { AdminSidebar } from '@/components/AdminSidebar';
import { AdminHarnessProvider } from '@/components/AdminHarnessProvider';
import { AdminGeminiLiveHarness } from '@/components/AdminGeminiLiveHarness';
import { requireAdmin } from '@/lib/actions/auth';

export const dynamic = 'force-dynamic';

export default async function ProtectedAdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await requireAdmin();

  return (
    <AdminHarnessProvider>
      <div className="flex flex-col md:flex-row min-h-screen">
        <AdminSidebar />
        <div className="flex-1 min-w-0">{children}</div>
      </div>
      <AdminGeminiLiveHarness />
    </AdminHarnessProvider>
  );
}
