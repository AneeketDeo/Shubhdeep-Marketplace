'use server';

import { revalidatePath, revalidateTag } from 'next/cache';
import { createAdminClient } from '@/lib/supabase/admin';
import { assertAdmin } from '@/lib/actions/auth';

type ProductInput = {
  title: string;
  description: string;
  price: number;
  mrp?: number | null;
  stock: number;
  category_id: string;
  images: string[];
};

function revalidateStoreAndAdmin(productId?: string) {
  revalidateTag('products', 'max');
  revalidatePath('/');
  revalidatePath('/category/all');
  revalidatePath('/admin/products');
  revalidatePath('/admin/categories');
  if (productId) {
    revalidatePath(`/product/${productId}`);
  }
}

export async function createProduct(
  data: ProductInput
): Promise<{ success: boolean; error?: string }> {
  try {
    await assertAdmin();
  } catch (err: any) {
    return { success: false, error: err.message || 'Unauthorized' };
  }

  const adminSupabase = createAdminClient();
  const payload = {
    title: data.title,
    description: data.description,
    price: data.price,
    stock: data.stock,
    category_id: data.category_id,
    images: data.images,
    ...(data.mrp !== undefined ? { mrp: data.mrp } : {}),
  };

  let { error } = await adminSupabase.from('products').insert(payload);

  // Graceful fallback if DB hasn't added the `mrp` column yet
  if (error && error.message?.toLowerCase().includes('mrp')) {
    const { mrp: _ignored, ...fallbackPayload } = payload as any;
    const retry = await adminSupabase.from('products').insert(fallbackPayload);
    error = retry.error;
  }

  if (error) {
    return { success: false, error: error.message };
  }

  revalidateStoreAndAdmin();
  return { success: true };
}

export async function updateProduct(
  id: string,
  data: ProductInput
): Promise<{ success: boolean; error?: string }> {
  try {
    await assertAdmin();
  } catch (err: any) {
    return { success: false, error: err.message || 'Unauthorized' };
  }

  const adminSupabase = createAdminClient();
  const payload = {
    title: data.title,
    description: data.description,
    price: data.price,
    stock: data.stock,
    category_id: data.category_id,
    images: data.images,
    ...(data.mrp !== undefined ? { mrp: data.mrp } : {}),
  };

  let { error } = await adminSupabase.from('products').update(payload).eq('id', id);

  if (error && error.message?.toLowerCase().includes('mrp')) {
    const { mrp: _ignored, ...fallbackPayload } = payload as any;
    const retry = await adminSupabase.from('products').update(fallbackPayload).eq('id', id);
    error = retry.error;
  }

  if (error) {
    return { success: false, error: error.message };
  }

  revalidateStoreAndAdmin(id);
  return { success: true };
}

export async function deleteProduct(
  id: string
): Promise<{ success: boolean; error?: string }> {
  try {
    await assertAdmin();
  } catch (err: any) {
    return { success: false, error: err.message || 'Unauthorized' };
  }

  const adminSupabase = createAdminClient();

  const { error } = await adminSupabase.from('products').delete().eq('id', id);

  if (error) {
    return { success: false, error: error.message };
  }

  revalidateStoreAndAdmin(id);
  return { success: true };
}

export async function bulkCreateProducts(
  products: ProductInput[]
): Promise<{ success: boolean; error?: string; created?: number; failed?: number }> {
  try {
    await assertAdmin();
  } catch (err: any) {
    return {
      success: false,
      error: err.message || 'Unauthorized',
      created: 0,
      failed: products.length,
    };
  }

  const adminSupabase = createAdminClient();

  let { error, data } = await adminSupabase
    .from('products')
    .insert(products)
    .select();

  if (error && error.message?.toLowerCase().includes('mrp')) {
    const withoutMrp = products.map(({ mrp: _ignored, ...rest }) => rest);
    const retry = await adminSupabase.from('products').insert(withoutMrp).select();
    error = retry.error;
    data = retry.data;
  }

  if (error) {
    return { success: false, error: error.message, created: 0, failed: products.length };
  }

  revalidateStoreAndAdmin();
  return { success: true, created: data?.length || 0, failed: 0 };
}

export async function createCategory(
  name: string
): Promise<{ success: boolean; error?: string }> {
  try {
    await assertAdmin();
  } catch (err: any) {
    return { success: false, error: err.message || 'Unauthorized' };
  }

  const trimmed = name.trim();
  if (!trimmed) {
    return { success: false, error: 'Category name is required' };
  }

  const adminSupabase = createAdminClient();
  const { error } = await adminSupabase.from('categories').insert({ name: trimmed });

  if (error) {
    return { success: false, error: error.message };
  }

  revalidateStoreAndAdmin();
  return { success: true };
}

export async function updateCategory(
  id: string,
  name: string
): Promise<{ success: boolean; error?: string }> {
  try {
    await assertAdmin();
  } catch (err: any) {
    return { success: false, error: err.message || 'Unauthorized' };
  }

  const trimmed = name.trim();
  if (!trimmed) {
    return { success: false, error: 'Category name is required' };
  }

  const adminSupabase = createAdminClient();
  const { error } = await adminSupabase
    .from('categories')
    .update({ name: trimmed })
    .eq('id', id);

  if (error) {
    return { success: false, error: error.message };
  }

  revalidateStoreAndAdmin();
  return { success: true };
}

export async function deleteCategory(
  id: string
): Promise<{ success: boolean; error?: string }> {
  try {
    await assertAdmin();
  } catch (err: any) {
    return { success: false, error: err.message || 'Unauthorized' };
  }

  const adminSupabase = createAdminClient();
  const { error } = await adminSupabase.from('categories').delete().eq('id', id);

  if (error) {
    return { success: false, error: error.message };
  }

  revalidateStoreAndAdmin();
  return { success: true };
}
