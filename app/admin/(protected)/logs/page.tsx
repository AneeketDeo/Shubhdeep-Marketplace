import { readApplicationLogs } from '@/lib/utils/logger';
import { AdminLogsClient } from '@/components/AdminLogsClient';

export const dynamic = 'force-dynamic';

export default async function AdminLogsPage() {
  const { logs, source, retentionDays, expiredCount } = await readApplicationLogs({
    limit: 100,
  });

  return (
    <div className="p-4 sm:p-6 md:p-8">
      <AdminLogsClient
        initialLogs={logs}
        initialSource={source}
        retentionDays={retentionDays}
        initialExpiredCount={expiredCount}
      />
    </div>
  );
}
