'use client';

import Link from 'next/link';
import { Edit, Trash2 } from 'lucide-react';
import { Product } from '@/lib/types/database';
import { deleteProduct } from '@/lib/actions/admin';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useAppAuth } from '@/components/Providers';

type ProductActionsProps = {
  product: Product;
};

export function ProductActions({ product }: ProductActionsProps) {
  const router = useRouter();
  const { showToast } = useAppAuth();
  const [loading, setLoading] = useState(false);

  const handleDelete = async () => {
    if (!confirm('Are you sure you want to delete this product?')) {
      return;
    }

    setLoading(true);
    const result = await deleteProduct(product.id);
    if (result.success) {
      showToast('Product deleted', { type: 'info' });
      router.refresh();
    } else {
      showToast(result.error || 'Failed to delete product', { type: 'error' });
    }
    setLoading(false);
  };

  return (
    <div className="flex items-center gap-3">
      <Link
        href={`/admin/products/${product.id}/edit`}
        className="text-indigo-700 hover:text-indigo-900"
        title="Edit product"
      >
        <Edit className="h-4 w-4" />
      </Link>
      <button
        type="button"
        onClick={handleDelete}
        disabled={loading}
        className="text-red-600 hover:text-red-700 disabled:opacity-50"
        title="Delete product"
      >
        <Trash2 className="h-4 w-4" />
      </button>
    </div>
  );
}
