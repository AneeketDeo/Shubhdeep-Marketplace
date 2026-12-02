'use server';

import { revalidatePath, revalidateTag } from 'next/cache';
import { createAdminClient } from '@/lib/supabase/admin';
import { assertAdmin } from '@/lib/actions/auth';
import {
  ProductVariantOptions,
  sanitizeVariantOptions,
} from '@/lib/utils/variants';
import {
  saveBulkProductVariants,
  saveProductVariantsEntry,
} from '@/lib/actions/variantsStore';

export type ProductInput = {
  title: string;
  description: string;
  price: number;
  mrp?: number | null;
  stock: number;
  category_id: string;
  images: string[];
  variants?: ProductVariantOptions | null;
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

function isMissingColumnError(error: { message?: string } | null | undefined, col: string): boolean {
  const msg = (error?.message || '').toLowerCase();
  return msg.includes(col.toLowerCase()) && (msg.includes('column') || msg.includes('schema cache'));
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
  const sanitizedVariants = sanitizeVariantOptions(data.variants);
  const payload = {
    title: data.title,
    description: data.description,
    price: data.price,
    stock: data.stock,
    category_id: data.category_id,
    images: data.images,
    ...(data.mrp !== undefined ? { mrp: data.mrp } : {}),
    ...(sanitizedVariants ? { variants: sanitizedVariants } : {}),
  };

  let { error } = await adminSupabase.from('products').insert(payload);

  // Graceful fallback if DB hasn't added `variants` or `mrp` column yet
  if (error && (isMissingColumnError(error, 'variants') || error.message?.toLowerCase().includes('mrp'))) {
    const fallbackPayload: Record<string, unknown> = {
      title: data.title,
      description: data.description,
      price: data.price,
      stock: data.stock,
      category_id: data.category_id,
      images: data.images,
    };
    if (data.mrp !== undefined && !error.message?.toLowerCase().includes('mrp')) {
      fallbackPayload.mrp = data.mrp;
    }
    const retry = await adminSupabase.from('products').insert(fallbackPayload);
    error = retry.error;
  }

  if (error) {
    return { success: false, error: error.message };
  }

  if (sanitizedVariants) {
    try {
      const { data: latestRow } = await adminSupabase
        .from('products')
        .select('id')
        .eq('title', data.title)
        .order('created_at', { ascending: false })
        .limit(1)
        .single();
      if (latestRow?.id) {
        await saveProductVariantsEntry(latestRow.id, sanitizedVariants);
      }
    } catch {
      // Safe fallback when mocked or offline
    }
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
  const sanitizedVariants = sanitizeVariantOptions(data.variants);
  const payload = {
    title: data.title,
    description: data.description,
    price: data.price,
    stock: data.stock,
    category_id: data.category_id,
    images: data.images,
    ...(data.mrp !== undefined ? { mrp: data.mrp } : {}),
    variants: sanitizedVariants,
  };

  let { error } = await adminSupabase.from('products').update(payload).eq('id', id);

  if (error && (isMissingColumnError(error, 'variants') || error.message?.toLowerCase().includes('mrp'))) {
    const fallbackPayload: Record<string, unknown> = {
      title: data.title,
      description: data.description,
      price: data.price,
      stock: data.stock,
      category_id: data.category_id,
      images: data.images,
    };
    if (data.mrp !== undefined && !error.message?.toLowerCase().includes('mrp')) {
      fallbackPayload.mrp = data.mrp;
    }
    const retry = await adminSupabase.from('products').update(fallbackPayload).eq('id', id);
    error = retry.error;
  }

  if (error) {
    return { success: false, error: error.message };
  }

  await saveProductVariantsEntry(id, sanitizedVariants);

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

  await saveProductVariantsEntry(id, null);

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
  const normalizedRows = products.map((p) => {
    const sanitizedVariants = sanitizeVariantOptions(p.variants);
    return {
      title: p.title,
      description: p.description,
      price: p.price,
      stock: p.stock,
      category_id: p.category_id,
      images: p.images,
      ...(p.mrp !== undefined ? { mrp: p.mrp } : {}),
      ...(sanitizedVariants ? { variants: sanitizedVariants } : {}),
    };
  });

  let { error, data } = await adminSupabase
    .from('products')
    .insert(normalizedRows)
    .select();

  if (
    error &&
    (isMissingColumnError(error, 'variants') || error.message?.toLowerCase().includes('mrp'))
  ) {
    const stripMrp = error.message?.toLowerCase().includes('mrp');
    const stripped = normalizedRows.map((row) => {
      const copy: Record<string, unknown> = { ...row };
      delete copy.variants;
      if (stripMrp) delete copy.mrp;
      return copy;
    });
    const retry = await adminSupabase.from('products').insert(stripped).select();
    error = retry.error;
    data = retry.data;
  }

  if (error) {
    return { success: false, error: error.message, created: 0, failed: products.length };
  }

  if (Array.isArray(data)) {
    const entries = data.map((createdRow: { id: string }, index: number) => ({
      id: createdRow.id,
      variants: products[index]?.variants ?? null,
    }));
    await saveBulkProductVariants(entries);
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
