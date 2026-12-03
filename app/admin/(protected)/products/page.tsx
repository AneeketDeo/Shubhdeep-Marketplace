import { getProducts, getDiscountPercentage } from '@/lib/actions/products';
import Link from 'next/link';
import Image from 'next/image';
import { Plus } from 'lucide-react';
import { ProductActions } from '@/components/ProductActions';
import { LazyBulkUpload } from '@/components/LazyBulkUpload';

export default async function AdminProductsPage() {
  const products = await getProducts({ includeOutOfStock: true });

  return (
    <div className="p-4 sm:p-6 md:p-8">
      <div className="flex flex-wrap justify-between items-center gap-3 sm:gap-4 mb-6">
        <h1 className="text-2xl sm:text-3xl font-bold">Products</h1>
        <div className="flex flex-wrap gap-2.5 sm:gap-3">
          <LazyBulkUpload />
          <Link
            href="/admin/products/new"
            className="bg-indigo-900 text-white px-4 py-2 rounded-xl font-semibold hover:bg-indigo-800 flex items-center gap-2 transition text-sm"
          >
            <Plus className="h-5 w-5" />
            Add Product
          </Link>
        </div>
      </div>

      <div className="bg-white text-gray-900 border border-gray-200 rounded-2xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px]">
          <thead className="bg-gray-50">
            <tr>
              <th className="px-6 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">
                Image
              </th>
              <th className="px-6 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">
                Title
              </th>
              <th className="px-6 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">
                Price / MRP
              </th>
              <th className="px-6 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">
                Stock
              </th>
              <th className="px-6 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">
                Actions
              </th>
            </tr>
          </thead>
          <tbody className="bg-white divide-y divide-gray-200">
            {products.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-6 py-8 text-center text-gray-600">
                  No products found. Add a product or bulk upload an Excel sheet.
                </td>
              </tr>
            ) : (
              products.map((product) => {
                const discountPct = getDiscountPercentage(product.price, product.mrp);
                return (
                  <tr key={product.id}>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <div className="relative h-16 w-16 bg-slate-50 border border-gray-100 rounded-lg overflow-hidden">
                        <Image
                          src={product.images?.[0] || '/placeholder-product.svg'}
                          alt={product.title}
                          fill
                          unoptimized
                          className="object-contain p-1"
                        />
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <div className="text-sm font-semibold text-gray-900">
                        {product.title}
                      </div>
                      <div className="text-xs text-gray-600 line-clamp-1">
                        {product.description}
                      </div>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                      <span className="font-semibold">₹{product.price.toFixed(2)}</span>
                      {discountPct > 0 && product.mrp && (
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span className="text-xs text-gray-400 line-through">
                            ₹{product.mrp.toFixed(2)}
                          </span>
                          <span className="text-[10px] font-bold bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded">
                            {discountPct}% OFF
                          </span>
                        </div>
                      )}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                      {product.stock === 0 ? (
                        <span className="px-2 py-1 rounded-full text-xs font-semibold bg-red-100 text-red-800">
                          Out of stock
                        </span>
                      ) : (
                        product.stock
                      )}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm font-medium">
                      <ProductActions product={product} />
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
