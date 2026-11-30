import { getCategories } from '@/lib/actions/products';
import { CategoryManager } from '@/components/CategoryManager';

export default async function AdminCategoriesPage() {
  const categories = await getCategories();

  return (
    <div className="p-8">
      <h1 className="text-3xl font-bold mb-6">Categories</h1>
      <CategoryManager categories={categories} />
    </div>
  );
}
