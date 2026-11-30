import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const { mockSearchProductsFast } = vi.hoisted(() => ({
  mockSearchProductsFast: vi.fn(),
}));

vi.mock('@/lib/actions/products', () => ({
  searchProductsFast: mockSearchProductsFast,
}));

import { fuzzySearchProducts, editDistance } from '@/lib/utils/fuzzySearch';
import { GET as searchRouteGet } from '@/app/api/products/search/route';

describe('User Side — Fuzzy Search & Speed', () => {
  const catalog = [
    {
      id: '1',
      title: 'Classic Ruled Notebook A5',
      description: '200 pages hardcover notebook',
      category: { name: 'Notebooks' },
    },
    {
      id: '2',
      title: 'Blue Gel Pen Pack',
      description: 'Smooth quick-dry 0.5mm pens',
      category: { name: 'Pens & Pencils' },
    },
    {
      id: '3',
      title: 'Graphite Drawing Pencils 12pc',
      description: 'Artist sketching pencil set',
      category: { name: 'Art Supplies' },
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('computes bounded Damerau-Levenshtein edit distance accurately', () => {
    expect(editDistance('notebook', 'notebok', 2)).toBe(1);
    expect(editDistance('pencil', 'pensil', 2)).toBe(1);
    expect(editDistance('pencil', 'completelydifferent', 2)).toBe(Infinity);
  });

  it('matches typos, prefixes, and out-of-order multi-word queries', () => {
    expect(fuzzySearchProducts(catalog, 'notebok')[0]?.id).toBe('1');
    expect(fuzzySearchProducts(catalog, 'pensil')[0]?.id).toBe('3');
    expect(fuzzySearchProducts(catalog, 'a5 notebook')[0]?.id).toBe('1');
    expect(fuzzySearchProducts(catalog, 'xyzunknown999')).toHaveLength(0);
  });

  it('searches 1,000 catalog items under 50ms', () => {
    const bigCatalog = Array.from({ length: 1000 }, (_, i) => ({
      id: String(i),
      title: i === 777 ? 'Executive Fountain Pen Gold' : `Stationery Item ${i}`,
      description: 'Quality office supply product',
      category: { name: i % 2 === 0 ? 'Notebooks' : 'Office Supplies' },
    }));

    const start = performance.now();
    const hits = fuzzySearchProducts(bigCatalog, 'fountan pen', 8);
    const elapsedMs = performance.now() - start;

    expect(hits[0]?.id).toBe('777');
    expect(elapsedMs).toBeLessThan(50);
  });

  it('returns cached fast search results from /api/products/search', async () => {
    mockSearchProductsFast.mockResolvedValue([catalog[0]]);

    const req = new NextRequest('http://localhost/api/products/search?q=notebok&limit=6');
    const res = await searchRouteGet(req);
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toContain('s-maxage=30');
    expect(data.results).toHaveLength(1);
    expect(mockSearchProductsFast).toHaveBeenCalledWith('notebok', 6);
  });
});
