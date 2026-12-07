import { getCategories, getProducts } from '@/lib/actions/products';
import { NewProductWorkspace } from '@/components/NewProductWorkspace';

export const dynamic = 'force-dynamic';

export default async function NewProductPage() {
  const [categories, existingProducts] = await Promise.all([
    getCategories(),
    getProducts({ includeOutOfStock: true, includeInactive: true }),
  ]);

  return (
    <div className="p-4 sm:p-6 md:p-8">
      <h1 className="text-2xl sm:text-3xl font-bold mb-6">Add Products</h1>
      <NewProductWorkspace
        categories={categories}
        existingProducts={existingProducts}
      />
    </div>
  );
}

