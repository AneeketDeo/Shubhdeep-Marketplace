import { NextRequest, NextResponse } from 'next/server';
import { read, utils } from 'xlsx';
import { bulkCreateProducts } from '@/lib/actions/admin';
import { getCategories } from '@/lib/actions/products';
import { getCurrentUser, isAdminEmail } from '@/lib/actions/auth';
import { createRequestId, logAppEvent } from '@/lib/utils/logger';
import {
  ProductVariantOptions,
  parseVariantListInput,
  sanitizeVariantOptions,
} from '@/lib/utils/variants';

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();

    if (!user || !(await isAdminEmail(user.email))) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const formData = await req.formData();
    const file = formData.get('file') as File;

    if (!file) {
      return NextResponse.json(
        { error: 'No file provided' },
        { status: 400 }
      );
    }

    const fileName = file.name.toLowerCase();
    if (!fileName.endsWith('.xlsx') && !fileName.endsWith('.xls')) {
      return NextResponse.json(
        { error: 'Invalid file type. Please upload an Excel file (.xlsx or .xls)' },
        { status: 400 }
      );
    }

    const buffer = await file.arrayBuffer();
    const workbook = read(buffer, { type: 'buffer' });

    const sheetName = workbook.SheetNames[0];
    if (!sheetName) {
      return NextResponse.json(
        { error: 'Excel workbook contains no sheets' },
        { status: 400 }
      );
    }
    const worksheet = workbook.Sheets[sheetName];

    const data = utils.sheet_to_json(worksheet, { raw: false });

    if (!Array.isArray(data) || data.length === 0) {
      return NextResponse.json(
        { error: 'Excel file is empty or invalid' },
        { status: 400 }
      );
    }

    const categories = await getCategories();
    const categoryMap = new Map(
      categories.map((cat) => [cat.name.toLowerCase().trim(), cat.id])
    );

    const products: Array<{
      title: string;
      description: string;
      price: number;
      mrp?: number | null;
      stock: number;
      category_id: string;
      images: string[];
      variants?: ProductVariantOptions | null;
    }> = [];

    const errors: string[] = [];

    for (let i = 0; i < data.length; i++) {
      const rawRow = data[i] as Record<string, unknown>;
      const rowNum = i + 2;

      const row: Record<string, string> = {};
      for (const [k, v] of Object.entries(rawRow)) {
        row[k.trim().toLowerCase()] = String(v ?? '').trim();
      }

      const title = row['title'] || '';
      const description = row['description'] || '';
      const priceStr = (row['price'] || '0').replace(/^[₹$]\s*/, '').replace(/,/g, '');
      const mrpRaw = (row['mrp'] || '').replace(/^[₹$]\s*/, '').replace(/,/g, '');
      const stockStr = (row['stock'] || '0').replace(/,/g, '');
      const categoryName = row['category'] || row['category_id'] || '';

      if (!title) {
        errors.push(`Row ${rowNum}: Title is required`);
        continue;
      }

      if (!description) {
        errors.push(`Row ${rowNum}: Description is required`);
        continue;
      }

      const price = Number(priceStr);
      if (!Number.isFinite(price) || price <= 0) {
        errors.push(`Row ${rowNum}: Invalid price "${row['price'] || ''}"`);
        continue;
      }

      let mrp: number | null = null;
      if (mrpRaw !== '') {
        const parsedMrp = Number(mrpRaw);
        if (!Number.isFinite(parsedMrp) || parsedMrp < price) {
          errors.push(`Row ${rowNum}: MRP ("${row['mrp']}") must be >= selling price (${price})`);
          continue;
        }
        mrp = parsedMrp;
      }

      const stock = Number(stockStr);
      if (!Number.isInteger(stock) || stock < 0) {
        errors.push(`Row ${rowNum}: Invalid stock "${row['stock'] || ''}"`);
        continue;
      }

      if (!categoryName) {
        errors.push(`Row ${rowNum}: Category is required`);
        continue;
      }

      let categoryId = categoryName;

      if (!categoryName.match(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i)) {
        const foundCategory = categoryMap.get(categoryName.toLowerCase());
        if (!foundCategory) {
          errors.push(`Row ${rowNum}: Category "${categoryName}" not found`);
          continue;
        }
        categoryId = foundCategory;
      } else {
        const categoryExists = categories.some((cat) => cat.id === categoryId);
        if (!categoryExists) {
          errors.push(`Row ${rowNum}: Category ID "${categoryId}" not found`);
          continue;
        }
      }

      const colorsRaw = row['variant_colors'] || row['colors'] || '';
      const sizesRaw = row['variant_sizes'] || row['sizes'] || '';
      const stylesRaw = row['variant_styles'] || row['styles'] || '';
      const variants = sanitizeVariantOptions({
        colors: parseVariantListInput(colorsRaw),
        sizes: parseVariantListInput(sizesRaw),
        styles: parseVariantListInput(stylesRaw),
      });

      products.push({
        title,
        description,
        price,
        ...(mrp !== null ? { mrp } : {}),
        stock,
        category_id: categoryId,
        images: [],
        ...(variants ? { variants } : {}),
      });
    }

    if (errors.length > 0 && products.length === 0) {
      return NextResponse.json(
        {
          error: 'Validation failed',
          details: errors,
        },
        { status: 400 }
      );
    }

    if (products.length > 0) {
      const result = await bulkCreateProducts(products);

      if (!result.success) {
        return NextResponse.json(
          {
            error: result.error || 'Failed to create products',
            created: result.created || 0,
            failed: result.failed || products.length,
            validationErrors: errors.length > 0 ? errors : undefined,
          },
          { status: 500 }
        );
      }

      await logAppEvent({
        level: 'info',
        category: 'admin',
        event: 'admin.bulk_upload.completed',
        message: `Bulk uploaded ${result.created || 0} product(s)`,
        requestId: createRequestId(),
        userId: user.id,
        actorEmail: user.email,
        metadata: { created: result.created || 0, skippedRows: errors.length },
      });

      return NextResponse.json({
        success: true,
        created: result.created || 0,
        failed: errors.length,
        validationErrors: errors.length > 0 ? errors : undefined,
        message: `Successfully created ${result.created} product(s)${errors.length > 0 ? `, ${errors.length} row(s) had errors` : ''}`,
      });
    }

    return NextResponse.json(
      { error: 'No valid products to create', details: errors },
      { status: 400 }
    );
  } catch (error: any) {
    await logAppEvent({
      level: 'error',
      category: 'admin',
      event: 'admin.bulk_upload.failed',
      message: error?.message || 'Failed to process Excel file',
      requestId: createRequestId(),
    });
    return NextResponse.json(
      { error: error.message || 'Failed to process Excel file' },
      { status: 500 }
    );
  }
}
