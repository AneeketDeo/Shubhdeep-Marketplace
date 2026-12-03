'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Category } from '@/lib/types/database';
import { createCategory, updateCategory, deleteCategory } from '@/lib/actions/admin';
import { useAppAuth } from '@/components/Providers';
import { Plus, Edit, Trash2, Check, X } from 'lucide-react';

type CategoryManagerProps = {
  categories: Category[];
};

export function CategoryManager({ categories }: CategoryManagerProps) {
  const router = useRouter();
  const { showToast } = useAppAuth();
  const [newName, setNewName] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [loading, setLoading] = useState(false);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;

    setLoading(true);
    const res = await createCategory(newName);
    setLoading(false);

    if (!res.success) {
      showToast(res.error || 'Failed to create category', { type: 'error' });
      return;
    }

    setNewName('');
    showToast('Category created!', { type: 'success' });
    router.refresh();
  };

  const handleUpdate = async (id: string) => {
    if (!editingName.trim()) return;
    setLoading(true);
    const res = await updateCategory(id, editingName);
    setLoading(false);

    if (!res.success) {
      showToast(res.error || 'Failed to update category', { type: 'error' });
      return;
    }

    setEditingId(null);
    setEditingName('');
    showToast('Category updated!', { type: 'success' });
    router.refresh();
  };

  const handleDelete = async (id: string, name: string) => {
    if (!confirm(`Delete category "${name}"? Products in this category will become uncategorized.`)) {
      return;
    }
    setLoading(true);
    const res = await deleteCategory(id);
    setLoading(false);

    if (!res.success) {
      showToast(res.error || 'Failed to delete category', { type: 'error' });
      return;
    }

    showToast('Category deleted', { type: 'info' });
    router.refresh();
  };

  return (
    <div className="space-y-6 max-w-2xl">
      <form
        onSubmit={handleCreate}
        className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row gap-3 shadow-sm"
      >
        <input
          type="text"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="New category name (e.g. Notebooks)"
          disabled={loading}
          className="flex-1 px-4 py-2.5 border border-gray-300 rounded-xl bg-white text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
        <button
          type="submit"
          disabled={loading || !newName.trim()}
          className="bg-indigo-900 text-white px-5 py-2.5 rounded-xl font-semibold hover:bg-indigo-800 disabled:bg-gray-400 inline-flex items-center justify-center gap-2 transition shrink-0"
        >
          <Plus className="h-4 w-4" />
          Add Category
        </button>
      </form>

      <div className="bg-white text-gray-900 border border-gray-200 rounded-2xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full">
          <thead className="bg-gray-50">
            <tr>
              <th className="px-6 py-3 text-left text-xs font-semibold text-gray-600 uppercase tracking-wider">
                Category Name
              </th>
              <th className="px-6 py-3 text-right text-xs font-semibold text-gray-600 uppercase tracking-wider">
                Actions
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-200">
            {categories.length === 0 ? (
              <tr>
                <td colSpan={2} className="px-6 py-8 text-center text-gray-500 text-sm">
                  No categories yet. Add one above.
                </td>
              </tr>
            ) : (
              categories.map((cat) => (
                <tr key={cat.id}>
                  <td className="px-6 py-4 text-sm font-medium text-gray-900">
                    {editingId === cat.id ? (
                      <input
                        type="text"
                        value={editingName}
                        onChange={(e) => setEditingName(e.target.value)}
                        className="w-full px-3 py-1.5 border border-indigo-400 rounded-lg bg-white text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    ) : (
                      cat.name
                    )}
                  </td>
                  <td className="px-6 py-4 text-right whitespace-nowrap">
                    {editingId === cat.id ? (
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleUpdate(cat.id)}
                          disabled={loading}
                          className="text-emerald-600 hover:text-emerald-800 p-1"
                          title="Save"
                        >
                          <Check className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(null);
                            setEditingName('');
                          }}
                          className="text-gray-500 hover:text-gray-700 p-1"
                          title="Cancel"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    ) : (
                      <div className="inline-flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(cat.id);
                            setEditingName(cat.name);
                          }}
                          className="text-indigo-700 hover:text-indigo-900"
                          title="Edit"
                        >
                          <Edit className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(cat.id, cat.name)}
                          disabled={loading}
                          className="text-red-600 hover:text-red-800"
                          title="Delete"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
