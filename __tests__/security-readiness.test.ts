import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const nextConfig = require('../next.config.js');

describe('Production Readiness — Security Headers, security.txt & Secret Hygiene', () => {
  it('configures HSTS, nosniff, X-Frame-Options, Referrer-Policy, and Permissions-Policy headers', async () => {
    expect(typeof nextConfig.headers).toBe('function');
    const headerRules = await nextConfig.headers();
    expect(Array.isArray(headerRules)).toBe(true);
    expect(headerRules[0].source).toBe('/:path*');

    const keys = headerRules[0].headers.map((h: { key: string }) => h.key);
    expect(keys).toContain('Strict-Transport-Security');
    expect(keys).toContain('X-Content-Type-Options');
    expect(keys).toContain('X-Frame-Options');
    expect(keys).toContain('Referrer-Policy');
    expect(keys).toContain('Permissions-Policy');

    const permPolicy = headerRules[0].headers.find(
      (h: { key: string; value: string }) => h.key === 'Permissions-Policy'
    );
    expect(permPolicy?.value).toContain('microphone=(self)');
  });

  it('publishes valid RFC 9116 /.well-known/security.txt with store contact email', () => {
    const secTxtPath = path.join(process.cwd(), 'public', '.well-known', 'security.txt');
    expect(fs.existsSync(secTxtPath)).toBe(true);
    const content = fs.readFileSync(secTxtPath, 'utf8');
    expect(content).toContain('Contact: mailto:shubhdeepenterprise@gmail.com');
    expect(content).toContain('Expires:');
    expect(content).toContain('Policy: /security#vulnerability-disclosure');
  });

  it('does not expose server-only secret env vars in client components', () => {
    const clientDirs = ['components', 'app'].map((d) => path.join(process.cwd(), d));
    const forbidden = [
      'SUPABASE_SERVICE_ROLE_KEY',
      'RAZORPAY_KEY_SECRET',
      'RESEND_API_KEY',
      'GROQ_API_KEY',
      'GEMINI_API_KEY',
    ];

    function walk(dir: string): string[] {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      const files: string[] = [];
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) files.push(...walk(full));
        else if (entry.name.endsWith('.tsx') || entry.name.endsWith('.ts')) files.push(full);
      }
      return files;
    }

    for (const rootDir of clientDirs) {
      for (const file of walk(rootDir)) {
        const src = fs.readFileSync(file, 'utf8');
        const isClientComponent =
          src.startsWith("'use client'") || src.startsWith('"use client"');
        if (isClientComponent) {
          for (const secret of forbidden) {
            expect(src).not.toContain(secret);
          }
        }
      }
    }
  });

  it('publishes user-readable Privacy, Terms, Cookie, and Security pages without internal technical details', () => {
    const pages = [
      { file: 'app/privacy/page.tsx', extra: 'Requesting Deletion' },
      { file: 'app/terms/page.tsx', extra: 'Limitation of Liability' },
      { file: 'app/cookies/page.tsx', extra: 'Shopping Cart Items' },
      { file: 'app/refund-policy/page.tsx', extra: '7-Day Replacement Guarantee' },
    ];

    const technicalTokens = [
      'SUPABASE_SERVICE_ROLE_KEY',
      'RAZORPAY_KEY_SECRET',
      'ADMIN_EMAIL',
      'RESEND_API_KEY',
      'cart-storage',
      'sb-*-auth-token',
      'assertAdmin()',
      'requireAdmin()',
      'bcrypt',
      'HMAC-SHA256',
    ];

    for (const p of pages) {
      const content = fs.readFileSync(path.join(process.cwd(), p.file), 'utf8');
      expect(content).toContain('lastUpdated=');
      expect(content).toContain('plainLanguageSummary');
      expect(content).toContain('changelog');
      expect(content).toContain(p.extra);
      for (const token of technicalTokens) {
        expect(content).not.toContain(token);
      }
    }

    const secContent = fs.readFileSync(
      path.join(process.cwd(), 'app/security/page.tsx'),
      'utf8'
    );
    for (const token of technicalTokens) {
      expect(secContent).not.toContain(token);
    }

    const layoutContent = fs.readFileSync(
      path.join(process.cwd(), 'components', 'LegalDocumentLayout.tsx'),
      'utf8'
    );
    expect(layoutContent).toContain('shubhdeepenterprise@gmail.com');
    expect(layoutContent).toContain('Version History');
  });

  it('implements clean Footer checklist elements (brand home link, legal links, contact/connect section, back-to-top, zero em dashes)', () => {
    const footerContent = fs.readFileSync(
      path.join(process.cwd(), 'components', 'Footer.tsx'),
      'utf8'
    );
    const backToTopContent = fs.readFileSync(
      path.join(process.cwd(), 'components', 'BackToTopButton.tsx'),
      'utf8'
    );

    expect(footerContent).toContain('href="/"');
    expect(footerContent).toContain('href="/privacy"');
    expect(footerContent).toContain('href="/terms"');
    expect(footerContent).toContain('href="/refund-policy"');
    expect(footerContent).toContain('href="/cookies"');
    expect(footerContent).toContain('href="/security"');
    expect(footerContent).toContain('href="/.well-known/security.txt"');
    expect(footerContent).toContain('9922914315');
    expect(footerContent).toContain('9822438092');
    expect(footerContent).toContain('https://wa.me/919822438092');
    expect(footerContent).toContain('shubhdeepenterprise@gmail.com');
    expect(footerContent).toContain('Connect With Us');
    expect(footerContent).toContain('<BackToTopButton />');
    expect(footerContent).not.toContain('Technology &amp; Payment Partners');
    expect(footerContent).not.toContain('<PaymentBadges');
    expect(footerContent).not.toContain('PCI-DSS Level 1');
    expect(backToTopContent).toContain('window.scrollTo');
    expect(footerContent).not.toMatch(/\u2014|&mdash;/);
  });

  it('implements clean 404 Page Checklist elements (logo, clear title, description, homepage/contact/search links, stationery illustration, zero em dashes)', () => {
    const notFoundContent = fs.readFileSync(
      path.join(process.cwd(), 'app/not-found.tsx'),
      'utf8'
    );
    const searchContent = fs.readFileSync(
      path.join(process.cwd(), 'components/NotFoundSearch.tsx'),
      'utf8'
    );

    expect(notFoundContent).toContain('/logo.jpg');
    expect(notFoundContent).toContain('404: Page Not Found');
    expect(notFoundContent).toContain('href="/"');
    expect(notFoundContent).toContain('href="/contact"');
    expect(notFoundContent).toContain('<NotFoundSearch />');
    expect(notFoundContent).toContain('<svg');
    expect(notFoundContent).toContain('backgroundImage');
    expect(searchContent).toContain('/category/all?search=');
    expect(notFoundContent).not.toMatch(/\u2014|&mdash;/);
    expect(searchContent).not.toMatch(/\u2014|&mdash;/);
  });
});
