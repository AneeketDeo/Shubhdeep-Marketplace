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
  'gives free shipping on first order and on subsequent orders >= Rs 500, charging Rs 49 below Rs 500': {
    side: 'User',
    module: 'Shipping Rules',
    type: 'Integration',
    preconditions: 'User prior order count 0 or >= 1 across varying cart subtotals',
    steps: 'Evaluate calculateShippingCost and createOrder on 1st order, < Rs 500 2nd order, and >= Rs 500 repeat order',
    expected: 'Rs 0 on 1st order or orders >= Rs 500; Rs 49 below Rs 500 on repeat orders',
  },
  'preserves first-order free shipping when the user cancels their first order': {
    side: 'User',
    module: 'Shipping Rules & Cancellation',
    type: 'Integration',
    preconditions: 'Customer places 1st order (Rs 200, free shipping), then cancels it before placing a new order (Rs 200)',
    steps: 'Call createOrder -> cancelOrder(firstOrderId) -> createOrder with .neq("status", "cancelled") count query',
    expected: 'Cancelled order is excluded from prior-order count; next order still gets FREE shipping (total Rs 200)',
  },
  'does not add variants by default and applies variants only when configured on the product': {
    side: 'User',
    module: 'Product Variants',
    type: 'Unit',
    preconditions: 'Products with null variants vs explicitly configured options',
    steps: 'Call getProductVariantOptions, getDefaultVariantSelection, getMissingVariantDimensions, and addItem',
    expected: 'No variants inferred or added by default; explicit options enforced',
  },
  'handles separate color rows for variant-enabled items, enforces combined stock, and merges changed variants': {
    side: 'User',
    module: 'Cart Variants',
    type: 'Unit',
    preconditions: 'Variant-enabled product stock = 5 with 3 colors',
    steps: 'Add separate color rows, clamp stock across variants, updateVariant',
    expected: 'Separate rows maintained per color while capping combined stock at 5',
  },
  'applies valid promo codes and clears transient rejected feedback cleanly': {
    side: 'User',
    module: 'Cart Promo Feedback',
    type: 'Unit',
    preconditions: 'Cart subtotal Rs 600; rejected and valid promo codes',
    steps: 'Apply invalid code, call clearPromoFeedback, apply OFFICE15, then removePromoCode',
    expected: 'Transient rejected banner cleared cleanly; valid promo reduces total to Rs 510',
  },
  'toggles, lists, and removes wishlist items': {
    side: 'User',
    module: 'Wishlist Store',
    type: 'Unit',
    preconditions: 'Empty wishlist store',
    steps: 'Toggle item on and off via useWishlistStore',
    expected: 'Adds then cleanly removes item from wishlist state',
  },
  'returns zero rating summary without fake data and summarizes real reviews accurately': {
    side: 'User',
    module: 'Product Ratings',
    type: 'Unit',
    preconditions: 'Empty review list and list with two real ratings (5 and 4)',
    steps: 'Call summarizeReviews on empty array and on real review array',
    expected: 'Returns 0/0 when empty (no fake scores) and 4.5 avg across 2 real reviews',
  },
  'parses and sanitizes admin-configured variant options and returns null when empty': {
    side: 'Admin',
    module: 'Variant Sanitization',
    type: 'Unit',
    preconditions: 'Empty objects and duplicate comma-separated variant lists',
    steps: 'Call sanitizeVariantOptions and parseVariantListInput',
    expected: 'Returns null when empty; deduplicates valid option arrays',
  },
  'builds stationery package bundles cleanly from in-stock catalog products': {
    side: 'User',
    module: 'Package Bundles / Kits',
    type: 'Unit',
    preconditions: 'Catalog of in-stock stationery products',
    steps: 'Call buildCuratedBundles on catalog array',
    expected: 'Builds multi-item study/art kits with accurate bundle MRP savings',
  },
  'implements clean Footer checklist elements (brand home link, legal links, contact/connect section, back-to-top, zero em dashes)': {
    side: 'User',
    module: 'Footer Checklist',
    type: 'Unit',
    preconditions: 'Footer.tsx and BackToTopButton.tsx rendered files',
    steps: 'Verify home logo link, all legal/policy links, contact channels, back-to-top, zero em dashes',
    expected: 'All Footer checklist requirements satisfied without clutter',
  },
  'implements clean 404 Page Checklist elements (logo, clear title, description, homepage/contact/search links, stationery illustration, zero em dashes)': {
    side: 'User',
    module: '404 Page Checklist',
    type: 'Unit',
    preconditions: 'app/not-found.tsx and components/NotFoundSearch.tsx',
    steps: 'Verify logo, 404 title, description, /, /contact, catalog search bar, SVG illustration, zero em dashes',
    expected: 'Complete user-friendly Academic Parchment 404 recovery experience',
  },
  'validates payment amounts, handles missing credentials, and creates INR paise orders on /api/razorpay/create-order': {
    side: 'User',
    module: 'Phase 1: Payment API',
    type: 'Integration',
    preconditions: 'OpenTestAI Phase 1 | Tester: Mateo/Tariq | Env keys & Razorpay SDK mock',
    steps: 'POST missing config, below-Rs-1 amount, and valid Rs 549.50 amount to /api/razorpay/create-order',
    expected: 'Returns 500 misconfigured, 400 invalid amount, and 200 INR paise order (54950)',
  },
  'enforces HMAC-SHA256 verification and rejects missing or tampered payloads on /api/razorpay/verify-payment': {
    side: 'User',
    module: 'Phase 1: Payment Verify API',
    type: 'Integration',
    preconditions: 'OpenTestAI Phase 1 | Tester: Mateo/Tariq | Valid RAZORPAY_KEY_SECRET',
    steps: 'POST missing fields, invalid signature, and signed HMAC payload to /api/razorpay/verify-payment',
    expected: 'Rejects incomplete/tampered payloads (400) and verifies valid HMAC (200)',
  },
  'enforces auth and calculates first-order and Rs 500 threshold shipping on /api/orders/shipping-status': {
    side: 'User',
    module: 'Phase 1: Shipping Status API',
    type: 'Integration',
    preconditions: 'OpenTestAI Phase 1 | Tester: Amara/Marcus | Mocked auth & order count',
    steps: 'GET /api/orders/shipping-status as guest, 1st-time buyer, and repeat buyer (<500 vs >=500)',
    expected: '401 for guest; Rs 0 1st order; Rs 49 below Rs 500; Rs 0 at/above Rs 500',
  },
  'requires sign-in, validates rating bounds, and persists real reviews without fake data on /api/products/[id]/reviews': {
    side: 'User',
    module: 'Phase 1: Reviews API',
    type: 'Integration',
    preconditions: 'OpenTestAI Phase 1 | Tester: Priya/Marcus | Auth & settings store fallback',
    steps: 'GET reviews, POST unauthenticated, POST rating=6, POST valid 5-star review',
    expected: 'Empty list by default; 401 unauth; 400 invalid; 200 persisted real review',
  },
  'enforces admin auth, validates MRP and opt-in variants on /api/admin/products': {
    side: 'Admin',
    module: 'Phase 1: Admin Products API',
    type: 'Integration',
    preconditions: 'OpenTestAI Phase 1 | Tester: Tariq/Yara | Non-admin and admin sessions',
    steps: 'GET/POST as non-admin, POST invalid MRP, POST product without variants, POST with variants',
    expected: '401 non-admin; 400 MRP < price; variants=null by default; sanitized variants stored when provided',
  },
  'filters excluded IDs, caps limits, and returns cache headers on /api/products/addons': {
    side: 'User',
    module: 'Phase 1: Add-Ons API',
    type: 'Integration',
    preconditions: 'OpenTestAI Phase 1 | Tester: Amara/Marcus | Cart exclude IDs & limit=25',
    steps: 'GET /api/products/addons?exclude=p1,p2&titles=Notebook&limit=25',
    expected: '200 JSON excluding cart IDs, limit capped to 8, Cache-Control s-maxage=30',
  },
  'protects /api/admin/logs GET and SOC 2 retention DELETE against unauthorized users': {
    side: 'Admin',
    module: 'Phase 1: Audit Logs API',
    type: 'Integration',
    preconditions: 'OpenTestAI Phase 1 | Tester: Tariq/Diego | SOC 2 365-day log policy',
    steps: 'GET/DELETE /api/admin/logs as buyer then as admin with filter params',
    expected: '401 for non-admin; 200 filtered logs and 365-day retention pruning for admin',
  },
  'Phase 2-01 (Amara): clears stale rejected promo feedback during cart hydration while preserving items & valid promo code': {
    side: 'User',
    module: 'Phase 2: Cart Promo Hygiene',
    type: 'Unit',
    preconditions: 'OpenTestAI Phase 2 | Persisted cart storage snapshot containing rejected promoFeedback',
    steps: 'Invoke Zustand partialize and merge hydration hooks',
    expected: 'Excludes promoFeedback from storage and resets stale rejected feedback to null',
  },
  'Phase 2-02 (Priya / Amara): enforces explicit opt-in variant selection gate and prevents unconfigured defaults': {
    side: 'User',
    module: 'Phase 2: Explicit Variants Gate',
    type: 'Unit',
    preconditions: 'OpenTestAI Phase 2 | Multi-dimension configured variants vs empty/null variants',
    steps: 'Evaluate hasConfiguredVariants, getMissingVariantDimensions, normalizeVariantSelection',
    expected: 'Blocks partial/unconfigured selections and strips invalid variant keys',
  },
  'Phase 2-03 (Amara / Priya): enforces Wishlist duplicate-free toggle and blocks out-of-stock Move-to-Cart': {
    side: 'User',
    module: 'Phase 2: Wishlist & Move to Cart',
    type: 'Integration',
    preconditions: 'OpenTestAI Phase 2 | Wishlist containing stock=0 and stock=3 items',
    steps: 'Attempt Move-to-Cart on stock=0 then stock=3 item and remove moved ID',
    expected: 'Blocks stock=0 move; moves in-stock item and updates wishlist accurately',
  },
  'Phase 2-04 (Sundar / Yara): computes non-duplicate bundles from in-stock items and exact Rs 500 free shipping edge': {
    side: 'User',
    module: 'Phase 2: Bundles & Threshold',
    type: 'Unit',
    preconditions: 'OpenTestAI Phase 2 | Mixed catalog with out-of-stock items + Rs 499/500 boundaries',
    steps: 'Run buildCuratedBundles and calculateShippingCost at 499 and 500',
    expected: 'No duplicate bundles; excludes out-of-stock; Rs 49 at 499 vs Rs 0 at 500',
  },
  'Phase 2-05 (Sharon / Marcus): safely resolves fallback placeholder images for missing or empty product image URLs': {
    side: 'User',
    module: 'Phase 2: Safe Product Images',
    type: 'Unit',
    preconditions: 'OpenTestAI Phase 2 | Regression fix for live /_next/image HTTP 500 on remote images',
    steps: 'Call resolveProductImageSrc with undefined, whitespace, and Supabase URLs',
    expected: 'Returns /placeholder-product.svg on empty inputs and preserves valid remote URLs',
  },
  'Phase 3-01 (Yuki): preserves internal redirect paths and blocks external or protocol-relative open redirects': {
    side: 'User',
    module: 'Phase 3: Auth Redirect Security',
    type: 'Unit',
    preconditions: 'OpenTestAI Phase 3 | Valid /checkout /orders paths vs //evil.com and https:// URLs',
    steps: 'Call sanitizeRedirectPath across internal and open-redirect inputs',
    expected: 'Preserves safe internal paths and resets external or // paths to /',
  },
  'Phase 3-02 (Mateo / Richard): enforces billing seat limits, owner protection, subscription cancellation rules & settings fallback': {
    side: 'User',
    module: 'Phase 3: Billing & Seats',
    type: 'Integration',
    preconditions: 'OpenTestAI Phase 3 | Standard 1-seat plan stored via settings fallback',
    steps: 'Call getBillingProfile, addTeamSeatMember, removeTeamSeatMember(Owner), cancelSubscription',
    expected: 'Blocks 2nd seat at quota 1, protects Owner seat, and blocks cancelling free plan',
  },
  'Phase 3-03 (Marcus / Tariq): enforces admin auth on /api/admin/settings POST while allowing safe public GET toggle read': {
    side: 'Admin',
    module: 'Phase 3: Payment Toggle API',
    type: 'Integration',
    preconditions: 'OpenTestAI Phase 3 | Unauthenticated/buyer session vs admin session',
    steps: 'Call GET /api/admin/settings and POST as buyer then admin',
    expected: 'GET returns 200 flag; non-admin POST blocked 401; admin POST saves 200',
  },
  'Phase 3-04 (Mateo / Amara): blocks non-owner or shipped order cancellation and restores stock on pending cancelOrder': {
    side: 'User',
    module: 'Phase 3: Order Cancellation Lifecycle',
    type: 'Integration',
    preconditions: 'OpenTestAI Phase 3 | Pending, shipped, and cross-user orders',
    steps: 'Call cancelOrder for non-owner, shipped order, and valid pending order',
    expected: 'Blocks cross-user and shipped orders; cancels pending order and restores stock',
  },
  'Phase 4-01 (Fatima / Leila): verifies all 5 legal and trust pages include last updated date, contact email, zero em dashes, and zero leaked internals': {
    side: 'User',
    module: 'Phase 4: Compliance & Legal',
    type: 'Unit',
    preconditions: 'OpenTestAI Phase 4 | /privacy, /terms, /refund-policy, /cookies, /security',
    steps: 'Scan all 5 legal/security pages for timestamps, contact email, zero secrets, zero em dashes',
    expected: 'All 5 policy pages publish last updated dates, official contact, and clean prose',
  },
  'Phase 4-02 (Sophia / Mei): enforces accessible aria-label attributes across mobile icon buttons, wishlist hearts, star ratings, and search inputs': {
    side: 'User',
    module: 'Phase 4: Accessibility (WCAG)',
    type: 'Unit',
    preconditions: 'OpenTestAI Phase 4 | Navbar, ThemeToggle, ProductCard, ProductReviews, NotFoundSearch',
    steps: 'Inspect aria-label accessibility hooks for mobile icon-only links and controls',
    expected: 'All icon-only links/buttons expose descriptive screen-reader labels',
  },
  'Phase 4-03 (Zanele / Mia): preserves light and dark mode contrast rules for body surfaces and readable white form inputs': {
    side: 'User',
    module: 'Phase 4: Theme & Contrast',
    type: 'Unit',
    preconditions: 'OpenTestAI Phase 4 | app/globals.css dark & light rules',
    steps: 'Inspect html.dark tokens, crisp input background/text rules, and tabular-nums',
    expected: 'Preserves legible white inputs with #111827 text across light and dark modes',
  },
  'Phase 4-04 (Viktor / Sundar): configures priority hero image loading, lazy catalog cards, and unoptimized direct remote product images': {
    side: 'User',
    module: 'Phase 4: Media Performance',
    type: 'Unit',
    preconditions: 'OpenTestAI Phase 4 | Homepage hero & SafeProductImage component',
    steps: 'Verify priority on above-the-fold hero and lazy + unoptimized on product images',
    expected: 'Prioritizes LCP hero image and avoids /_next/image bottlenecks on cards',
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
  { Metric: 'Production URL Audited', Value: 'https://shubhdeep-marketplace.vercel.app/' },
  { Metric: 'Total Executed Automated Tests', Value: totalTests },
  { Metric: 'Passed', Value: passedTests },
  { Metric: 'Failed', Value: failedTests },
  { Metric: 'User Side Cases Listed', Value: userRows.length },
  { Metric: 'Admin Side Cases Listed', Value: adminRows.length },
  { Metric: 'Live Production Checks Recorded', Value: 19 },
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

const openTestAiPhasedRows = [
  {
    Phase: 'Phase 1 (Implemented)',
    'Case ID': 'P1-01',
    'OpenTestAI Tester': 'Mateo / Tariq',
    Priority: 'P10 (Critical)',
    Scenario: 'Razorpay create-order rejects missing config, invalid amounts (< Rs 1), and converts INR to paise cleanly',
    'Target Route / File': '/api/razorpay/create-order (__tests__/phase1-opentestai-apis.test.ts)',
    Status: 'Automated & Executed',
  },
  {
    Phase: 'Phase 1 (Implemented)',
    'Case ID': 'P1-02',
    'OpenTestAI Tester': 'Mateo / Tariq',
    Priority: 'P10 (Critical)',
    Scenario: 'Razorpay verify-payment rejects missing fields/tampered signatures and verifies valid HMAC-SHA256 signatures',
    'Target Route / File': '/api/razorpay/verify-payment (__tests__/phase1-opentestai-apis.test.ts)',
    Status: 'Automated & Executed',
  },
  {
    Phase: 'Phase 1 (Implemented)',
    'Case ID': 'P1-03',
    'OpenTestAI Tester': 'Amara / Marcus',
    Priority: 'P9 (High)',
    Scenario: 'Shipping status API enforces auth and applies Rs 0 on 1st order or orders >= Rs 500, and Rs 49 below Rs 500',
    'Target Route / File': '/api/orders/shipping-status (__tests__/phase1-opentestai-apis.test.ts)',
    Status: 'Automated & Executed',
  },
  {
    Phase: 'Phase 1 (Implemented)',
    'Case ID': 'P1-04',
    'OpenTestAI Tester': 'Priya / Marcus',
    Priority: 'P8 (High)',
    Scenario: 'Product reviews API requires sign-in, validates rating 1-5, stores real reviews without fake baseline scores',
    'Target Route / File': '/api/products/[id]/reviews (__tests__/phase1-opentestai-apis.test.ts)',
    Status: 'Automated & Executed',
  },
  {
    Phase: 'Phase 1 (Implemented)',
    'Case ID': 'P1-05',
    'OpenTestAI Tester': 'Tariq / Yara',
    Priority: 'P9 (High)',
    Scenario: 'Admin products API enforces admin guard, validates MRP >= price, supports opt-in variants, null variants by default',
    'Target Route / File': '/api/admin/products (__tests__/phase1-opentestai-apis.test.ts)',
    Status: 'Automated & Executed',
  },
  {
    Phase: 'Phase 1 (Implemented)',
    'Case ID': 'P1-06',
    'OpenTestAI Tester': 'Amara / Marcus',
    Priority: 'P8 (High)',
    Scenario: 'Suggested add-ons API filters cart IDs, caps limit <= 8, and applies s-maxage Cache-Control header',
    'Target Route / File': '/api/products/addons (__tests__/phase1-opentestai-apis.test.ts)',
    Status: 'Automated & Executed',
  },
  {
    Phase: 'Phase 1 (Implemented)',
    'Case ID': 'P1-07',
    'OpenTestAI Tester': 'Tariq / Diego',
    Priority: 'P9 (High)',
    Scenario: 'Admin logs API blocks unauthorized users and enforces SOC 2 365-day log filtering and retention pruning',
    'Target Route / File': '/api/admin/logs (__tests__/phase1-opentestai-apis.test.ts)',
    Status: 'Automated & Executed',
  },
  {
    Phase: 'Phase 1 (Implemented)',
    'Case ID': 'P1-08',
    'OpenTestAI Tester': 'Sharon / Sundar',
    Priority: 'P8 (High)',
    Scenario: 'Custom 404 page renders HTTP 404 with logo, clear title, description, /, /contact, search bar, and SVG artwork',
    'Target Route / File': 'app/not-found.tsx (__tests__/security-readiness.test.ts)',
    Status: 'Automated & Executed',
  },
  {
    Phase: 'Phase 2 (Implemented)',
    'Case ID': 'P2-01..05',
    'OpenTestAI Tester': 'Amara / Priya / Sundar / Sharon',
    Priority: 'P7-P8',
    Scenario: 'Cart rehydration strips rejected promo feedback; explicit variant gate; wishlist move-to-cart; bundles & SafeProductImage fallback',
    'Target Route / File': '/cart, /wishlist, /product/[id], / (__tests__/phase2-opentestai-storefront.test.ts)',
    Status: 'Automated & Executed',
  },
  {
    Phase: 'Phase 3 (Implemented)',
    'Case ID': 'P3-01..04',
    'OpenTestAI Tester': 'Mateo / Richard / Yuki / Marcus',
    Priority: 'P7-P9',
    Scenario: 'Auth redirect open-redirect hardening, billing seat quota & owner lock, /api/admin/settings guard, and cancelOrder stock restore',
    'Target Route / File': '/checkout, /orders, /billing, /auth/* (__tests__/phase3-opentestai-checkout-orders-billing.test.ts)',
    Status: 'Automated & Executed',
  },
  {
    Phase: 'Phase 4 (Implemented)',
    'Case ID': 'P4-01..04',
    'OpenTestAI Tester': 'Sophia / Mei / Fatima / Leila / Viktor',
    Priority: 'P5-P8',
    Scenario: 'All 5 policy pages compliance, mobile icon aria-labels, dark/light white input contrast, and hero priority / lazy card images',
    'Target Route / File': '/privacy, /terms, /refund-policy, /cookies, /security (__tests__/phase4-opentestai-compliance-a11y.test.ts)',
    Status: 'Automated & Executed',
  },
];

const phasedSheet = XLSX.utils.json_to_sheet(openTestAiPhasedRows);
phasedSheet['!cols'] = [
  { wch: 24 },
  { wch: 12 },
  { wch: 24 },
  { wch: 16 },
  { wch: 64 },
  { wch: 48 },
  { wch: 22 },
];
XLSX.utils.book_append_sheet(wb, phasedSheet, 'OpenTestAI Phased Plan');

const productionLiveRows = [
  {
    'Prod Case ID': 'PROD-P1-01',
    Phase: 'Phase 1',
    'OpenTestAI Tester': 'Sundar / Fatima',
    'Live URL': 'https://shubhdeep-marketplace.vercel.app/',
    Scenario: 'Top shipping announcement banner (FREE Shipping 1st order + above Rs 500) & Parchment Hero',
    'HTTP Status': '200',
    'Console Errors': 0,
    'Observed Live Output': 'Banner visible with Value Bundles & 7-Day Replacement Guarantee links; Hero H1 and 5 category pills render cleanly.',
    Status: 'PASS',
    'Audited At (UTC)': '2026-12-02T08:20:20Z',
  },
  {
    'Prod Case ID': 'PROD-P1-02',
    Phase: 'Phase 1',
    'OpenTestAI Tester': 'Amara / Mateo',
    'Live URL': 'https://shubhdeep-marketplace.vercel.app/cart',
    Scenario: 'Cart guest access gate & absence of stale "Please enter a promo code." banner',
    'HTTP Status': '200',
    'Console Errors': 0,
    'Observed Live Output': 'Displays Sign In Required card with redirect=/cart; zero stale promo errors present.',
    Status: 'PASS',
    'Audited At (UTC)': '2026-12-02T08:20:20Z',
  },
  {
    'Prod Case ID': 'PROD-P1-03',
    Phase: 'Phase 1',
    'OpenTestAI Tester': 'Fatima / Leila',
    'Live URL': 'https://shubhdeep-marketplace.vercel.app/refund-policy',
    Scenario: '7-Day Replacement & Refund Policy visibility, last updated date, and WhatsApp/phone/email links',
    'HTTP Status': '200',
    'Console Errors': 0,
    'Observed Live Output': 'Displays December 2, 2026 Version 1.0, 7-Day Replacement Guarantee, and all clickable contact links.',
    Status: 'PASS',
    'Audited At (UTC)': '2026-12-02T08:20:20Z',
  },
  {
    'Prod Case ID': 'PROD-P1-04',
    Phase: 'Phase 1',
    'OpenTestAI Tester': 'Sharon / Sundar',
    'Live URL': 'https://shubhdeep-marketplace.vercel.app/opentestai-prod-404-check',
    Scenario: 'Custom Academic Parchment 404 Page (logo, 404 title, description, search bar, home/contact CTAs, SVG)',
    'HTTP Status': '404',
    'Console Errors': 0,
    'Observed Live Output': 'Returns HTTP 404 with /logo.jpg, 404 heading, explanation, search box, / and /contact buttons, and spiral notebook SVG.',
    Status: 'PASS',
    'Audited At (UTC)': '2026-12-02T08:20:20Z',
  },
  {
    'Prod Case ID': 'PROD-P2-01',
    Phase: 'Phase 2',
    'OpenTestAI Tester': 'Sundar / Yara',
    'Live URL': 'https://shubhdeep-marketplace.vercel.app/',
    Scenario: 'Offer Closes In live ticking countdown (HH:MM:SS) & Exam Prep Bundle Kit MRP savings',
    'HTTP Status': '200',
    'Console Errors': 0,
    'Observed Live Output': 'Countdown ticked live (10:13:02 -> 10:11:09); Exam Prep & Study Combo Kit showed Rs 340 vs Rs 391 strikethrough (Save Rs 51 / 13%).',
    Status: 'PASS',
    'Audited At (UTC)': '2026-12-02T08:20:20Z',
  },
  {
    'Prod Case ID': 'PROD-P2-02',
    Phase: 'Phase 2',
    'OpenTestAI Tester': 'Kwame / Zara',
    'Live URL': 'https://shubhdeep-marketplace.vercel.app/api/products/search',
    Scenario: 'Navbar live autocomplete for "paper" and "notebook" queries',
    'HTTP Status': '200',
    'Console Errors': 0,
    'Observed Live Output': '"paper" returned 6 matching 21 MLQ products; "notebook" returned demo product with Stock status & View all link.',
    Status: 'PASS',
    'Audited At (UTC)': '2026-12-02T08:20:20Z',
  },
  {
    'Prod Case ID': 'PROD-P2-03',
    Phase: 'Phase 2',
    'OpenTestAI Tester': 'Zara / Marcus',
    'Live URL': 'https://shubhdeep-marketplace.vercel.app/category/all',
    Scenario: 'Category catalog filter (Min 80, Max 150, Price: Low to High) & On Discount filter',
    'HTTP Status': '200',
    'Console Errors': 0,
    'Observed Live Output': 'Filtered 14 -> 9 items (Rs 85-Rs 140); On Discount cleanly showed 0 items. Caught minor async Sort/Checkbox race, fixed in ProductFilters.tsx.',
    Status: 'PASS (Fixed Race)',
    'Audited At (UTC)': '2026-12-02T08:20:20Z',
  },
  {
    'Prod Case ID': 'PROD-P2-04',
    Phase: 'Phase 2',
    'OpenTestAI Tester': 'Priya / Marcus',
    'Live URL': 'https://shubhdeep-marketplace.vercel.app/product/490f531b-35e9-4d89-9c0a-85b4851335d2',
    Scenario: 'Product detail real rating header, #reviews form, image HTTP 200, and opt-in variant omission',
    'HTTP Status': '200',
    'Console Errors': 0,
    'Observed Live Output': 'Images HTTP 200; shows "No ratings yet" (zero fake stars), /api/products/[id]/reviews -> 200 [], 0 unconfigured variant dropdowns.',
    Status: 'PASS',
    'Audited At (UTC)': '2026-12-02T08:20:20Z',
  },
  {
    'Prod Case ID': 'PROD-P2-05',
    Phase: 'Phase 2',
    'OpenTestAI Tester': 'Amara / Mia',
    'Live URL': 'https://shubhdeep-marketplace.vercel.app/wishlist',
    Scenario: 'Wishlist heart toggle (count 1 -> 2), toast notification, Move to Cart UI, Remove & Clear Wishlist',
    'HTTP Status': '200',
    'Console Errors': 0,
    'Observed Live Output': 'Heart toggle updated header badge and saved 2 items; single Remove (2->1) and Clear Wishlist (0) worked smoothly.',
    Status: 'PASS',
    'Audited At (UTC)': '2026-12-02T08:20:20Z',
  },
  {
    'Prod Case ID': 'PROD-P2-06',
    Phase: 'Phase 2',
    'OpenTestAI Tester': 'Yara / Leila',
    'Live URL': 'https://shubhdeep-marketplace.vercel.app/category/all',
    Scenario: 'Live catalog data hygiene check (MRP discounts, variant-enabled items, and placeholder/test records)',
    'HTTP Status': '200',
    'Console Errors': 0,
    'Observed Live Output': 'Found 0/14 prod items with mrp > price or configured variants, plus 1 sample "demo product" (Rs 1, Out of Stock) recommended for admin cleanup.',
    Status: 'DATA NOTE',
    'Audited At (UTC)': '2026-12-02T08:20:20Z',
  },
  {
    'Prod Case ID': 'PROD-P3-01',
    Phase: 'Phase 3',
    'OpenTestAI Tester': 'Yuki / Tariq',
    'Live URL': 'https://shubhdeep-marketplace.vercel.app/orders',
    Scenario: 'Unauthenticated /orders route auth redirect enforcement',
    'HTTP Status': '200 (after redirect)',
    'Console Errors': 0,
    'Observed Live Output': 'Redirected unauthenticated guest cleanly to /auth/login without server errors.',
    Status: 'PASS',
    'Audited At (UTC)': '2026-12-02T08:27:01Z',
  },
  {
    'Prod Case ID': 'PROD-P3-02',
    Phase: 'Phase 3',
    'OpenTestAI Tester': 'Richard / Tariq',
    'Live URL': 'https://shubhdeep-marketplace.vercel.app/billing',
    Scenario: 'Unauthenticated /billing portal auth redirect enforcement',
    'HTTP Status': '200 (after redirect)',
    'Console Errors': 0,
    'Observed Live Output': 'Redirected unauthenticated guest cleanly to /auth/login with zero console or HTTP errors.',
    Status: 'PASS',
    'Audited At (UTC)': '2026-12-02T08:27:01Z',
  },
  {
    'Prod Case ID': 'PROD-P3-03',
    Phase: 'Phase 3',
    'OpenTestAI Tester': 'Tariq / Marcus',
    'Live URL': 'https://shubhdeep-marketplace.vercel.app/admin/products',
    Scenario: 'Unauthenticated /admin/products access control redirect',
    'HTTP Status': '200 (after redirect)',
    'Console Errors': 0,
    'Observed Live Output': 'Redirected unauthenticated visitor cleanly to /admin/login rendering Admin Sign In form.',
    Status: 'PASS',
    'Audited At (UTC)': '2026-12-02T08:27:01Z',
  },
  {
    'Prod Case ID': 'PROD-P3-04',
    Phase: 'Phase 3',
    'OpenTestAI Tester': 'Mateo / Yuki',
    'Live URL': 'https://shubhdeep-marketplace.vercel.app/checkout',
    Scenario: 'Guest /checkout sign-in gate and /auth/login?redirect=/checkout redirect preservation',
    'HTTP Status': '200',
    'Console Errors': 0,
    'Observed Live Output': 'Rendered "Sign In to Checkout" -> /auth/login?redirect=/checkout -> Sign Up link preserves redirect=%2Fcheckout; hardened // open-redirect check in authRedirect.ts.',
    Status: 'PASS',
    'Audited At (UTC)': '2026-12-02T08:27:01Z',
  },
  {
    'Prod Case ID': 'PROD-P4-01',
    Phase: 'Phase 4',
    'OpenTestAI Tester': 'Fatima / Alejandro',
    'Live URL': 'https://shubhdeep-marketplace.vercel.app/privacy',
    Scenario: 'Privacy Policy, Terms (/terms), and Cookie Policy (/cookies) compliance & last-updated verification',
    'HTTP Status': '200',
    'Console Errors': 0,
    'Observed Live Output': 'All three pages returned HTTP 200 with Last updated: November 30, 2026 Version 1.1, TL;DR summaries, Changelogs, and valid links.',
    Status: 'PASS',
    'Audited At (UTC)': '2026-12-02T08:27:01Z',
  },
  {
    'Prod Case ID': 'PROD-P4-02',
    Phase: 'Phase 4',
    'OpenTestAI Tester': 'Fatima / Tariq',
    'Live URL': 'https://shubhdeep-marketplace.vercel.app/security',
    Scenario: 'Trust & Security Policy (/security) & /.well-known/security.txt verification',
    'HTTP Status': '200',
    'Console Errors': 0,
    'Observed Live Output': 'Rendered all 7 plain-language security sections and valid links; live audit noted missing Last updated date on /security, added December 2, 2026 in app/security/page.tsx.',
    Status: 'PASS (Fixed Date)',
    'Audited At (UTC)': '2026-12-02T08:27:01Z',
  },
  {
    'Prod Case ID': 'PROD-P4-03',
    Phase: 'Phase 4',
    'OpenTestAI Tester': 'Samantha / Leila',
    'Live URL': 'https://shubhdeep-marketplace.vercel.app/contact',
    Scenario: 'Contact & Support page details, form fields, WhatsApp/Maps CTAs & Google Maps iframe',
    'HTTP Status': '200',
    'Console Errors': 0,
    'Observed Live Output': 'Displayed shubhdeepenterprise@gmail.com, dual phones, Pune address, working form, WhatsApp/Maps links, and map embed.',
    Status: 'PASS',
    'Audited At (UTC)': '2026-12-02T08:27:01Z',
  },
  {
    'Prod Case ID': 'PROD-P4-04',
    Phase: 'Phase 4',
    'OpenTestAI Tester': 'Mia / Sophia',
    'Live URL': 'https://shubhdeep-marketplace.vercel.app/',
    Scenario: 'Dark Mode theme toggle (html.dark) & white input contrast preservation',
    'HTTP Status': '200',
    'Console Errors': 0,
    'Observed Live Output': 'Clicking theme toggle toggled html.dark and aria-label cleanly; navbar switched to dark slate while search textbox remained legible white.',
    Status: 'PASS',
    'Audited At (UTC)': '2026-12-02T08:27:01Z',
  },
  {
    'Prod Case ID': 'PROD-P4-05',
    Phase: 'Phase 4',
    'OpenTestAI Tester': 'Zanele / Mei',
    'Live URL': 'https://shubhdeep-marketplace.vercel.app/',
    Scenario: 'Mobile 390x844 responsive overflow & mobile icon button accessibility',
    'HTTP Status': '200',
    'Console Errors': 0,
    'Observed Live Output': 'Zero horizontal overflow (375px inside 390px) on / and /contact; caught unnamed mobile Cart icon link and added descriptive aria-label in Navbar.tsx.',
    Status: 'PASS (Fixed A11y)',
    'Audited At (UTC)': '2026-12-02T08:27:01Z',
  },
];

const prodSheet = XLSX.utils.json_to_sheet(productionLiveRows);
prodSheet['!cols'] = [
  { wch: 14 },
  { wch: 10 },
  { wch: 18 },
  { wch: 52 },
  { wch: 48 },
  { wch: 12 },
  { wch: 14 },
  { wch: 62 },
  { wch: 18 },
  { wch: 24 },
];
XLSX.utils.book_append_sheet(wb, prodSheet, 'Production Live Results');

let writtenPath = EXCEL_OUTPUT_PATH;
try {
  XLSX.writeFile(wb, EXCEL_OUTPUT_PATH);
} catch (err) {
  if (err && err.code === 'EBUSY') {
    const fallbackPath = path.join(DOCS_DIR, 'Shubhdeep-Marketplace-Test-Cases-latest.xlsx');
    XLSX.writeFile(wb, fallbackPath);
    writtenPath = fallbackPath;
    console.warn(
      `Warning: ${EXCEL_OUTPUT_PATH} is currently open/locked (EBUSY). Saved updated report to ${fallbackPath}. Close Excel and re-run npm run test:report to overwrite the main workbook.`
    );
  } else {
    throw err;
  }
}
fs.rmSync(JSON_REPORT_PATH, { force: true });

console.log(`Updated test case Excel sheet: ${writtenPath}`);
console.log(`Summary: ${passedTests}/${totalTests} passed (${userRows.length} User rows, ${adminRows.length} Admin rows).`);

process.exit(vitestExitCode);
