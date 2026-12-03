import { getCategories } from '@/lib/actions/products';
import { CategoryManager } from '@/components/CategoryManager';

export default async function AdminCategoriesPage() {
  const categories = await getCategories();

  return (
    <div className="p-4 sm:p-6 md:p-8">
      <h1 className="text-2xl sm:text-3xl font-bold mb-6">Categories</h1>
      <CategoryManager categories={categories} />
    </div>
  );
}
