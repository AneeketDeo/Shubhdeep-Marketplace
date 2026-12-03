import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, isAdminEmail } from '@/lib/actions/auth';
import { createProduct } from '@/lib/actions/admin';
import { getProducts } from '@/lib/actions/products';
import { sanitizeVariantOptions } from '@/lib/utils/variants';
import { sanitizeCatalogMetadata } from '@/lib/utils/productMetadata';

const variantSchema = z
  .object({
    colors: z.array(z.string().trim().min(1)).optional(),
    sizes: z.array(z.string().trim().min(1)).optional(),
    styles: z.array(z.string().trim().min(1)).optional(),
  })
  .nullable()
  .optional();

const createProductApiSchema = z
  .object({
    title: z.string().trim().min(1, 'Title is required'),
    description: z.string().trim().min(1, 'Description is required'),
    price: z.number().positive('Price must be greater than 0'),
    mrp: z.number().positive().nullable().optional(),
    stock: z.number().int().min(0, 'Stock cannot be negative'),
    category_id: z.string().min(1, 'Category is required'),
    images: z.array(z.string().min(1)).min(1, 'At least one image URL is required'),
    variants: variantSchema,
    sku: z.string().trim().max(48).nullable().optional(),
    subcategory: z.string().trim().max(64).nullable().optional(),
    brand: z.string().trim().max(64).nullable().optional(),
    publication: z.string().trim().max(96).nullable().optional(),
    author: z.string().trim().max(96).nullable().optional(),
    isbn: z.string().trim().max(32).nullable().optional(),
    edition: z.string().trim().max(48).nullable().optional(),
    subject: z.string().trim().max(64).nullable().optional(),
    language: z.string().trim().max(40).nullable().optional(),
    pack_size: z.string().trim().max(48).nullable().optional(),
    material: z.string().trim().max(64).nullable().optional(),
    binding: z.string().trim().max(48).nullable().optional(),
    grade_level: z.string().trim().max(48).nullable().optional(),
  })
  .refine((data) => data.mrp === undefined || data.mrp === null || data.mrp >= data.price, {
    message: 'MRP must be greater than or equal to selling price',
    path: ['mrp'],
  });

export async function GET() {
  const user = await getCurrentUser();
  if (!user || !(await isAdminEmail(user.email))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const products = await getProducts({ includeOutOfStock: true });
  return NextResponse.json({ products });
}

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !(await isAdminEmail(user.email))) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const parsed = createProductApiSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid product payload' },
        { status: 400 }
      );
    }

    const variants = sanitizeVariantOptions(parsed.data.variants);
    const meta = sanitizeCatalogMetadata(parsed.data);

    const result = await createProduct({
      title: parsed.data.title,
      description: parsed.data.description,
      price: parsed.data.price,
      mrp: parsed.data.mrp ?? null,
      stock: parsed.data.stock,
      category_id: parsed.data.category_id,
      images: parsed.data.images,
      variants,
      ...(meta || {}),
    });

    if (!result.success) {
      const isDuplicate = Boolean(
        result.error && result.error.toLowerCase().includes('duplicate')
      );
      return NextResponse.json(
        { error: result.error || 'Failed to create product' },
        { status: isDuplicate ? 409 : 500 }
      );
    }

    return NextResponse.json(
      { success: true, variants, ...(meta ? { metadata: meta } : {}) },
      { status: 201 }
    );
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request' }, { status: 400 });
  }
}
