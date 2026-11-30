'use client';

import { useState } from 'react';
import { Order } from '@/lib/types/database';
import { downloadOrderInvoicePdf } from '@/lib/utils/invoice';
import { useAppAuth } from '@/components/Providers';
import { FileDown } from 'lucide-react';

type DownloadInvoiceButtonProps = {
  order: Order;
  compact?: boolean;
};

export function DownloadInvoiceButton({
  order,
  compact = false,
}: DownloadInvoiceButtonProps) {
  const { showToast } = useAppAuth();
  const [generating, setGenerating] = useState(false);

  const handleDownload = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    setGenerating(true);
    try {
      const invoice = await downloadOrderInvoicePdf(order);
      showToast(`Downloaded ${invoice.fileName}`, { type: 'success' });
    } catch (err: any) {
      showToast(err?.message || 'Failed to generate invoice PDF', { type: 'error' });
    } finally {
      setGenerating(false);
    }
  };

  return (
    <button
      type="button"
      onClick={handleDownload}
      disabled={generating}
      className={`inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-800 hover:bg-indigo-100 disabled:opacity-50 font-semibold transition ${
        compact ? 'px-2.5 py-1 text-xs' : 'px-4 py-2 text-sm'
      }`}
    >
      <FileDown className={compact ? 'h-3.5 w-3.5' : 'h-4 w-4'} />
      <span>{generating ? 'Generating...' : 'Download Invoice'}</span>
    </button>
  );
}
