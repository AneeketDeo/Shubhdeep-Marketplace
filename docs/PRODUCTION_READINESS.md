# Production Readiness Checklist | Shubhdeep Enterprises

Last audited: 2026-12-02

## Security Checklist Status

| Item | Status | Implemented in Website / Repo | Notes / Next Step |
| --- | --- | --- | --- |
| **Certifications & compliance** | Partial (Provider-backed) | Published `/security` covering Razorpay PCI-DSS Level 1, Vercel/Supabase SOC 2 Type II & ISO 27001 infrastructure controls, and DPDP privacy alignment (transparently noting no entity-level SOC 2/ISO/HIPAA audit is held). | Optional: Commission an external audit if targeting enterprise procurement. |
| **Data encryption** | Done | HTTPS/TLS 1.2+ enforced; added HSTS (`Strict-Transport-Security`), `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy` in `next.config.js`; Supabase AES-256 at-rest + `bcrypt` password hashing; Razorpay `HMAC-SHA256` signature verification. | Verified live via `npm run security:audit`. |
| **Data residency** | Done | Published on `/security`: **South Asia (Mumbai)** for managed PostgreSQL/Auth (internal project ID omitted for security hygiene), Razorpay India (INR), and client-side-only PDF invoices. | Confirmed by owner (`South Asia - Mumbai`). |
| **Access controls** | Done | Enforced Supabase Auth + RLS, `requireAdmin()` / `assertAdmin()` on `/admin/*`, `/api/admin/*`, and server actions; verified zero server secrets in client bundles and `307`/`401` enforcement via `npm run security:audit`. | Run `supabase/migration.sql` in Supabase SQL Editor if not yet applied. |
| **Vulnerability disclosure** | Done | Published RFC 9116 `public/.well-known/security.txt` and responsible disclosure policy + email (`shubhdeepenterprise@gmail.com`) on `/security`. | Verified HTTP `200` via `npm run security:audit`. |
| **Incident history** | Done | Published transparent incident log on `/security` (`No disclosed customer data breaches or security incidents to date`). | Update `/security` if any future incident occurs. |
| **Penetration testing & audits** | Automated Done / 3rd-Party Optional | Executed `npm run security:audit` (**21/21 checks passed**), `npm run test:report` (**38/38 tests passed**), and `npm audit fix` (patched `axios`, `ws`, `source-map-js`, `picomatch`, `minimatch`, `flatted`, `ajv`, `vitest`). `/security` includes report-request workflow. | Optional: Run free external scans (**Mozilla Observatory**, **SecurityHeaders.com**, **SSL Labs**, **GitHub Dependabot/CodeQL**) on your live URL; 5 remaining prod audit items are `next` (16.0.10 → 16.4.6), `zod` (v3 → v4), and admin-only `xlsx`. |

## Privacy Checklist Status

| Item | Status | Implemented in Website / Repo |
| --- | --- | --- |
| **Privacy policy** | Done | Published `/privacy` with plain-language TL;DR summary, data collected, usage, retention schedule, and deletion request process (`shubhdeepenterprise@gmail.com`). |
| **Terms of service** | Done | Published `/terms` with plain-language summary, user responsibilities, acceptable use, order/cancellation rules, limitation of liability, and Pune/India governing law. |
| **Cookie policy** | Done | Published standalone `/cookies` detailing `sb-*-auth-token` cookies, `localStorage` keys (`cart-storage`, `shippingAddress`, `theme`), Razorpay checkout session, and browser control instructions. |
| **Last updated date** | Done | Displayed clearly at the top of `/privacy`, `/terms`, and `/cookies` (`November 30, 2026`, `Version 1.0`). |
| **Version history / changelog** | Done | Included plain-English Version History & Changelog section on every legal page via `LegalDocumentLayout`. |
| **Contact for legal queries** | Done | Dedicated Privacy & Legal Contact block (`shubhdeepenterprise@gmail.com`, `9922914315 / 9822438092`, Dhayari, Pune address) on every legal page, plus Footer & Signup links. |

## Billing Checklist Status

