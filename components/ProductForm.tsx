'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useRouter } from 'next/navigation';
import Image from 'next/image';
import { BookOpen, CheckCircle2, CopyPlus, Sparkles, X } from 'lucide-react';
import { Product, Category } from '@/lib/types/database';
import { createProduct, updateProduct } from '@/lib/actions/admin';
import { processProductImageInBrowser } from '@/lib/utils/productImageProcessor';
import { useAppAuth } from '@/components/Providers';
import { useAdminHarness } from '@/components/AdminHarnessProvider';
import { matchCategoryOption } from '@/lib/utils/geminiLiveHarness';
import { VoiceProductAssistant } from '@/components/VoiceProductAssistant';
import { ExtractedProductFields } from '@/lib/utils/voiceProductAi';
import {
  buildAutofillPatchFromProduct,
  findAutofillProductMatches,
} from '@/lib/utils/productAutofill';
import {
  hasConfiguredVariants,
  parseVariantListInput,
  sanitizeVariantOptions,
} from '@/lib/utils/variants';
import {
  generateProductSku,
  getSuggestedSubcategories,
  sanitizeCatalogMetadata,
} from '@/lib/utils/productMetadata';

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
    subcategory: z.string().max(64).optional(),
    sku: z.string().max(48).optional(),
    brand: z.string().max(64).optional(),
    publication: z.string().max(96).optional(),
    author: z.string().max(96).optional(),
    isbn: z.string().max(32).optional(),
    edition: z.string().max(48).optional(),
    subject: z.string().max(64).optional(),
    language: z.string().max(40).optional(),
    pack_size: z.string().max(48).optional(),
    material: z.string().max(64).optional(),
    binding: z.string().max(48).optional(),
    grade_level: z.string().max(48).optional(),
  })
  .refine((data) => data.mrp === undefined || data.mrp >= data.price, {
    message: 'MRP must be greater than or equal to selling price',
    path: ['mrp'],
  });

type ProductFormData = z.infer<typeof productSchema>;

type ProductFormProps = {
  product?: Product;
  categories: Category[];
  prefillFields?: ExtractedProductFields | null;
  existingProducts?: Product[];
};

