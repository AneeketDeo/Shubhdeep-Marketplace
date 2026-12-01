# Production Readiness Checklist — Shubhdeep Enterprises

Last audited: 2026-11-30

## Security Checklist Status

| Item | Status | Implemented in Website / Repo | Notes / Next Step |
| --- | --- | --- | --- |
| **Certifications & compliance** | Partial (Provider-backed) | Published `/security` covering Razorpay PCI-DSS Level 1, Vercel/Supabase SOC 2 Type II & ISO 27001 infrastructure controls, and DPDP privacy alignment (transparently noting no entity-level SOC 2/ISO/HIPAA audit is held). | Optional: Commission an external audit if targeting enterprise procurement. |
| **Data encryption** | Done | HTTPS/TLS 1.2+ enforced; added HSTS (`Strict-Transport-Security`), `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy` in `next.config.js`; Supabase AES-256 at-rest + `bcrypt` password hashing; Razorpay `HMAC-SHA256` signature verification. | Verified live via `npm run security:audit`. |
| **Data residency** | Done | Published on `/security`: **South Asia (Mumbai)** for managed PostgreSQL/Auth (internal project ID omitted for security hygiene), Razorpay India (INR), and client-side-only PDF invoices. | Confirmed by owner (`South Asia - Mumbai`). |
| **Access controls** | Done | Enforced Supabase Auth + RLS, `requireAdmin()` / `assertAdmin()` on `/admin/*`, `/api/admin/*`, and server actions; verified zero server secrets in client bundles and `307`/`401` enforcement via `npm run security:audit`. | Run `supabase/migration.sql` in Supabase SQL Editor if not yet applied. |
| **Vulnerability disclosure** | Done | Published RFC 9116 `public/.well-known/security.txt` and responsible disclosure policy + email (`shubhdeepenterprise@gmail.com`) on `/security`. | Verified HTTP `200` via `npm run security:audit`. |
| **Incident history** | Done | Published transparent incident log on `/security` (`No disclosed customer data breaches or security incidents to date`). | Update `/security` if any future incident occurs. |
| **Penetration testing & audits** | Automated Done / 3rd-Party Optional | Executed `npm run security:audit` (**16/16 checks passed**), `npm run test:report` (**30/30 tests passed**), and `npm audit fix` (patched `axios`, `ws`, `source-map-js`, `picomatch`, `minimatch`, `flatted`, `ajv`, `vitest`). `/security` includes report-request workflow. | Optional: Run free external scans (**Mozilla Observatory**, **SecurityHeaders.com**, **SSL Labs**, **GitHub Dependabot/CodeQL**) on your live URL; 5 remaining prod audit items are `next` (16.0.10 → 16.4.6), `zod` (v3 → v4), and admin-only `xlsx`. |

## Privacy Checklist Status

| Item | Status | Implemented in Website / Repo |
| --- | --- | --- |
| **Privacy policy** | Done | Published `/privacy` with plain-language TL;DR summary, data collected, usage, retention schedule, and deletion request process (`shubhdeepenterprise@gmail.com`). |
| **Terms of service** | Done | Published `/terms` with plain-language summary, user responsibilities, acceptable use, order/cancellation rules, limitation of liability, and Pune/India governing law. |
| **Cookie policy** | Done | Published standalone `/cookies` detailing `sb-*-auth-token` cookies, `localStorage` keys (`cart-storage`, `shippingAddress`, `theme`), Razorpay checkout session, and browser control instructions. |
| **Last updated date** | Done | Displayed clearly at the top of `/privacy`, `/terms`, and `/cookies` (`November 30, 2026`, `Version 1.0`). |
| **Version history / changelog** | Done | Included plain-English Version History & Changelog section on every legal page via `LegalDocumentLayout`. |
| **Contact for legal queries** | Done | Dedicated Privacy & Legal Contact block (`shubhdeepenterprise@gmail.com`, `9922914315 / 9822438092`, Dhayari, Pune address) on every legal page, plus Footer & Signup links. |

## Operational & Payment Go-Live Status

- [x] **Security Headers & `security.txt`**: Active & verified (`16/16` checks passed).
- [x] **Automated Unit, Integration & Security Suite**: `30/30` Vitest tests + Excel test report (`docs/Shubhdeep-Marketplace-Test-Cases.xlsx`).
- [ ] **Razorpay Live Mode**: **In Test Mode (Live Website Under Review)** — Test Mode checkout & signature verification (`success@razorpay` / `4111 1111 1111 1111`) active while Razorpay reviews the submitted live site link. Switch to `rzp_live_...` keys & redeploy once approved.
- [ ] **Supabase Migration (`supabase/migration.sql`)**: Ensure executed once in Supabase SQL Editor (`orders_status_check`, `products.mrp`, `settings`, `pg_trgm`, `contact_messages`).
- [ ] **Contact Email Transport (`RESEND_API_KEY`)**: Optional — currently using strict validation + `mailto:` & WhatsApp fallback until `RESEND_API_KEY` is set.
