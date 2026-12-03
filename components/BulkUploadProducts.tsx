'use client';

import { useState } from 'react';
import { Upload, X, CheckCircle, AlertCircle, Download } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { utils, writeFile } from 'xlsx';
import { useAppAuth } from '@/components/Providers';

type BulkUploadProductsProps = {
  initialOpen?: boolean;
};

export function BulkUploadProducts({ initialOpen = false }: BulkUploadProductsProps) {
  const router = useRouter();
  const { showToast } = useAppAuth();
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [result, setResult] = useState<{
    success: boolean;
    message?: string;
    created?: number;
    failed?: number;
    validationErrors?: string[];
    error?: string;
  } | null>(null);
  const [showModal, setShowModal] = useState(initialOpen);

  const handleDownloadTemplate = () => {
    const sampleRows = [
      {
        sku: 'NB-CLASS-200',
        title: 'Classic Ruled Notebook A5',
        description: '200 pages 80 GSM ruled hardcover notebook',
        price: 149,
        mrp: 199,
        stock: 50,
        category: 'Notebooks',
        subcategory: 'Single Line Ruled',
        brand: 'Classmate',
        publication: '',
        author: '',
        isbn: '',
        edition: '',
        subject: '',
        language: 'English',
        pack_size: '200 Pages',
        material: '80 GSM Paper',
        binding: 'Hardbound',
        grade_level: 'School & College',
      },
      {
        sku: 'BK-NIR-SP12',
        title: 'Secretarial Practice MLQ Std 12',
        description: 'Board exam most likely questions & solved model papers',
        price: 185,
        mrp: 220,
        stock: 35,
        category: 'Books',
        subcategory: 'Solved Papers & MLQ',
        brand: '',
        publication: 'Nirali Prakashan',
        author: 'Prof. A. Kulkarni',
        isbn: '9789354512345',
        edition: '2026 Edition',
        subject: 'Secretarial Practice',
        language: 'English',
        pack_size: '264 Pages',
        material: '70 GSM Maplitho',
        binding: 'Paperback',
        grade_level: 'Std 12 Commerce',
      },
    ];
    const worksheet = utils.json_to_sheet(sampleRows);
    const workbook = utils.book_new();
    utils.book_append_sheet(workbook, worksheet, 'Products');
    writeFile(workbook, 'shubhdeep-bulk-products-template.xlsx');
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    if (selectedFile) {
      setFile(selectedFile);
      setResult(null);
    }
  };

  const handleUpload = async () => {
    if (!file) {
      showToast('Please select an Excel file', { type: 'error' });
      return;
    }

    setUploading(true);
    setResult(null);

    try {
      const formData = new FormData();
      formData.append('file', file);

      const response = await fetch('/api/admin/products/bulk-upload', {
        method: 'POST',
        body: formData,
      });

      const data = await response.json();

      if (response.ok) {
        setResult({
          success: true,
          message: data.message,
          created: data.created,
          failed: data.failed,
          validationErrors: data.validationErrors,
        });
        showToast(data.message || 'Bulk upload completed!', { type: 'success' });
        router.refresh();
      } else {
        setResult({
          success: false,
          error: data.error || 'Upload failed',
          created: data.created,
          failed: data.failed,
          validationErrors: data.details || data.validationErrors,
        });
      }
    } catch (error: any) {
      setResult({
        success: false,
        error: error.message || 'Failed to upload file',
      });
    } finally {
      setUploading(false);
    }
  };

  const reset = () => {
    setFile(null);
    setResult(null);
    setShowModal(false);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setShowModal(true)}
        className="bg-emerald-600 text-white px-4 py-2 rounded-xl font-semibold hover:bg-emerald-700 flex items-center gap-2 transition"
      >
        <Upload className="h-5 w-5" />
        Bulk Upload Products
      </button>

      {showModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white text-gray-900 rounded-2xl p-6 max-w-2xl w-full max-h-[90vh] overflow-y-auto shadow-xl">
            <div className="flex justify-between items-center mb-4">
              <h2 className="text-2xl font-bold text-gray-900">Bulk Upload Products</h2>
              <button
                type="button"
                onClick={reset}
                className="text-gray-500 hover:text-gray-700"
              >
                <X className="h-6 w-6" />
              </button>
            </div>

            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 bg-indigo-50 border border-indigo-100 rounded-xl p-3">
                <span className="text-xs text-indigo-900 font-medium">
                  Need the exact column format? Download the sample Excel template.
                </span>
                <button
                  type="button"
                  onClick={handleDownloadTemplate}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-900 text-white text-xs font-semibold hover:bg-indigo-800 transition"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download Template (.xlsx)
                </button>
              </div>

              <div>
                <label className="block text-sm font-medium mb-2 text-gray-900">
                  Excel File (.xlsx or .xls)
                </label>
                <input
                  type="file"
                  accept=".xlsx,.xls"
                  onChange={handleFileChange}
                  disabled={uploading}
                  className="w-full px-4 py-2 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 text-gray-900 bg-white"
                />
                <p className="text-xs text-gray-600 mt-2">
                  Required columns: <strong>title, description, price, stock, category</strong> (name or ID).
                  Optional: <strong>mrp, sku, subcategory, brand, publication, author, isbn, edition, subject, language, pack_size, material, binding, grade_level</strong>.
                </p>
                <p className="text-xs text-gray-500 mt-1">
                  Duplicate titles, SKUs, or ISBNs (both inside the sheet and against existing catalog items) are automatically skipped and reported.
                </p>
              </div>

              {file && (
                <div className="bg-gray-50 p-3 rounded-xl text-gray-900 border border-gray-200">
                  <p className="text-sm">
                    <strong>Selected file:</strong> {file.name}
                  </p>
                  <p className="text-xs text-gray-600">
                    Size: {(file.size / 1024).toFixed(2)} KB
                  </p>
                </div>
              )}

              {result && (
                <div
                  className={`p-4 rounded-xl ${
                    result.success
                      ? 'bg-emerald-50 border border-emerald-200'
                      : 'bg-red-50 border border-red-200'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    {result.success ? (
                      <CheckCircle className="h-5 w-5 text-emerald-600 mt-0.5" />
                    ) : (
                      <AlertCircle className="h-5 w-5 text-red-600 mt-0.5" />
                    )}
                    <div className="flex-1">
                      <p
                        className={`font-medium ${
                          result.success ? 'text-emerald-800' : 'text-red-800'
                        }`}
                      >
                        {result.success
                          ? result.message || 'Upload successful!'
                          : result.error || 'Upload failed'}
                      </p>
                      {result.created !== undefined && (
                        <p className="text-sm text-gray-700 mt-1">
                          Created: {result.created} | Failed: {result.failed || 0}
                        </p>
                      )}
                      {result.validationErrors &&
                        result.validationErrors.length > 0 && (
                          <div className="mt-3">
                            <p className="text-sm font-medium text-gray-800 mb-2">
                              Validation Errors:
                            </p>
                            <ul className="text-xs text-gray-700 space-y-1 max-h-40 overflow-y-auto">
                              {result.validationErrors.map((error, index) => (
                                <li key={index} className="list-disc list-inside">
                                  {error}
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                    </div>
                  </div>
                </div>
              )}

              <div className="flex gap-4">
                <button
                  type="button"
                  onClick={handleUpload}
                  disabled={!file || uploading}
                  className="bg-emerald-600 text-white px-6 py-2.5 rounded-xl font-semibold hover:bg-emerald-700 disabled:bg-gray-400 disabled:cursor-not-allowed flex-1 transition"
                >
                  {uploading ? 'Uploading...' : 'Upload Products'}
                </button>
                <button
                  type="button"
                  onClick={reset}
                  disabled={uploading}
                  className="bg-gray-200 text-gray-800 px-6 py-2.5 rounded-xl font-semibold hover:bg-gray-300 disabled:bg-gray-100 transition"
                >
                  {result?.success ? 'Close' : 'Cancel'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
