import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import XLSX from 'xlsx';

const ROOT = process.cwd();
const DOCS_DIR = path.join(ROOT, 'docs');
const JSON_REPORT_PATH = path.join(DOCS_DIR, '.vitest-results.json');
const EXCEL_OUTPUT_PATH = path.join(DOCS_DIR, 'Shubhdeep-Marketplace-Test-Cases.xlsx');

fs.mkdirSync(DOCS_DIR, { recursive: true });

// Run Vitest with JSON reporter
let vitestExitCode = 0;
try {
  execSync(
    `npx vitest run --reporter=default --reporter=json --outputFile="${JSON_REPORT_PATH}"`,
    { stdio: 'inherit', cwd: ROOT }
  );
} catch {
  vitestExitCode = 1;
}

if (!fs.existsSync(JSON_REPORT_PATH)) {
  console.error('Vitest JSON report was not generated.');
  process.exit(1);
}

const report = JSON.parse(fs.readFileSync(JSON_REPORT_PATH, 'utf8'));
const executedAt = new Date().toISOString();

const CASE_METADATA = {
  'adds items, tracks quantity, and calculates price & MRP savings': {
    side: 'User',
    module: 'Cart Store',
    type: 'Unit',
    preconditions: 'Empty cart; product price 150, MRP 200, stock 5',
    steps: 'Call addItem(product, 2)',
    expected: 'Item added with qty 2, subtotal 300, MRP total 400',
  },
  'clamps quantity to remaining stock and rejects when max stock is in cart': {
    side: 'User',
    module: 'Cart Stock Check',
    type: 'Unit',
    preconditions: 'Product stock = 3',
    steps: 'Add qty 10 then add qty 1 more',
    expected: 'Clamped to 3; second add rejected with Max Stock error',
  },
  'rejects out-of-stock products': {
    side: 'User',
    module: 'Cart Stock Check',
    type: 'Unit',
    preconditions: 'Product stock = 0',
    steps: 'Call addItem on out-of-stock product',
    expected: 'Returns ok=false with out-of-stock reason',
  },
  'clamps updateQuantity to stock and removes item when <= 0': {
    side: 'User',
    module: 'Cart Store',
    type: 'Unit',
    preconditions: 'Product stock = 4 in cart',
    steps: 'Update qty to 99, then update qty to 0',
    expected: 'Clamped to 4, then removed from cart when <= 0',
  },
  'calculates discount percentage accurately': {
    side: 'User',
    module: 'MRP & Discount',
    type: 'Unit',
    preconditions: 'Price and optional MRP values',
    steps: 'Call getDiscountPercentage(price, mrp)',
    expected: 'Returns 25% for 150/200 and 0% when MRP <= price or null',
  },
  'filters discounted products and sorts by highest discount': {
    side: 'User',
    module: 'Product Filters',
    type: 'Integration',
    preconditions: 'Supabase product query with min/max price, discountOnly, discount_desc',
    steps: 'Call getProducts with filter options',
    expected: 'Applies price bounds, filters discounted items, sorts highest % first',
  },
  'computes bounded Damerau-Levenshtein edit distance accurately': {
    side: 'User',
    module: 'Fuzzy Search',
    type: 'Unit',
    preconditions: 'Query word and target word',
    steps: 'Call editDistance with maxDist=2',
    expected: 'Returns 1 for 1-char typo, Infinity beyond maxDist',
  },
  'matches typos, prefixes, and out-of-order multi-word queries': {
    side: 'User',
    module: 'Fuzzy Search',
    type: 'Unit',
    preconditions: 'Stationery catalog with notebooks, pens, pencils',
    steps: 'Search "notebok", "pensil", "a5 notebook", and invalid token',
    expected: 'Ranks fuzzy matches accurately and returns [] for unmatched queries',
  },
  'searches 1,000 catalog items under 50ms': {
    side: 'User',
    module: 'Search Performance',
    type: 'Unit',
    preconditions: '1,000-item product catalog',
    steps: 'Measure fuzzySearchProducts("fountan pen", 8)',
    expected: 'Finds target product in < 50ms',
  },
  'returns cached fast search results from /api/products/search': {
    side: 'User',
    module: 'Search API',
    type: 'Integration',
    preconditions: 'Catalog indexed in searchProductsFast',
    steps: 'GET /api/products/search?q=notebok&limit=6',
    expected: 'HTTP 200 with ranked results and s-maxage Cache-Control header',
  },
  'rejects order creation when user is not signed in': {
    side: 'User',
    module: 'Checkout Auth',
    type: 'Integration',
    preconditions: 'Unauthenticated session',
    steps: 'Call createOrder with cart items',
    expected: 'Rejected with sign-in required error',
  },
  'creates COD order using DB authoritative prices and decrements stock': {
    side: 'User',
    module: 'Checkout & Orders',
    type: 'Integration',
    preconditions: 'Authenticated user, tampered client price=1 vs DB price=250',
    steps: 'Call createOrder with qty 2 and COD',
    expected: 'Order created with DB total 500 and decrement_stock(2) called',
  },
  'rejects Razorpay order with invalid signature and accepts valid signature': {
    side: 'User',
    module: 'Razorpay Verification',
    type: 'Integration',
    preconditions: 'Razorpay enabled with RAZORPAY_KEY_SECRET',
    steps: 'Submit bad HMAC signature, then valid HMAC-SHA256 signature',
    expected: 'Rejects bad signature; creates paid order for valid signature',
  },
  'allows owner to fetch order via getOrderById and blocks unrelated user': {
    side: 'User',
    module: 'Order Retrieval',
    type: 'Integration',
    preconditions: 'Order owned by owner-1',
    steps: 'Call getOrderById as owner-1 vs other-user',
    expected: 'Returns order for owner, null for unrelated user',
  },
  'cancels pending order and restores stock; blocks cancelling shipped order': {
    side: 'User',
    module: 'Cancel Order',
    type: 'Integration',
    preconditions: 'Order in pending, then shipped status',
    steps: 'Call cancelOrder as owner',
    expected: 'Pending order cancelled & stock restored; shipped order rejected',
  },
  'builds structured invoice data with updated store contact details': {
    side: 'Both',
    module: 'Client Invoice PDF',
    type: 'Unit',
    preconditions: 'Order with items and shipping address',
    steps: 'Call buildInvoiceData(order)',
    expected: 'Includes INV- prefix, Shubhdeep contact details, and accurate totals',
  },
  'generates and downloads PDF purely on client side via jspdf without header overlap': {
    side: 'Both',
    module: 'Client Invoice PDF',
    type: 'Integration',
    preconditions: 'Order object in browser context',
    steps: 'Call downloadOrderInvoicePdf(order)',
    expected: 'Dynamically loads jsPDF, wraps header address cleanly, saves Invoice_<ID>.pdf',
  },
  'validates admin email case-insensitively and fails closed when unset': {
    side: 'Admin',
    module: 'Admin Auth',
    type: 'Unit',
    preconditions: 'ADMIN_EMAIL configured or unset',
    steps: 'Call isAdminEmail with mixed-case, customer, and unset env',
    expected: 'True only when matching configured admin email',
  },
  'blocks non-admin from admin actions and allows admin CRUD': {
    side: 'Admin',
    module: 'Product & Category CRUD',
    type: 'Integration',
    preconditions: 'Customer session vs Admin session',
    steps: 'Call assertAdmin, createProduct, deleteProduct, category CRUD',
    expected: 'Denies customer; executes CRUD for admin',
  },
  'enforces admin auth on bulk upload API and imports valid Excel rows with MRP': {
    side: 'Admin',
    module: 'Bulk Excel Upload',
    type: 'Integration',
    preconditions: 'Unauthenticated request vs Admin with .xlsx workbook',
    steps: 'POST /api/admin/products/bulk-upload',
    expected: '401 when unauth; imports valid MRP rows & reports invalid rows for admin',
  },
  'protects admin settings POST and toggles Razorpay setting': {
    side: 'Admin',
    module: 'Admin Settings API',
    type: 'Integration',
    preconditions: 'Customer vs Admin session',
    steps: 'GET & POST /api/admin/settings',
    expected: '401 for non-admin; 200 and updates toggle for admin',
  },
  'validates amount (>= 100 paise) and creates Razorpay order in integer paise': {
    side: 'Admin',
    module: 'Razorpay Order API',
    type: 'Integration',
    preconditions: 'Razorpay credentials configured',
    steps: 'POST 0.5 (50 paise) then 19.99 to /api/razorpay/create-order',
    expected: '400 for <100 paise; 200 with 1999 paise and order_id for 19.99',
  },
  'verifies Razorpay payment signature in /api/razorpay/verify-payment': {
    side: 'User',
    module: 'Razorpay Verify API',
    type: 'Integration',
    preconditions: 'RAZORPAY_KEY_SECRET configured',
    steps: 'POST missing fields, invalid sig, and valid HMAC-SHA256 sig',
    expected: '400 for missing/mismatch; 200 verified=true on valid signature',
  },
  'fetches admin orders, updates status, and restores stock on admin cancellation': {
    side: 'Admin',
    module: 'Admin Order Management',
    type: 'Integration',
    preconditions: 'Admin session and pending order',
    steps: 'Call getAllOrders and updateOrderStatus(id, "cancelled")',
    expected: 'Returns orders and restores stock on cancellation',
  },
  'returns actionable migration message if orders_status_check constraint rejects cancelled': {
    side: 'Admin',
    module: 'Order Constraint Handling',
    type: 'Integration',
    preconditions: 'DB raises orders_status_check violation',
    steps: 'Call updateOrderStatus(id, "cancelled")',
    expected: 'Returns clear guidance pointing to supabase/migration.sql',
  },
  'enforces strict email validation rules': {
    side: 'User',
    module: 'Contact Validation',
    type: 'Unit',
    preconditions: 'Valid and malformed email strings',
    steps: 'Call isStrictValidEmail on edge cases',
    expected: 'Accepts valid emails; rejects missing TLD, double dots, spaces',
  },
  'rejects invalid email and returns mailto fallback when Resend is unconfigured': {
    side: 'User',
    module: 'Contact API',
    type: 'Integration',
    preconditions: 'RESEND_API_KEY unset',
    steps: 'POST invalid email then valid email to /api/contact',
    expected: '400 for invalid email; 200 with mailtoUrl to shubhdeepenterprise@gmail.com',
  },
  'sends email to shubhdeepenterprise@gmail.com via Resend when configured': {
    side: 'User',
    module: 'Contact API',
    type: 'Integration',
    preconditions: 'RESEND_API_KEY configured',
    steps: 'POST inquiry to /api/contact',
    expected: 'Dispatches email via Resend API and returns deliveredViaEmail=true',
  },
  'configures HSTS, nosniff, X-Frame-Options, Referrer-Policy, and Permissions-Policy headers': {
    side: 'Both',
    module: 'Security Headers',
    type: 'Unit',
    preconditions: 'next.config.js headers() configured',
    steps: 'Inspect headers() output for /:path*',
    expected: 'All 5 security headers present on every route',
  },
  'publishes valid RFC 9116 /.well-known/security.txt with store contact email': {
    side: 'Both',
    module: 'Vulnerability Disclosure',
    type: 'Unit',
    preconditions: 'public/.well-known/security.txt exists',
    steps: 'Read security.txt fields',
    expected: 'Contains Contact, Expires, and Policy pointing to /security',
  },
  'does not expose server-only secret env vars in client components': {
    side: 'Both',
    module: 'Access Controls & Secrets',
    type: 'Integration',
    preconditions: 'Client components under app/ and components/',
    steps: 'Scan all "use client" files for service-role/Razorpay/Resend secrets',
    expected: 'Zero server-only secret references in client components',
  },
  'publishes user-readable Privacy, Terms, Cookie, and Security pages without internal technical details': {
    side: 'User',
    module: 'Privacy & Security Declarations',
    type: 'Unit',
    preconditions: '/privacy, /terms, /cookies, /security pages exist',
    steps: 'Verify plain-language summary, timestamps, changelog, and absence of internal keys/vars',
    expected: 'User-friendly policy declarations with zero internal variable or crypto jargon',
  },
  'allows owner to pay online after placing a COD order and rejects invalid signature': {
    side: 'User',
    module: 'Post-Order Online Payment',
    type: 'Integration',
    preconditions: 'Existing COD order owned by signed-in user',
    steps: 'Call markOrderPaid with invalid then valid Razorpay HMAC signature',
    expected: 'Rejects invalid signature; updates payment_status to paid on valid signature',
  },
};

