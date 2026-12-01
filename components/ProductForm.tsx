'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useRouter } from 'next/navigation';
import Image from 'next/image';
import { Product, Category } from '@/lib/types/database';
import { createProduct, updateProduct } from '@/lib/actions/admin';
import { createClient } from '@/lib/supabase/client';
import { useAppAuth } from '@/components/Providers';
import { VoiceProductAssistant } from '@/components/VoiceProductAssistant';
import { ExtractedProductFields } from '@/lib/utils/voiceProductAi';

const productSchema = z
  .object({
    title: z.string().min(1, 'Title is required'),
    description: z.string().min(1, 'Description is required'),
    price: z.number().min(0.01, 'Price must be greater than 0'),
    mrp: z
      .number()
      .optional()
      .or(z.nan().transform(() => undefined)),
    stock: z.number().min(0, 'Stock cannot be negative'),
    category_id: z.string().min(1, 'Category is required'),
  })
  .refine((data) => data.mrp === undefined || data.mrp >= data.price, {
    message: 'MRP must be greater than or equal to selling price',
    path: ['mrp'],
  });

type ProductFormData = z.infer<typeof productSchema>;

type ProductFormProps = {
  product?: Product;
  categories: Category[];
};

export function ProductForm({ product, categories }: ProductFormProps) {
  const router = useRouter();
  const { showToast } = useAppAuth();
  const [loading, setLoading] = useState(false);
  const [images, setImages] = useState<string[]>(product?.images || []);
  const [uploading, setUploading] = useState(false);

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors },
  } = useForm<ProductFormData>({
    resolver: zodResolver(productSchema),
    defaultValues: product
      ? {
          title: product.title,
          description: product.description,
          price: product.price,
          mrp: product.mrp ?? undefined,
          stock: product.stock,
          category_id: product.category_id,
        }
      : undefined,
  });

  const watchedPrice = watch('price');
  const watchedMrp = watch('mrp');
  const previewDiscount =
    watchedMrp && watchedPrice && watchedMrp > watchedPrice
      ? Math.round(((watchedMrp - watchedPrice) / watchedMrp) * 100)
      : 0;

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setUploading(true);
    const supabase = createClient();

    try {
      const uploadPromises = Array.from(files).map(async (file) => {
        const fileExt = file.name.split('.').pop();
        const fileName = `${Math.random()}.${fileExt}`;
        const filePath = `products/${fileName}`;

        const { error: uploadError } = await supabase.storage
          .from('product-images')
          .upload(filePath, file);

        if (uploadError) throw uploadError;

        const {
          data: { publicUrl },
        } = supabase.storage.from('product-images').getPublicUrl(filePath);

        return publicUrl;
      });

      const newImages = await Promise.all(uploadPromises);
      setImages([...images, ...newImages]);
      showToast('Images uploaded!', { type: 'success' });
    } catch (error: any) {
      showToast('Failed to upload images: ' + error.message, { type: 'error' });
    } finally {
      setUploading(false);
    }
  };

  const removeImage = (index: number) => {
    setImages(images.filter((_, i) => i !== index));
  };

  const onSubmit = async (data: ProductFormData) => {
    if (images.length === 0) {
      showToast('Please upload at least one image', { type: 'error' });
      return;
    }

    setLoading(true);

    try {
      const payload = {
        title: data.title,
        description: data.description,
        price: data.price,
        mrp: data.mrp && Number.isFinite(data.mrp) ? data.mrp : null,
        stock: data.stock,
        category_id: data.category_id,
        images,
      };

      if (product) {
        const result = await updateProduct(product.id, payload);
        if (result.success) {
          showToast('Product updated!', { type: 'success' });
          router.push('/admin/products');
          router.refresh();
        } else {
          showToast(result.error || 'Failed to update product', { type: 'error' });
        }
      } else {
        const result = await createProduct(payload);
        if (result.success) {
          showToast('Product created!', { type: 'success' });
          router.push('/admin/products');
          router.refresh();
        } else {
          showToast(result.error || 'Failed to create product', { type: 'error' });
        }
      }
    } catch (error: any) {
      showToast(error.message || 'An error occurred', { type: 'error' });
    } finally {
      setLoading(false);
    }
  };

  const applyVoiceFields = (fields: ExtractedProductFields) => {
    if (fields.title) {
      setValue('title', fields.title, { shouldValidate: true, shouldDirty: true });
    }
    if (fields.description) {
      setValue('description', fields.description, { shouldValidate: true, shouldDirty: true });
    }
    if (fields.price !== undefined) {
      setValue('price', fields.price, { shouldValidate: true, shouldDirty: true });
    }
    if (fields.mrp !== undefined) {
      setValue('mrp', fields.mrp, { shouldValidate: true, shouldDirty: true });
    }
    if (fields.stock !== undefined) {
      setValue('stock', fields.stock, { shouldValidate: true, shouldDirty: true });
    }
    if (fields.category_id) {
      setValue('category_id', fields.category_id, { shouldValidate: true, shouldDirty: true });
    }
  };

  return (
    <div>
      {!product && (
        <VoiceProductAssistant
          categories={categories}
          onApplyFields={applyVoiceFields}
        />
      )}
      <form
        onSubmit={handleSubmit(onSubmit)}
        className="max-w-2xl bg-white text-gray-900 border border-gray-200 rounded-2xl p-6 shadow-sm space-y-6"
      >
      <div>
        <label className="block text-sm font-medium mb-1 text-gray-900">Title</label>
        <input
          {...register('title')}
          className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-gray-900 bg-white"
        />
        {errors.title && (
          <p className="text-red-500 text-sm mt-1">{errors.title.message}</p>
        )}
      </div>

      <div>
        <label className="block text-sm font-medium mb-1 text-gray-900">Description</label>
        <textarea
          {...register('description')}
          rows={4}
          className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-gray-900 bg-white"
        />
        {errors.description && (
          <p className="text-red-500 text-sm mt-1">{errors.description.message}</p>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div>
          <label className="block text-sm font-medium mb-1 text-gray-900">
            Selling Price (₹)
          </label>
          <input
            {...register('price', { valueAsNumber: true })}
            type="number"
            step="0.01"
            className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-gray-900 bg-white"
          />
          {errors.price && (
            <p className="text-red-500 text-sm mt-1">{errors.price.message}</p>
          )}
        </div>

        <div>
          <label className="block text-sm font-medium mb-1 text-gray-900">
            MRP (₹, optional)
          </label>
          <input
            {...register('mrp', { valueAsNumber: true })}
            type="number"
            step="0.01"
            placeholder="e.g. 299"
            className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-gray-900 bg-white"
          />
          {errors.mrp && (
            <p className="text-red-500 text-sm mt-1">{errors.mrp.message}</p>
          )}
          {previewDiscount > 0 && (
            <p className="text-emerald-700 text-xs font-semibold mt-1">
              Discount: {previewDiscount}% OFF
            </p>
          )}
        </div>

        <div>
          <label className="block text-sm font-medium mb-1 text-gray-900">Stock</label>
          <input
            {...register('stock', { valueAsNumber: true })}
            type="number"
            className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-gray-900 bg-white"
          />
          {errors.stock && (
            <p className="text-red-500 text-sm mt-1">{errors.stock.message}</p>
          )}
        </div>
      </div>

      <div>
        <label className="block text-sm font-medium mb-1 text-gray-900">Category</label>
        <select
          {...register('category_id')}
          className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-gray-900 bg-white"
        >
          <option value="">Select a category</option>
          {categories.map((category) => (
            <option key={category.id} value={category.id}>
              {category.name}
            </option>
          ))}
        </select>
        {errors.category_id && (
          <p className="text-red-500 text-sm mt-1">{errors.category_id.message}</p>
        )}
      </div>

      <div>
        <label className="block text-sm font-medium mb-1 text-gray-900">Images</label>
        <input
          type="file"
          multiple
          accept="image/*"
          onChange={handleImageUpload}
          disabled={uploading}
          className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-gray-900 bg-white"
        />
        {uploading && <p className="text-sm text-gray-600 mt-1">Uploading...</p>}
        <div className="grid grid-cols-4 gap-4 mt-4">
          {images.map((image, index) => (
            <div key={index} className="relative h-24 w-full">
              <Image
                src={image}
                alt={`Product ${index + 1}`}
                fill
                unoptimized
                className="object-contain p-1 bg-slate-50 rounded-xl border border-gray-200"
              />
              <button
                type="button"
                onClick={() => removeImage(index)}
                className="absolute top-1 right-1 bg-red-600 text-white rounded-full w-6 h-6 flex items-center justify-center text-xs z-10"
              >
                ×
              </button>
            </div>
          ))}
        </div>
      </div>

      <div className="flex gap-4">
        <button
          type="submit"
          disabled={loading}
          className="bg-indigo-900 text-white px-6 py-2.5 rounded-xl font-semibold hover:bg-indigo-800 disabled:bg-gray-400 disabled:cursor-not-allowed transition"
        >
          {loading ? 'Saving...' : product ? 'Update Product' : 'Create Product'}
        </button>
        <button
          type="button"
          onClick={() => router.back()}
          className="bg-gray-200 text-gray-800 px-6 py-2.5 rounded-xl font-semibold hover:bg-gray-300 transition"
        >
          Cancel
        </button>
      </div>
    </form>
    </div>
  );
}