| Item | Status | Implemented in Website / Repo |
| --- | --- | --- |
| **Payment method/s used** | Done | `/billing` allows adding, updating, setting default, and removing masked payment methods (UPI ID / Card last-4 & expiry; never stores CVV or full PAN), and enforces blocking removal of the last remaining method while a paid subscription is active. |
| **History & PDF invoices** | Done | `/billing` lists all past orders and subscription charges with client-side PDF invoice download buttons (`downloadOrderInvoicePdf` & `downloadBillingEventInvoicePdf` via `jsPDF`). |
| **Plan details & upgrade/change** | Done | Displays current active plan (`Standard Pay-As-You-Go` Free Tier) with features, pricing, next billing date, and a plan comparison view marking higher paid tiers (`Student & Home Plus`, `School & Office Pro`) as **Coming Soon**. |
| **Promo or discount code** | Done | Interactive promo code validator & saver on `/billing` with instant price calculation and removal toggle (without exposing sample codes on the UI). |
| **Additional details (seats, roles & metrics)** | Done | Live buyer seat management (`Owner`, `Buyer`, `Viewer` roles within plan limits) plus real-time order metrics (Total Orders, Online vs COD count, Total Spend, PDF Invoices ready). |
| **Next payment** | Done | Dedicated Next Payment card showing scheduled upcoming amount (with promo discount), billing date, and default payment method, or paused/pay-as-you-go status when inactive. |
| **Cancel subscription** | Done | Clear Cancel Subscription section on `/billing` with confirmation prompt that immediately stops future recurring subscription renewals. |

## Cart Checklist Status

| Item | Status | Implemented in Website / Repo |
| --- | --- | --- |
| **Item name and image** | Done | `/cart` displays every product's thumbnail image and clickable title matching `/product/[id]`. |
| **Update or remove item** | Done | Quantity adjusters (`-` / `+` capped cleanly to available stock), inline **Change Variant** selector, and **Remove** / **Clear Cart** actions directly on `/cart`. |
| **Item variations** | Done | Explicit opt-in Color, Size / Pack, and Style / Type variations configurable via Admin Product Add/Edit (`ProductForm`), `POST /api/admin/products`, and bulk upload (never added by default); selectable on `/product/[id]` and editable in cart. |
| **Promo or discount code** | Done | Interactive promo input on `/cart` showing immediate accepted/rejected feedback in session memory (never persisted stale on reload), updating checkout & server-side `createOrder` totals automatically without exposing sample codes. |
| **Accepted payment methods** | Done | Dedicated **Accepted Payment Methods** trust badges (`UPI`, `VISA`, `Mastercard`, `RuPay`, `Razorpay`, `Cash on Delivery`) rendered via `PaymentBadges` in `/cart` and `/checkout`. |
| **Link to support** | Done | Clear support strip on `/cart` (both empty and active cart views) linking to `/contact`, WhatsApp (`9822438092`), and phone support (`9922914315 / 9822438092`). |
| **Checkout button** | Done | Prominent **Proceed to Checkout** button with live post-discount total linking straight into `/checkout`. |
| **Suggested add-ons** | Done | Live complementary stationery suggestions served via `GET /api/products/addons` (`getSuggestedAddOns`) with one-click Add-to-Cart cards. |

## Footer Checklist Status

| Item | Status | Implemented in Website / Repo |
| --- | --- | --- |
| **Size and responsiveness** | Done | Full-width `w-full` dark footer with `container mx-auto px-4` and responsive `grid-cols-1 sm:grid-cols-2 lg:grid-cols-4` layout in `components/Footer.tsx`. |
| **Style** | Done | High-contrast deep slate (`bg-slate-950`) with `border-t-4 border-amber-500/80` and amber section headers separating footer clearly from both light and dark page bodies. |
| **Content links** | Done | Interactive Shop & Account links (`/category/all`, `/cart`, `/wishlist`, `/orders`, `/billing`, `/contact`) with hover and underline states. |
| **Legal and compliance links** | Done | Complete Legal & Compliance column and bottom bar linking to `/privacy`, `/terms`, `/refund-policy`, `/cookies`, `/security`, and `/.well-known/security.txt`. |
| **Logo or name of business** | Done | Clickable logo, store title (`Shubhdeep Marketplace`), and tagline linking directly back to `/` homepage. |
| **Hierarchy and layout** | Done | Balanced 4-column top grid (Brand/Tagline, Shop & Account, Legal & Compliance, Store & Support with Connect With Us actions) above the bottom copyright/utility bar. |
| **Social media** | Done | Official WhatsApp (`9822438092`), Google Maps Store Profile, and Email channels grouped neatly under Connect With Us inside the Store & Support column. |
| **Mobile app download actions** | N/A (Web App) | Not applicable because Shubhdeep Marketplace operates as a mobile-responsive web application with no iOS/Android app store binaries. |
| **Regulatory and trust certifications** | On `/security` | Kept out of footer per preference for minimal layout; trust & security declarations remain linked via `/security` and `/.well-known/security.txt`. |
| **Back to top button** | Done | Smooth-scrolling `BackToTopButton` rendered in the bottom footer utility bar. |
| **Contact methods** | Done | Email (`shubhdeepenterprise@gmail.com`), dual phones (`9922914315`, `9822438092`), Google Maps store address, business hours, and Connect With Us buttons. |
| **Partner logos** | Removed per preference | Removed partner strip from footer to keep footer clean and uncluttered. |
| **Accepted payment methods** | Shown in Cart & Checkout | Removed from footer per preference; displayed on `/cart` and `/checkout` via `PaymentBadges`. |