const userRows = [];
const adminRows = [];
let userCounter = 1;
let adminCounter = 1;

for (const suite of report.testResults || []) {
  const relFile = path.relative(ROOT, suite.name).replace(/\\/g, '/');
  for (const assertion of suite.assertionResults || []) {
    const title = assertion.title;
    const meta = CASE_METADATA[title] || {
      side: relFile.includes('admin') ? 'Admin' : 'User',
      module: 'General',
      type: 'Unit',
      preconditions: '-',
      steps: title,
      expected: 'Passes assertion',
    };

    const status = assertion.status === 'passed' ? 'PASS' : 'FAIL';
    const durationMs = Math.round((assertion.duration || 0) * 100) / 100;

    const makeRow = (id) => ({
      'Test Case ID': id,
      Module: meta.module,
      'Test Type': meta.type,
      'Test Scenario': title,
      Preconditions: meta.preconditions,
      'Steps / Action': meta.steps,
      'Expected Result': meta.expected,
      'Automated Test File': relFile,
      Status: status,
      'Duration (ms)': durationMs,
      'Last Executed (UTC)': executedAt,
    });

    if (meta.side === 'Admin') {
      adminRows.push(makeRow(`TC-ADM-${String(adminCounter++).padStart(3, '0')}`));
    } else if (meta.side === 'Both') {
      userRows.push(makeRow(`TC-USR-${String(userCounter++).padStart(3, '0')}`));
      adminRows.push(makeRow(`TC-ADM-${String(adminCounter++).padStart(3, '0')}`));
    } else {
      userRows.push(makeRow(`TC-USR-${String(userCounter++).padStart(3, '0')}`));
    }
  }
}

