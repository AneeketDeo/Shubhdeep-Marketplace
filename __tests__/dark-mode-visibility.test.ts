import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relPath), 'utf8');
}

describe('Dark Mode Visibility & Contrast Hygiene', () => {
  it('places form element defaults inside @layer base with html.dark support so dark text utilities are never overridden', () => {
    const css = readRepoFile('app/globals.css');
    expect(css).toContain('@layer base');
    expect(css).toContain('html.dark input:not([type="checkbox"])');
    expect(css).toContain('html.dark textarea');
    expect(css).toContain('html.dark select');
    expect(css).toContain('html.dark option');

    // Verify input/textarea/select defaults appear inside @layer base rather than before it
    const layerIdx = css.indexOf('@layer base');
    const firstInputRuleIdx = css.indexOf('input:not([type="checkbox"])');
    expect(layerIdx).toBeGreaterThan(-1);
    expect(firstInputRuleIdx).toBeGreaterThan(layerIdx);
  });

  it('keeps the top search bar input and dropdown readable in dark mode', () => {
    const navbar = readRepoFile('components/Navbar.tsx');
    expect(navbar).toContain('!bg-transparent text-sm text-gray-900 dark:text-slate-100');
    expect(navbar).toContain('dark:placeholder:text-slate-400');
    expect(navbar).toContain('bg-white dark:bg-slate-900 text-gray-900 dark:text-slate-100');
  });

  it('keeps all InvoiceProductParser controls, table text, and error/warning cells visible in dark mode', () => {
    const parser = readRepoFile('components/InvoiceProductParser.tsx');
    expect(parser).toContain('dark:bg-slate-900 text-slate-900 dark:text-slate-100');
    expect(parser).toContain('dark:bg-slate-800 text-slate-900 dark:text-white');
    expect(parser).toContain('dark:bg-amber-950/50 text-amber-950 dark:text-amber-100');
    expect(parser).toContain('dark:bg-red-950/50 text-red-900 dark:text-red-100');
    // Ensure modal wrapper sets readable text color in dark mode too
    const modal = readRepoFile('components/LazyInvoiceUpload.tsx');
    expect(modal).toContain('dark:bg-slate-900 text-slate-900 dark:text-slate-100');
  });

  it('keeps ProfileClient inputs and ProductReviews textarea readable in dark mode', () => {
    const profile = readRepoFile('components/ProfileClient.tsx');
    expect(profile).toContain('bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100');

    const reviews = readRepoFile('components/ProductReviews.tsx');
    expect(reviews).toContain('bg-white text-gray-900 text-sm');
  });
});
