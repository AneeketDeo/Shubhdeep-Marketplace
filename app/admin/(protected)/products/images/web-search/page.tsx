import { getLatestOrSpecificTrialRunAdmin } from '@/lib/actions/webImageSearch';
import { AdminWebImageSearchClient } from '@/components/AdminWebImageSearchClient';

export const dynamic = 'force-dynamic';

export default async function AdminWebImageSearchPage() {
  let run = null;
  let items: Awaited<ReturnType<typeof getLatestOrSpecificTrialRunAdmin>>['items'] = [];
  let loadError: string | null = null;

  try {
    const res = await getLatestOrSpecificTrialRunAdmin();
    run = res.run;
    items = res.items;
  } catch (err: unknown) {
    loadError =
      err instanceof Error
        ? err.message
        : 'Web image search tables are not initialized yet. Run the Phase 2 migration first.';
  }

  return (
    <div className="p-4 sm:p-6 md:p-8">
      <AdminWebImageSearchClient
        initialRun={run}
        initialItems={items}
        initialLoadError={loadError}
      />
    </div>
  );
}