const totalTests = report.numTotalTests || userRows.length + adminRows.length;
const passedTests = report.numPassedTests || 0;
const failedTests = report.numFailedTests || 0;

const summaryRows = [
  { Metric: 'Project', Value: 'Shubhdeep Marketplace' },
  { Metric: 'Total Executed Automated Tests', Value: totalTests },
  { Metric: 'Passed', Value: passedTests },
  { Metric: 'Failed', Value: failedTests },
  { Metric: 'User Side Cases Listed', Value: userRows.length },
  { Metric: 'Admin Side Cases Listed', Value: adminRows.length },
  { Metric: 'Last Executed (UTC)', Value: executedAt },
];

const wb = XLSX.utils.book_new();

const summarySheet = XLSX.utils.json_to_sheet(summaryRows);
summarySheet['!cols'] = [{ wch: 32 }, { wch: 42 }];
XLSX.utils.book_append_sheet(wb, summarySheet, 'Summary');

const userSheet = XLSX.utils.json_to_sheet(userRows);
userSheet['!cols'] = [
  { wch: 14 },
  { wch: 22 },
  { wch: 13 },
  { wch: 48 },
  { wch: 36 },
  { wch: 40 },
  { wch: 44 },
  { wch: 38 },
  { wch: 10 },
  { wch: 14 },
  { wch: 26 },
];
XLSX.utils.book_append_sheet(wb, userSheet, 'User Side Test Cases');

const adminSheet = XLSX.utils.json_to_sheet(adminRows);
adminSheet['!cols'] = userSheet['!cols'];
XLSX.utils.book_append_sheet(wb, adminSheet, 'Admin Side Test Cases');

XLSX.writeFile(wb, EXCEL_OUTPUT_PATH);
fs.rmSync(JSON_REPORT_PATH, { force: true });

console.log(`Updated test case Excel sheet: ${EXCEL_OUTPUT_PATH}`);
console.log(`Summary: ${passedTests}/${totalTests} passed (${userRows.length} User rows, ${adminRows.length} Admin rows).`);

process.exit(vitestExitCode);
