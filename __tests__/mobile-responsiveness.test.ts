import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

describe('Mobile Responsiveness & Touch Layout Invariants', () => {
  it('enforces horizontal overflow clipping without breaking sticky nav and adds touch-action manipulation', () => {
    const css = fs.readFileSync(
      path.join(process.cwd(), 'app/globals.css'),
      'utf8'
    );
    expect(css).toContain('overflow-x: clip;');
    expect(css).toContain('touch-action: manipulation;');
    expect(css).toContain('.no-scrollbar');
  });

  it('positions floating toast alerts within mobile viewport bounds', () => {
    const providersSrc = fs.readFileSync(
      path.join(process.cwd(), 'components/Providers.tsx'),
      'utf8'
    );
    expect(providersSrc).toContain('left-4 right-4 sm:left-auto');
  });

  it('makes Admin layout collapsible on mobile and wraps all admin data tables in overflow-x-auto', () => {
    const adminLayout = fs.readFileSync(
      path.join(process.cwd(), 'app/admin/(protected)/layout.tsx'),
      'utf8'
    );
    const adminSidebar = fs.readFileSync(
      path.join(process.cwd(), 'components/AdminSidebar.tsx'),
      'utf8'
    );
    const adminProducts = fs.readFileSync(
      path.join(process.cwd(), 'app/admin/(protected)/products/page.tsx'),
      'utf8'
    );
    const adminOrders = fs.readFileSync(
      path.join(process.cwd(), 'components/AdminOrdersList.tsx'),
      'utf8'
    );
    const categoryManager = fs.readFileSync(
      path.join(process.cwd(), 'components/CategoryManager.tsx'),
      'utf8'
    );

    expect(adminLayout).toContain('flex-col md:flex-row');
    expect(adminLayout).toContain('flex-1 min-w-0');
    expect(adminSidebar).toContain('aria-label="Toggle admin navigation"');
    expect(adminSidebar).toContain('hidden md:flex md:flex-col');
    expect(adminProducts).toContain('overflow-x-auto');
    expect(adminOrders).toContain('overflow-x-auto');
    expect(categoryManager).toContain('overflow-x-auto');
  });

  it('ensures storefront Navbar dropdown, ProductFilters, Cart, and ProductImageGallery adapt cleanly for mobile screens', () => {
    const navbarSrc = fs.readFileSync(
      path.join(process.cwd(), 'components/Navbar.tsx'),
      'utf8'
    );
    const filtersSrc = fs.readFileSync(
      path.join(process.cwd(), 'components/ProductFilters.tsx'),
      'utf8'
    );
    const cartSrc = fs.readFileSync(
      path.join(process.cwd(), 'app/cart/page.tsx'),
      'utf8'
    );
    const gallerySrc = fs.readFileSync(
      path.join(process.cwd(), 'components/ProductImageGallery.tsx'),
      'utf8'
    );

    expect(navbarSrc).toContain('w-[min(18rem,calc(100vw-2rem))]');
    expect(navbarSrc).toContain('flex-wrap md:flex-nowrap');
    expect(filtersSrc).toContain('grid grid-cols-2 sm:flex sm:flex-wrap');
    expect(cartSrc).toContain('h-9 w-9 flex items-center justify-center');
    expect(gallerySrc).toContain('Tap image to open zoomable gallery view');
  });
});
