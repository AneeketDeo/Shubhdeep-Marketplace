import { getProductById, getRelatedProducts, getDiscountPercentage } from '@/lib/actions/products';
import { notFound } from 'next/navigation';
import Image from 'next/image';
import Link from 'next/link';
import { AddToCartButton } from '@/components/AddToCartButton';
import { ProductCard } from '@/components/ProductCard';

type PageProps = {
  params: Promise<{ id: string }>;
};

export default async function ProductDetailPage({ params }: PageProps) {
  const { id } = await params;
  const product = await getProductById(id);

  if (!product) {
    notFound();
  }

  const relatedProducts = await getRelatedProducts(id, product.category_id);
  const discountPct = getDiscountPercentage(product.price, product.mrp);
  const hasDiscount = discountPct > 0 && product.mrp;

  return (
    <div className="container mx-auto px-4 py-8">
      <div className="text-sm mb-6 flex items-center gap-2 text-slate-600 dark:text-slate-300">
        <Link href="/" className="hover:underline">
          Home
        </Link>
        <span>/</span>
        {product.category ? (
          <>
            <Link href={`/category/${product.category.id}`} className="hover:underline">
              {product.category.name}
            </Link>
            <span>/</span>
          </>
        ) : null}
        <span className="font-medium truncate">{product.title}</span>
      </div>

      <div className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-6 md:p-8 shadow-sm grid grid-cols-1 md:grid-cols-2 gap-8 mb-12">
        {/* Product Images */}
        <div className="space-y-4">
          <div className="relative h-96 w-full bg-slate-50 border border-gray-100 rounded-xl overflow-hidden">
            <Image
              src={product.images?.[0] || '/placeholder-product.svg'}
              alt={product.title}
              fill
              className="object-contain p-4"
              priority
            />
            {hasDiscount && (
              <span className="absolute top-3 left-3 bg-emerald-600 text-white text-xs font-bold px-3 py-1 rounded-full">
                {discountPct}% OFF
              </span>
            )}
          </div>
          {product.images && product.images.length > 1 && (
            <div className="grid grid-cols-3 gap-4">
              {product.images.slice(1, 4).map((image, idx) => (
                <div
                  key={idx}
                  className="relative h-24 w-full bg-slate-50 rounded-lg overflow-hidden border border-gray-200"
                >
                  <Image
                    src={image}
                    alt={`${product.title} ${idx + 2}`}
                    fill
                    loading="lazy"
                    className="object-contain p-1.5"
                  />
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Product Info */}
        <div className="flex flex-col justify-between">
          <div>
            {product.category?.name && (
              <span className="inline-block text-xs font-semibold uppercase tracking-wider text-indigo-700 bg-indigo-50 px-2.5 py-1 rounded-full mb-3">
                {product.category.name}
              </span>
            )}
            <h1 className="text-3xl md:text-4xl font-bold mb-4 text-gray-900">
              {product.title}
            </h1>

            <div className="flex items-baseline gap-3 flex-wrap mb-6">
              <p className="text-3xl font-bold text-indigo-900">
                ₹{product.price.toFixed(2)}
              </p>
              {hasDiscount && (
                <>
                  <span className="text-lg text-gray-400 line-through">
                    MRP ₹{product.mrp!.toFixed(2)}
                  </span>
                  <span className="text-sm font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full">
                    Save ₹{(product.mrp! - product.price).toFixed(2)} ({discountPct}% OFF)
                  </span>
                </>
              )}
            </div>

            <div className="mb-6 space-y-3">
              <p className="text-gray-700 leading-relaxed">{product.description}</p>
              <div>
                <span
                  className={`inline-block text-xs font-semibold px-3 py-1 rounded-full ${
                    product.stock > 0
                      ? 'bg-emerald-50 text-emerald-800'
                      : 'bg-red-50 text-red-700'
                  }`}
                >
                  {product.stock > 0 ? `${product.stock} in stock` : 'Out of stock'}
                </span>
              </div>
            </div>
          </div>

          <AddToCartButton product={product} />
        </div>
      </div>

      {/* Related Products */}
      {relatedProducts.length > 0 && (
        <section>
          <h2 className="text-2xl font-bold mb-6">Related Products</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-6">
            {relatedProducts.map((relatedProduct) => (
              <ProductCard key={relatedProduct.id} product={relatedProduct} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