## 404 Page Checklist Status

| Item | Status | Implemented in Website / Repo |
| --- | --- | --- |
| **Logo** | Done | Clickable **Shubhdeep Marketplace** logo mark (`/logo.jpg`) linking home in `app/not-found.tsx`. |
| **Title** | Done | Clear Error 404 badge (`Error 404 | Missing Page`) and prominent display heading (`404: Page Not Found`) plus page SEO metadata title. |
| **Description** | Done | Friendly stationery-themed explanation explaining why the user landed here (typo, moved, or removed page). |
| **Links & search bar** | Done | Prominent **Return to Homepage** (`/`), **Contact Support** (`/contact`), interactive catalog **Search Bar** (`NotFoundSearch` navigating to `/category/all?search=...`), plus quick links to `/category/all`, `/wishlist`, and `/orders`. |
| **Illustrations, patterns & visual flair** | Done | Styled in **Academic Parchment** (`surface-warm`) with ruled-grid desk background pattern and a custom inline SVG illustration of an open spiral `404` notebook, ruler, and fountain pen. |

## Operational & Payment Go-Live Status

- [x] **Security Headers & `security.txt`**: Active & verified (`27/27` checks passed, including custom `404` page, `/refund-policy` `200`, `/billing` `307`, `/admin/logs` `307`, and `/api/admin/products`, `/api/admin/products/voice-extract` & `/api/admin/logs` `401` protection).
- [x] **Automated Unit, Integration & Security Suite**: `79/79` Vitest tests across all 4 OpenTestAI phases (Phase 1 critical APIs, Phase 2 storefront/cart/wishlist/variant/image suites, Phase 3 auth/billing/orders/settings lifecycle & cancelled-order free-shipping preservation, Phase 4 compliance/accessibility/contrast/performance) + live browser OpenTestAI audit on `https://shubhdeep-marketplace.vercel.app/` (`18/18` functional Phase 1-4 checks passed, `0` console errors, `0` failed API/asset requests, recorded in `docs/Shubhdeep-Marketplace-Test-Cases.xlsx`).
- [x] **Stitch Design System & Storefront Revamp**: Applied Google Stitch **Academic Parchment** tokens, revamped `/` storefront homepage with **Offer Closes In** countdown, **Curated Package Bundles / Kits**, **Wishlist** (`/wishlist`), **Real Product Ratings & Reviews** (`/product/[id]` + `product_reviews` / Supabase store with zero fake ratings), **Selling Price + MRP Strikethrough**, and **7-Day Replacement & Refund Policy** (`/refund-policy`).
- [x] **SOC 2 365-Day Audit & Log Retention Policy**: Enforced `SOC2_LOG_RETENTION_DAYS >= 365` with automatic secret redaction, `retain_until` tracking in `application_logs`, tamper-resistant pruning (only logs > 365 days can be pruned), and Admin Audit Viewer (`/admin/logs`).
- [x] **Preloaded Shipping Rule & Opt-In Variants**: Preloaded user order count in `Providers` to eliminate Cart/Checkout shipping fee flicker (`Free` on 1st non-cancelled order and on subsequent orders `>= ₹500`, otherwise `₹49`), announced via top `AnnouncementBanner`, with product variants explicitly configurable in Admin Add/Edit & `/api/admin/products` and omitted by default unless enabled.
- [ ] **Admin Voice AI Keys (`GROQ_API_KEY` / `GEMINI_API_KEY`)**: Configured placeholders in `.env` and `.env.example` for the Admin Add Product Voice Assistant (`/admin/products/new`); paste your real Groq or Gemini key into `.env` (and Vercel Environment Variables).
- [ ] **Razorpay Live Mode**: **In Test Mode (Live Website Under Review)** (Test Mode checkout & signature verification `success@razorpay` / `4111 1111 1111 1111` active while Razorpay reviews the submitted live site link; switch to `rzp_live_...` keys & redeploy once approved).
- [ ] **Supabase Migration (`supabase/migration.sql`)**: Ensure executed once in Supabase SQL Editor (`orders_status_check`, `products.mrp`, `settings`, `pg_trgm`, `contact_messages`, `billing_profiles`).
- [ ] **Contact Email Transport (`RESEND_API_KEY`)**: Optional, currently using strict validation + `mailto:` & WhatsApp fallback until `RESEND_API_KEY` is set.