export function ProductForm({
  product,
  categories,
  prefillFields,
  existingProducts = [],
}: ProductFormProps) {
  const router = useRouter();
  const { showToast } = useAppAuth();
  const harness = useAdminHarness();
  const formElementRef = useRef<HTMLFormElement | null>(null);
  const [loading, setLoading] = useState(false);
  const [serverError, setServerError] = useState('');
  const [images, setImages] = useState<string[]>(product?.images || []);
  const imagesRef = useRef<string[]>(images);
  imagesRef.current = images;
  const [availableCategories, setAvailableCategories] = useState<Category[]>(categories);
  const availableCategoriesRef = useRef<Category[]>(availableCategories);
  availableCategoriesRef.current = availableCategories;

  useEffect(() => {
    setAvailableCategories((prev) => {
      const merged = new Map<string, Category>();
      for (const c of categories) merged.set(c.id, c);
      for (const c of prev) {
        if (!merged.has(c.id)) merged.set(c.id, c);
      }
      return Array.from(merged.values());
    });
  }, [categories]);
  const [uploading, setUploading] = useState(false);
  const [replaceExistingImages, setReplaceExistingImages] = useState(false);
  const [imageNotices, setImageNotices] = useState<Array<{ type: 'warning' | 'error'; text: string }>>([]);

  const [autofillOpen, setAutofillOpen] = useState(false);
  const [autofillSource, setAutofillSource] = useState<Product | null>(null);
  const [autofillSaveMode, setAutofillSaveMode] = useState<'new_copy' | 'update_existing'>(
    'new_copy'
  );
  const titleWrapperRef = useRef<HTMLDivElement | null>(null);

  // Off / empty by default: admin explicitly enables variants only when needed
  const [enableVariants, setEnableVariants] = useState<boolean>(
    hasConfiguredVariants(product?.variants)
  );
  const [colorsInput, setColorsInput] = useState<string>(
    product?.variants?.colors?.join(', ') || ''
  );
  const [sizesInput, setSizesInput] = useState<string>(
    product?.variants?.sizes?.join(', ') || ''
  );
  const [stylesInput, setStylesInput] = useState<string>(
    product?.variants?.styles?.join(', ') || ''
  );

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
          subcategory: product.subcategory || '',
          sku: product.sku || '',
          brand: product.brand || '',
          publication: product.publication || '',
          author: product.author || '',
          isbn: product.isbn || '',
          edition: product.edition || '',
          subject: product.subject || '',
          language: product.language || '',
          pack_size: product.pack_size || '',
          material: product.material || '',
          binding: product.binding || '',
          grade_level: product.grade_level || '',
        }
      : {
          title: prefillFields?.title || '',
          description: prefillFields?.description || '',
          price: prefillFields?.price ?? (undefined as unknown as number),
          mrp: prefillFields?.mrp ?? undefined,
          stock: prefillFields?.stock ?? (undefined as unknown as number),
          category_id: prefillFields?.category_id || '',
          subcategory: prefillFields?.subcategory || '',
          sku: prefillFields?.sku || '',
          brand: prefillFields?.brand || '',
          publication: prefillFields?.publication || '',
          author: prefillFields?.author || '',
          isbn: prefillFields?.isbn || '',
          edition: '',
          subject: prefillFields?.subject || '',
          language: prefillFields?.language || '',
          pack_size: prefillFields?.pack_size || '',
          material: '',
          binding: '',
          grade_level: '',
        },
  });

  const watchedTitle = watch('title');
  const watchedPrice = watch('price');
  const watchedMrp = watch('mrp');
  const watchedCategoryId = watch('category_id');
  const selectedCategory = availableCategories.find((c) => c.id === watchedCategoryId);
  const suggestedSubcategories = getSuggestedSubcategories(selectedCategory?.name);

  const categoryNameById = useMemo(
    () => new Map(availableCategories.map((c) => [c.id, c.name])),
    [availableCategories]
  );

  const autofillSuggestions = useMemo(() => {
    if (product || existingProducts.length === 0) return [];
    return findAutofillProductMatches(watchedTitle || '', existingProducts, 6);
  }, [product, existingProducts, watchedTitle]);

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        titleWrapperRef.current &&
        !titleWrapperRef.current.contains(event.target as Node)
      ) {
        setAutofillOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const handleApplyAutofill = (source: Product) => {
    const patch = buildAutofillPatchFromProduct(source);
    const fieldOpts = { shouldValidate: true, shouldDirty: true };

    setValue('title', patch.title, fieldOpts);
    setValue('description', patch.description, fieldOpts);
    setValue('price', patch.price, fieldOpts);
    if (patch.mrp !== undefined) {
      setValue('mrp', patch.mrp, fieldOpts);
    } else {
      setValue('mrp', undefined, { shouldDirty: true });
    }
    setValue('stock', patch.stock, fieldOpts);
    setValue('category_id', patch.category_id, fieldOpts);
    setValue('subcategory', patch.subcategory, { shouldDirty: true });
    setValue('sku', patch.sku, { shouldDirty: true });
    setValue('brand', patch.brand, { shouldDirty: true });
    setValue('publication', patch.publication, { shouldDirty: true });
    setValue('author', patch.author, { shouldDirty: true });
    setValue('isbn', patch.isbn, { shouldDirty: true });
    setValue('edition', patch.edition, { shouldDirty: true });
    setValue('subject', patch.subject, { shouldDirty: true });
    setValue('language', patch.language, { shouldDirty: true });
    setValue('pack_size', patch.pack_size, { shouldDirty: true });
    setValue('material', patch.material, { shouldDirty: true });
    setValue('binding', patch.binding, { shouldDirty: true });
    setValue('grade_level', patch.grade_level, { shouldDirty: true });

    setImages(patch.images);
    setEnableVariants(patch.enableVariants);
    setColorsInput(patch.colorsInput);
    setSizesInput(patch.sizesInput);
    setStylesInput(patch.stylesInput);

    setAutofillSource(source);
    setAutofillSaveMode('new_copy');
    setAutofillOpen(false);
    setServerError('');
    showToast(`Populated all fields from "${source.title}".`, { type: 'success' });
  };

  const handleMakeVariantCopy = () => {
    if (!autofillSource) return;
    const catName = categoryNameById.get(autofillSource.category_id) || 'SD';
    const nextTitle = watchedTitle?.trim() === autofillSource.title
      ? `${autofillSource.title} (Variant)`
      : watchedTitle || `${autofillSource.title} (Variant)`;
    setValue('title', nextTitle, { shouldValidate: true, shouldDirty: true });
    setValue('sku', generateProductSku(nextTitle, catName), { shouldDirty: true });
    setValue('isbn', '', { shouldDirty: true });
    setAutofillSaveMode('new_copy');
    showToast('Prepared unique Title & SKU for creating a new product variant.', {
      type: 'info',
    });
  };

  const previewDiscount =
    watchedMrp && watchedPrice && watchedMrp > watchedPrice
      ? Math.round(((watchedMrp - watchedPrice) / watchedMrp) * 100)
      : 0;

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    const shouldReplace =
      replaceExistingImages &&
      images.length > 0 &&
      window.confirm(
        `Replace all ${images.length} existing image(s) with the new upload(s)? Unreferenced files in storage will be cleaned up when you save.`
      );

    if (replaceExistingImages && images.length > 0 && !shouldReplace) {
      setReplaceExistingImages(false);
      e.target.value = '';
      return;
    }

    setUploading(true);
    setImageNotices([]);
    const notices: Array<{ type: 'warning' | 'error'; text: string }> = [];
    const uploadedUrls: string[] = [];

    try {
      for (const rawFile of Array.from(files)) {
        let previewToRevoke = '';
        try {
          const processed = await processProductImageInBrowser(rawFile);
          previewToRevoke = processed.previewUrl;

          if (processed.isLowResolution && processed.lowResolutionWarning) {
            notices.push({
              type: 'warning',
              text: `${rawFile.name}: ${processed.lowResolutionWarning}`,
            });
          }

          const formData = new FormData();
          formData.append('file', processed.file);
          formData.append('productId', 'draft');

          const res = await fetch('/api/admin/products/upload-image', {
            method: 'POST',
            body: formData,
          });
          const payload = (await res.json().catch(() => ({}))) as {
            publicUrl?: string;
            error?: string;
          };

          if (!res.ok || !payload.publicUrl) {
            throw new Error(payload.error || `Upload failed (${res.status})`);
          }
          uploadedUrls.push(payload.publicUrl);
        } catch (fileErr: unknown) {
          const msg =
            fileErr instanceof Error ? fileErr.message : `Failed to process "${rawFile.name}"`;
          notices.push({ type: 'error', text: msg });
        } finally {
          if (previewToRevoke) {
            URL.revokeObjectURL(previewToRevoke);
          }
        }
      }

      if (uploadedUrls.length > 0) {
        if (shouldReplace) {
          setImages(uploadedUrls);
          setReplaceExistingImages(false);
          showToast(`Replaced existing images with ${uploadedUrls.length} photo(s)!`, {
            type: 'success',
          });
        } else {
          setImages((prev) => [
            ...prev,
            ...uploadedUrls.filter((u) => !prev.includes(u)),
          ]);
          showToast(`Uploaded ${uploadedUrls.length} image(s) (appended)!`, {
            type: 'success',
          });
        }
      } else if (notices.some((n) => n.type === 'error')) {
        const firstErr = notices.find((n) => n.type === 'error');
        showToast(firstErr?.text || 'No valid images were uploaded.', { type: 'error' });
      }
      setImageNotices(notices);
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const removeImage = (index: number) => {
    const targetUrl = images[index];
    if (!targetUrl) return;
    if (
      !window.confirm(
        'Remove this image from the product? If no other product uses this file, it will be cleaned up from storage when saved.'
      )
    ) {
      return;
    }
    setImages(images.filter((_, i) => i !== index));
  };

  const handleGenerateSku = () => {
    const generated = generateProductSku(
      watchedTitle || 'ITEM',
      selectedCategory?.name || 'SD'
    );
    setValue('sku', generated, { shouldDirty: true });
  };

  const onSubmit = async (data: ProductFormData) => {
    setServerError('');

    const configuredVariants = enableVariants
      ? sanitizeVariantOptions({
          colors: parseVariantListInput(colorsInput),
          sizes: parseVariantListInput(sizesInput),
          styles: parseVariantListInput(stylesInput),
        })
      : null;

    const catalogMeta = sanitizeCatalogMetadata(data);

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
        variants: configuredVariants,
        ...(catalogMeta || {}),
      };

      const targetEditId =
        product?.id ||
        (autofillSource && autofillSaveMode === 'update_existing'
          ? autofillSource.id
          : null);

      if (targetEditId) {
        const result = await updateProduct(targetEditId, payload);
        if (result.success) {
          showToast('Product updated!', { type: 'success' });
          router.push('/admin/products');
          router.refresh();
        } else {
          setServerError(result.error || 'Failed to update product');
          showToast(result.error || 'Failed to update product', { type: 'error' });
        }
      } else {
        const result = await createProduct(payload);
        if (result.success) {
          showToast('Product created!', { type: 'success' });
          router.push('/admin/products');
          router.refresh();
        } else {
          setServerError(result.error || 'Failed to create product');
          showToast(result.error || 'Failed to create product', { type: 'error' });
        }
      }
    } catch (error: any) {
      setServerError(error.message || 'An error occurred');
      showToast(error.message || 'An error occurred', { type: 'error' });
    } finally {
      setLoading(false);
    }
  };

  const applyLiveOrVoicePatch = (
    raw: Record<string, unknown>
  ): {
    updatedFields: string[];
    selectedCategory: { id: string; name: string } | null;
    unmatchedCategoryRequested?: string;
    availableCategories: Array<{ id: string; name: string }>;
  } => {
    const updatedFields: string[] = [];
    const replaceEmptyOnly = Boolean(raw.replaceEmptyOnly);

    const shouldSetStr = (key: keyof ProductFormData, val: unknown): string | null => {
      if (typeof val !== 'string' || !val.trim()) return null;
      if (replaceEmptyOnly && String(watch(key) || '').trim()) return null;
      return val.trim();
    };

    const stringKeys: Array<keyof ProductFormData> = [
      'title',
      'description',
      'subcategory',
      'sku',
      'brand',
      'publication',
      'author',
      'isbn',
      'edition',
      'subject',
      'language',
      'pack_size',
      'material',
      'binding',
      'grade_level',
    ];

    for (const key of stringKeys) {
      const next = shouldSetStr(key, raw[key]);
      if (next !== null) {
        setValue(key, next, {
          shouldDirty: true,
          shouldValidate: key === 'title' || key === 'description',
        });
        updatedFields.push(key);
      }
    }

    if (typeof raw.price === 'number' && Number.isFinite(raw.price) && raw.price > 0) {
      if (!replaceEmptyOnly || !watch('price')) {
        setValue('price', raw.price, { shouldValidate: true, shouldDirty: true });
        updatedFields.push('price');
      }
    }
    if (typeof raw.mrp === 'number' && Number.isFinite(raw.mrp) && raw.mrp > 0) {
      if (!replaceEmptyOnly || !watch('mrp')) {
        setValue('mrp', raw.mrp, { shouldValidate: true, shouldDirty: true });
        updatedFields.push('mrp');
      }
    }
    if (typeof raw.stock === 'number' && Number.isFinite(raw.stock) && raw.stock >= 0) {
      if (!replaceEmptyOnly || watch('stock') === undefined) {
        setValue('stock', Math.floor(raw.stock), { shouldValidate: true, shouldDirty: true });
        updatedFields.push('stock');
      }
    }

    const requestedCategoryLabel =
      (typeof raw.category_name === 'string' && raw.category_name.trim()) ||
      (typeof raw.category_id === 'string' && raw.category_id.trim()) ||
      '';
    const matchedCategory = matchCategoryOption(
      availableCategoriesRef.current,
      raw.category_id,
      raw.category_name
    );
    let unmatchedCategoryRequested: string | undefined;

    if (matchedCategory && (!replaceEmptyOnly || !watch('category_id'))) {
      setValue('category_id', matchedCategory.id, { shouldValidate: true, shouldDirty: true });
      updatedFields.push('category_id');
    } else if (requestedCategoryLabel) {
      unmatchedCategoryRequested = requestedCategoryLabel;
    }

    const variantUpdates = [
      typeof raw.colors === 'string' && raw.colors.trim() ? ('colors' as const) : null,
      typeof raw.sizes === 'string' && raw.sizes.trim() ? ('sizes' as const) : null,
      typeof raw.styles === 'string' && raw.styles.trim() ? ('styles' as const) : null,
    ].filter(Boolean);
    if (variantUpdates.length > 0) {
      setEnableVariants(true);
      if (typeof raw.colors === 'string' && raw.colors.trim()) {
        setColorsInput(raw.colors.trim());
        updatedFields.push('colors');
      }
      if (typeof raw.sizes === 'string' && raw.sizes.trim()) {
        setSizesInput(raw.sizes.trim());
        updatedFields.push('sizes');
      }
      if (typeof raw.styles === 'string' && raw.styles.trim()) {
        setStylesInput(raw.styles.trim());
        updatedFields.push('styles');
      }
    }

    const currentCatId = matchedCategory?.id || watch('category_id');
    const resolvedCat =
      availableCategoriesRef.current.find((c) => c.id === currentCatId) || null;

    return {
      updatedFields,
      selectedCategory: resolvedCat ? { id: resolvedCat.id, name: resolvedCat.name } : null,
      ...(unmatchedCategoryRequested ? { unmatchedCategoryRequested } : {}),
      availableCategories: availableCategoriesRef.current.map((c) => ({
        id: c.id,
        name: c.name,
      })),
    };
  };

  const applyVoiceFields = (fields: ExtractedProductFields) => {
    applyLiveOrVoicePatch(fields as unknown as Record<string, unknown>);
  };

  const bridgeActionsRef = useRef({
    fillFields: applyLiveOrVoicePatch,
    applyAutofill: handleApplyAutofill,
    generateSku: handleGenerateSku,
  });
  bridgeActionsRef.current = {
    fillFields: applyLiveOrVoicePatch,
    applyAutofill: handleApplyAutofill,
    generateSku: handleGenerateSku,
  };

  useEffect(() => {
    if (!harness) return;
    harness.registerProductFormBridge({
      fillFields: (fields) => {
        const res = bridgeActionsRef.current.fillFields(fields);
        if (res.updatedFields.length > 0) {
          showToast(`Gemini 4 Live updated ${res.updatedFields.length} field(s).`, { type: 'info' });
        }
        return res;
      },
      syncCategoryOption: (cat: { id: string; name: string }, selectNow = true) => {
        const nextCat: Category = {
          id: cat.id,
          name: cat.name,
          created_at: new Date().toISOString(),
        };
        setAvailableCategories((prev) => {
          if (prev.some((c) => c.id === nextCat.id)) return prev;
          return [...prev, nextCat];
        });
        if (!availableCategoriesRef.current.some((c) => c.id === nextCat.id)) {
          availableCategoriesRef.current = [...availableCategoriesRef.current, nextCat];
        }
        if (selectNow) {
          setValue('category_id', nextCat.id, { shouldValidate: true, shouldDirty: true });
          showToast(`Created & selected category "${nextCat.name}".`, { type: 'success' });
        }
        return { synced: true, selected: selectNow, category: nextCat };
      },
      triggerAutofill: (query) => {
        const matches = findAutofillProductMatches(query, existingProducts, 1);
        if (!matches[0]) {
          return { matchedTitle: null, message: `No existing product matched "${query}".` };
        }
        bridgeActionsRef.current.applyAutofill(matches[0]);
        return {
          matchedTitle: matches[0].title,
          message: `Populated form fields from "${matches[0].title}".`,
        };
      },
      generateSku: () => {
        bridgeActionsRef.current.generateSku();
        return { sku: String(watch('sku') || '') };
      },
      addImageUrl: (publicUrl: string) => {
        const clean = (publicUrl || '').trim();
        const currentCount = imagesRef.current.length;
        if (!clean) return { added: false, count: currentCount };
        const alreadyPresent = imagesRef.current.includes(clean);
        setImages((prev) => (prev.includes(clean) ? prev : [...prev, clean]));
        showToast('Attached web image to ProductForm.', { type: 'success' });
        return { added: true, count: alreadyPresent ? currentCount : currentCount + 1 };
      },
      submitForm: () => {
        if (!formElementRef.current) {
          return { submitted: false, message: 'Product form is not currently mounted.' };
        }
        formElementRef.current.requestSubmit();
        return { submitted: true, message: 'Submitted ProductForm for validation & save.' };
      },
    });
    harness.registerAdminPageBridge({
      routeKey: product ? 'products_edit' : 'products_new',
      pageTitle: product ? `Edit Product: ${product.title}` : 'Add New Product',
      getSnapshot: () => ({
        mode: product ? 'edit' : 'create',
        productId: product?.id || null,
        title: watch('title') || '',
        price: watch('price') ?? null,
        mrp: watch('mrp') ?? null,
        stock: watch('stock') ?? null,
        sku: watch('sku') || '',
        brand: watch('brand') || '',
        categoryId: watch('category_id') || '',
        categoryName:
          availableCategoriesRef.current.find((c) => c.id === watch('category_id'))?.name || null,
        subcategory: watch('subcategory') || '',
        imagesCount: imagesRef.current.length,
        availableCategories: availableCategoriesRef.current.map((c) => ({
          id: c.id,
          name: c.name,
        })),
      }),
    });
    return () => {
      harness.registerProductFormBridge(null);
      harness.registerAdminPageBridge(null);
    };
  }, [existingProducts, harness, product, setValue, showToast, watch]);

  const parsedColors = enableVariants ? parseVariantListInput(colorsInput) : [];
  const parsedSizes = enableVariants ? parseVariantListInput(sizesInput) : [];
  const parsedStyles = enableVariants ? parseVariantListInput(stylesInput) : [];

  return (
    <div>
      {!product && (
        <VoiceProductAssistant
          categories={categories}
          onApplyFields={applyVoiceFields}
        />
      )}
      <form
        ref={formElementRef}
        onSubmit={handleSubmit(onSubmit)}
        className="max-w-3xl bg-white text-gray-900 border border-gray-200 rounded-2xl p-5 sm:p-6 shadow-sm space-y-6"
      >
        {serverError && (
          <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800 font-medium">
            {serverError}
          </div>
        )}

        {autofillSource && !product && (
          <div className="p-3.5 rounded-xl bg-indigo-50 border border-indigo-200 text-xs sm:text-sm text-indigo-950 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold">
                <CheckCircle2 className="h-4 w-4 text-indigo-700 shrink-0" />
                <span>
                  Autofilled from existing product: &quot;{autofillSource.title}&quot; (Stock:{' '}
                  {autofillSource.stock}, Price: Rs {autofillSource.price})
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setAutofillSource(null);
                  setAutofillSaveMode('new_copy');
                }}
                className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-slate-900"
              >
                <X className="h-3.5 w-3.5" />
                Clear Autofill
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleMakeVariantCopy}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold border transition ${
                  autofillSaveMode === 'new_copy'
                    ? 'bg-indigo-900 text-white border-indigo-900'
                    : 'bg-white text-indigo-900 border-indigo-300 hover:bg-indigo-100'
                }`}
              >
                <CopyPlus className="h-3.5 w-3.5" />
                Save as New Variant (Auto-unique SKU)
              </button>
              <button
                type="button"
                onClick={() => setAutofillSaveMode('update_existing')}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold border transition ${
                  autofillSaveMode === 'update_existing'
                    ? 'bg-emerald-700 text-white border-emerald-700'
                    : 'bg-white text-emerald-800 border-emerald-300 hover:bg-emerald-50'
                }`}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                Update Existing Product Instead
              </button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="sm:col-span-2 relative" ref={titleWrapperRef}>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-sm font-medium text-gray-900">
                Unique Product Title
              </label>
              {!product && existingProducts.length > 0 && (
                <span className="text-[11px] text-indigo-700 font-medium">
                  Type to autofill from {existingProducts.length} catalog item(s)
                </span>
              )}
            </div>
            <input
              {...register('title')}
              onFocus={() => {
                if (!product && (watchedTitle || '').trim().length >= 2) {
                  setAutofillOpen(true);
                }
              }}
              onChange={(e) => {
                register('title').onChange(e);
                if (!product) {
                  setAutofillOpen(e.target.value.trim().length >= 2);
                }
              }}
              placeholder="e.g. Classmate Pulse A4 Spiral Notebook 300 Pages"
              autoComplete="off"
              className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-gray-900 bg-white"
            />

            {!product && autofillOpen && autofillSuggestions.length > 0 && (
              <div className="absolute left-0 right-0 top-full mt-1.5 z-30 bg-white border border-indigo-200 rounded-2xl shadow-xl overflow-hidden max-h-80 overflow-y-auto">
                <div className="px-3.5 py-2 bg-indigo-50/80 border-b border-indigo-100 flex items-center justify-between text-[11px] font-semibold text-indigo-900">
                  <span>Existing Catalog Matches (Click to populate all fields)</span>
                  <button
                    type="button"
                    onClick={() => setAutofillOpen(false)}
                    className="text-slate-500 hover:text-slate-800"
                  >
                    Close
                  </button>
                </div>
                <div className="divide-y divide-gray-100">
                  {autofillSuggestions.map((match) => (
                    <button
                      key={match.id}
                      type="button"
                      onClick={() => handleApplyAutofill(match)}
                      className="w-full text-left px-3.5 py-2.5 hover:bg-indigo-50/70 transition flex items-center gap-3"
                    >
                      <div className="w-10 h-10 rounded-lg border border-gray-200 bg-slate-50 shrink-0 overflow-hidden flex items-center justify-center">
                        {match.images?.[0] ? (
                          <Image
                            src={match.images[0]}
                            alt={match.title}
                            width={40}
                            height={40}
                            unoptimized
                            className="w-full h-full object-contain"
                          />
                        ) : (
                          <BookOpen className="h-4 w-4 text-slate-400" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-gray-900 truncate">
                          {match.title}
                        </p>
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-gray-600 mt-0.5">
                          <span>{categoryNameById.get(match.category_id) || 'Catalog'}</span>
                          {match.subcategory && <span>- {match.subcategory}</span>}
                          {match.sku && (
                            <span className="font-mono text-indigo-700">SKU: {match.sku}</span>
                          )}
                          <span>Price: Rs {match.price}</span>
                          {match.mrp && <span>MRP: Rs {match.mrp}</span>}
                          <span>Stock: {match.stock}</span>
                        </div>
                      </div>
                      <span className="shrink-0 text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-indigo-100 text-indigo-800">
                        Autofill
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {errors.title && (
              <p className="text-red-500 text-sm mt-1">{errors.title.message}</p>
            )}
          </div>

          <div>
            <label className="block text-sm font-medium mb-1 text-gray-900">
              SKU / Product Code (Unique)
            </label>
            <div className="flex gap-1.5">
              <input
                {...register('sku')}
                placeholder="e.g. NB-CLM-300"
                className="w-full px-3 py-2.5 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-gray-900 bg-white text-sm uppercase"
              />
              <button
                type="button"
                onClick={handleGenerateSku}
                title="Auto-generate unique SKU"
                className="px-2.5 py-2 rounded-xl border border-indigo-200 bg-indigo-50 text-indigo-800 hover:bg-indigo-100 text-xs font-semibold shrink-0 inline-flex items-center gap-1"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Auto
              </button>
            </div>
          </div>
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

        {/* Category + Subcategory */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium mb-1 text-gray-900">Category</label>
            <select
              {...register('category_id')}
              value={watchedCategoryId || ''}
              onChange={(e) =>
                setValue('category_id', e.target.value, {
                  shouldValidate: true,
                  shouldDirty: true,
                })
              }
              className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-gray-900 bg-white"
            >
              <option value="">Select a category</option>
              {availableCategories.map((category) => (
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
            <label className="block text-sm font-medium mb-1 text-gray-900">
              Subcategory (Optional)
            </label>
            <input
              {...register('subcategory')}
              list="sd-subcategory-suggestions"
              placeholder="e.g. Gel Pens, Spiral Bound, Exam & Competitive Prep"
              className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-gray-900 bg-white"
            />
            <datalist id="sd-subcategory-suggestions">
              {suggestedSubcategories.map((sub) => (
                <option key={sub} value={sub} />
              ))}
            </datalist>
          </div>
        </div>

        {/* Book & Stationery Specifications */}
        <div className="border border-indigo-100 rounded-2xl p-4 sm:p-5 bg-indigo-50/40 space-y-4">
          <div className="flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-indigo-800 shrink-0" />
            <div>
              <h3 className="text-sm font-bold text-gray-900">
                Book &amp; Stationery Attributes (Optional)
              </h3>
              <p className="text-xs text-gray-600">
                Add Publication, Author &amp; ISBN for books, or Brand, Pack Size &amp; Material for
                stationery.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                Publication / Publisher (Books)
              </label>
              <input
                {...register('publication')}
                placeholder="e.g. NCERT, Nirali, Arihant"
                className="w-full px-3 py-2 text-sm border border-gray-300 rounded-xl bg-white text-gray-900"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                Author (Books)
              </label>
              <input
                {...register('author')}
                placeholder="e.g. R.D. Sharma"
                className="w-full px-3 py-2 text-sm border border-gray-300 rounded-xl bg-white text-gray-900"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                ISBN (Unique Book ID)
              </label>
              <input
                {...register('isbn')}
                placeholder="e.g. 978-9354512345"
                className="w-full px-3 py-2 text-sm border border-gray-300 rounded-xl bg-white text-gray-900"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                Edition / Year
              </label>
              <input
                {...register('edition')}
                placeholder="e.g. 2026 Revised Edition"
                className="w-full px-3 py-2 text-sm border border-gray-300 rounded-xl bg-white text-gray-900"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                Subject / Topic
              </label>
              <input
                {...register('subject')}
                placeholder="e.g. Secretarial Practice"
                className="w-full px-3 py-2 text-sm border border-gray-300 rounded-xl bg-white text-gray-900"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                Language
              </label>
              <input
                {...register('language')}
                placeholder="e.g. English, Hindi, Marathi"
                className="w-full px-3 py-2 text-sm border border-gray-300 rounded-xl bg-white text-gray-900"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                Brand / Manufacturer (Stationery)
              </label>
              <input
                {...register('brand')}
                placeholder="e.g. Classmate, Camlin, Hauser"
                className="w-full px-3 py-2 text-sm border border-gray-300 rounded-xl bg-white text-gray-900"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                Pack Size / Page Count
              </label>
              <input
                {...register('pack_size')}
                placeholder="e.g. Pack of 10 / 200 Pages"
                className="w-full px-3 py-2 text-sm border border-gray-300 rounded-xl bg-white text-gray-900"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                Material / Paper GSM
              </label>
              <input
                {...register('material')}
                placeholder="e.g. 80 GSM Bright Paper"
                className="w-full px-3 py-2 text-sm border border-gray-300 rounded-xl bg-white text-gray-900"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                Binding / Tip / Finish
              </label>
              <input
                {...register('binding')}
                placeholder="e.g. Spiral, Hardcover, 0.5mm Tip"
                className="w-full px-3 py-2 text-sm border border-gray-300 rounded-xl bg-white text-gray-900"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                Grade / Academic Level
              </label>
              <input
                {...register('grade_level')}
                placeholder="e.g. Std 12, FYBCom, All Ages"
                className="w-full px-3 py-2 text-sm border border-gray-300 rounded-xl bg-white text-gray-900"
              />
            </div>
          </div>
        </div>

        {/* Optional Product Variants (disabled by default) */}
        <div className="border border-gray-200 rounded-2xl p-4 bg-slate-50 space-y-3">
          <label className="flex items-start gap-2.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={enableVariants}
              onChange={(e) => setEnableVariants(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-gray-300 text-indigo-900 focus:ring-indigo-500"
            />
            <div>
              <span className="text-sm font-semibold text-gray-900 block">
                Add Product Variants (Optional)
              </span>
              <span className="text-xs text-gray-600">
                Leave unchecked for standard products. Enable only if shoppers should pick Colors,
                Sizes/Packs, or Styles (e.g. Handmade Paper colors).
              </span>
            </div>
          </label>

          {enableVariants && (
            <div className="space-y-3 pt-2 border-t border-gray-200">
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  Colors (comma separated, optional)
                </label>
                <input
                  type="text"
                  value={colorsInput}
                  onChange={(e) => setColorsInput(e.target.value)}
                  placeholder="e.g. Ivory White, Crimson Red, Royal Blue"
                  className="w-full px-3 py-2 text-sm border border-gray-300 rounded-xl bg-white text-gray-900"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  Sizes / Packs (comma separated, optional)
                </label>
                <input
                  type="text"
                  value={sizesInput}
                  onChange={(e) => setSizesInput(e.target.value)}
                  placeholder="e.g. A4, A3, Pack of 10"
                  className="w-full px-3 py-2 text-sm border border-gray-300 rounded-xl bg-white text-gray-900"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  Styles / Types (comma separated, optional)
                </label>
                <input
                  type="text"
                  value={stylesInput}
                  onChange={(e) => setStylesInput(e.target.value)}
                  placeholder="e.g. Ruled, Unruled, Squared"
                  className="w-full px-3 py-2 text-sm border border-gray-300 rounded-xl bg-white text-gray-900"
                />
              </div>

              {(parsedColors.length > 0 || parsedSizes.length > 0 || parsedStyles.length > 0) && (
                <div className="flex flex-wrap gap-1.5 pt-1 text-[11px]">
                  {parsedColors.map((c) => (
                    <span key={`c-${c}`} className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-800 font-medium">
                      Color: {c}
                    </span>
                  ))}
                  {parsedSizes.map((s) => (
                    <span key={`s-${s}`} className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 font-medium">
                      Size: {s}
                    </span>
                  ))}
                  {parsedStyles.map((st) => (
                    <span key={`st-${st}`} className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 font-medium">
                      Style: {st}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div>
          <label className="block text-sm font-medium mb-1 text-gray-900">
            Images (Optional){' '}
            <span className="text-xs font-normal text-gray-500">
              — JPEG, PNG, WebP up to 4 MB; fitted onto square white canvas
            </span>
          </label>
          <input
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
            onChange={handleImageUpload}
            disabled={uploading}
            className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-gray-900 bg-white"
          />
          {images.length > 0 && (
            <label className="mt-2 inline-flex items-center gap-2 text-xs text-gray-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={replaceExistingImages}
                onChange={(e) => setReplaceExistingImages(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-gray-300 text-indigo-900 focus:ring-indigo-500"
              />
              Replace existing images on next upload (default appends without replacing)
            </label>
          )}
          {uploading && (
            <p className="text-sm text-indigo-700 mt-1.5 font-medium">
              Processing &amp; uploading images securely...
            </p>
          )}
          {imageNotices.length > 0 && (
            <div className="mt-2 space-y-1.5">
              {imageNotices.map((notice, idx) => (
                <div
                  key={`${notice.type}-${idx}`}
                  className={`text-xs px-3 py-2 rounded-xl border ${
                    notice.type === 'error'
                      ? 'bg-red-50 border-red-200 text-red-700'
                      : 'bg-amber-50 border-amber-200 text-amber-800'
                  }`}
                >
                  {notice.text}
                </div>
              ))}
            </div>
          )}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mt-4">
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

        <div className="flex flex-wrap gap-3 sm:gap-4">
          <button
            type="submit"
            disabled={loading}
            className="bg-indigo-900 text-white px-6 py-2.5 rounded-xl font-semibold hover:bg-indigo-800 disabled:bg-gray-400 disabled:cursor-not-allowed transition"
          >
            {loading
              ? 'Saving...'
              : product || (autofillSource && autofillSaveMode === 'update_existing')
                ? 'Update Product'
                : 'Create Product'}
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
