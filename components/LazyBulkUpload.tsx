'use client';

import dynamic from 'next/dynamic';
import { useState } from 'react';
import { Upload } from 'lucide-react';

const BulkUploadProductsDynamic = dynamic(
  () => import('./BulkUploadProducts').then((mod) => mod.BulkUploadProducts),
  {
    ssr: false,
    loading: () => (
      <span className="inline-flex items-center gap-2 bg-emerald-600/80 text-white px-4 py-2 rounded-xl font-semibold text-sm">
        Loading uploader...
      </span>
    ),
  }
);

export function LazyBulkUpload() {
  const [activated, setActivated] = useState(false);

  if (!activated) {
    return (
      <button
        type="button"
        onClick={() => setActivated(true)}
        className="bg-emerald-600 text-white px-4 py-2 rounded-xl font-semibold hover:bg-emerald-700 flex items-center gap-2 transition"
      >
        <Upload className="h-5 w-5" />
        Bulk Upload Products
      </button>
    );
  }

  return <BulkUploadProductsDynamic initialOpen />;
}
