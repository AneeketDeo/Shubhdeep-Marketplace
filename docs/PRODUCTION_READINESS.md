# Production Readiness Checklist — Shubhdeep Enterprises

Last audited: 2026-11-30

## Security Checklist Status

| Item | Status | Implemented in Website / Repo | User Action / External Dependency |
| --- | --- | --- | --- |
| **Certifications & compliance** | Partial (Provider-backed) | Published `/security` covering Razorpay PCI-DSS Level 1, Vercel/Supabase SOC 2 Type II & ISO 27001 infrastructure controls, and DPDP privacy alignment (with transparent note that no entity-level SOC 2/ISO/HIPAA audit is held). | Optional: Commission external SOC 2 / ISO 27001 audit if selling to enterprise procurement teams. |
| **Data encryption** | Done | HTTPS/TLS 1.2+ enforced; added HSTS (`Strict-Transport-Security`), `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy` in `next.config.js`; Supabase AES-256 at-rest + `bcrypt` password hashing; Razorpay `HMAC-SHA256` signature verification. | Ensure HTTPS-only custom domain in Vercel. |
| **Data residency** | Done (Needs region confirmation) | Documented on `/security`: Supabase project (`pyhxwlnytxpgbobhbrcn.supabase.co`), Razorpay India (INR), and client-side-only PDF invoice generation. | Verify exact AWS region in **Supabase Dashboard → Project Settings → General** if you want the exact region label (e.g. Mumbai `ap-south-1`) added. |
| **Access controls** | Done | Enforced Supabase Auth + RLS, `requireAdmin()` / `assertAdmin()` on `/admin/*`, `/api/admin/*`, and server actions; verified zero server secrets in client components (`__tests__/security-readiness.test.ts`). | Apply all RLS & constraint rules via `supabase/migration.sql` in Supabase SQL Editor. |
| **Vulnerability disclosure** | Done | Published RFC 9116 `public/.well-known/security.txt` and responsible disclosure policy + email (`shubhdeepenterprise@gmail.com`) on `/security`. | Monitor `shubhdeepenterprise@gmail.com` for any incoming reports. |
| **Incident history** | Done | Published transparent incident log on `/security` (`No disclosed customer data breaches or security incidents to date`). | Update `/security` if any future security incident occurs. |
| **Penetration testing & audits** | Automated Done / 3rd-Party Pending | Automated security tests (`npm run test:report`, 30 tests), HTTP header verification, and `npm audit --omit=dev` performed; `/security` includes report-request workflow. | Optional: Commission an external VAPT audit; review `npm audit --omit=dev` advisories (`next`, `axios`, `ws`, `zod`, `xlsx` — note `xlsx` is strictly admin-only). |

## Operational Go-Live Checklist

- [ ] Run `supabase/migration.sql` in Supabase SQL Editor (`orders_status_check` `'cancelled'`, `products.mrp`, `settings`, `pg_trgm` index, `contact_messages`).
- [ ] Switch Razorpay to **Live Mode** (`rzp_live_...` + matching secret) after KYC & UPI activation, and redeploy Vercel.
- [ ] Optional: Set `RESEND_API_KEY` in `.env.local` / Vercel for automated server-side email delivery from `/contact`.
- [ ] Review `npm audit --omit=dev` (11 advisories across `next`, `axios`, `ws`, `zod`, `xlsx` as of 2026-11-30) and schedule minor/major dependency upgrades when ready.
