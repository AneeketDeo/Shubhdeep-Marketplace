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
import {
  ProductCatalogMetadata,
  sanitizeCatalogMetadata,
} from '@/lib/utils/productMetadata';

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

    const MAX_EXCEL_BYTES = 5 * 1024 * 1024;
    if (file.size > MAX_EXCEL_BYTES) {
      return NextResponse.json(
        { error: 'Excel file exceeds the 5 MB safety limit' },
        { status: 413 }
      );
    }

    const buffer = await file.arrayBuffer();
    const sig = new Uint8Array(buffer.slice(0, 4));
    const isZipXlsx = sig[0] === 0x50 && sig[1] === 0x4b && sig[2] === 0x03 && sig[3] === 0x04;
    const isOleXls = sig[0] === 0xd0 && sig[1] === 0xcf && sig[2] === 0x11 && sig[3] === 0xe0;
    if (sig.length < 4 || (!isZipXlsx && !isOleXls)) {
      return NextResponse.json(
        { error: 'Invalid Excel binary header. Please upload a genuine .xlsx or .xls workbook' },
        { status: 400 }
      );
    }

    const MAX_BULK_ROWS = 1000;
    const workbook = read(buffer, { type: 'buffer', sheetRows: MAX_BULK_ROWS + 2 });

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

    if (data.length > MAX_BULK_ROWS) {
      return NextResponse.json(
        { error: `Excel file exceeds ${MAX_BULK_ROWS} rows. Please split into smaller batches.` },
        { status: 400 }
      );
    }

    const categories = await getCategories();
    const categoryMap = new Map(
      categories.map((cat) => [cat.name.toLowerCase().trim(), cat.id])
    );

    const products: Array<
      {
        title: string;
        description: string;
        price: number;
        mrp?: number | null;
        stock: number;
        category_id: string;
        images: string[];
        variants?: ProductVariantOptions | null;
      } & ProductCatalogMetadata
    > = [];

    const errors: string[] = [];

    for (let i = 0; i < data.length; i++) {
      const rawRow = data[i] as Record<string, unknown>;
      const rowNum = i + 2;

      const row: Record<string, string> = Object.create(null);
      for (const [k, v] of Object.entries(rawRow)) {
        const cleanKey = k.trim().toLowerCase();
        if (cleanKey === '__proto__' || cleanKey === 'constructor' || cleanKey === 'prototype') {
          continue;
        }
        row[cleanKey] = String(v ?? '').trim();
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

      const meta = sanitizeCatalogMetadata({
        sku: row['sku'] || row['product_code'] || row['code'],
        subcategory: row['subcategory'] || row['sub_category'] || row['sub-category'],
        brand: row['brand'] || row['manufacturer'],
        publication: row['publication'] || row['publisher'],
        author: row['author'],
        isbn: row['isbn'] || row['isbn_13'] || row['isbn13'],
        edition: row['edition'],
        subject: row['subject'],
        language: row['language'],
        pack_size: row['pack_size'] || row['pages'] || row['pack'],
        material: row['material'],
        binding: row['binding'],
        grade_level: row['grade_level'] || row['grade'] || row['class'],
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
        ...(meta || {}),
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
      const combinedErrors = [
        ...errors,
        ...(Array.isArray(result.duplicateErrors) ? result.duplicateErrors : []),
      ];

      if (!result.success) {
        return NextResponse.json(
          {
            error: result.error || 'Failed to create products',
            created: result.created || 0,
            failed: (result.failed || 0) + errors.length,
            validationErrors: combinedErrors.length > 0 ? combinedErrors : undefined,
          },
          { status: 400 }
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
        metadata: {
          created: result.created || 0,
          skippedRows: combinedErrors.length,
        },
      });

      return NextResponse.json({
        success: true,
        created: result.created || 0,
        failed: combinedErrors.length,
        validationErrors: combinedErrors.length > 0 ? combinedErrors : undefined,
        message: `Successfully created ${result.created} product(s)${combinedErrors.length > 0 ? `, ${combinedErrors.length} row(s) skipped (validation/duplicate)` : ''}`,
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
