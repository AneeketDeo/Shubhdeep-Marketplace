import { Product } from '@/lib/types/database';

export type CuratedBundle = {
  id: string;
  badge: string;
  title: string;
  subtitle: string;
  highlights: string[];
  items: Product[];
  sellingTotal: number;
  mrpTotal: number;
  savingsAmount: number;
  savingsPercent: number;
};

function pickUniqueProducts(
  candidates: Product[],
  usedIds: Set<string>,
  matcher: RegExp,
  count: number
): Product[] {
  const matched = candidates.filter(
    (p) =>
      p.stock > 0 &&
      !usedIds.has(p.id) &&
      matcher.test(`${p.title} ${p.category?.name || ''} ${p.description || ''}`)
  );
  const chosen = matched.slice(0, count);
  chosen.forEach((p) => usedIds.add(p.id));
  return chosen;
}

function buildBundleFromItems(
  id: string,
  badge: string,
  title: string,
  subtitle: string,
  highlights: string[],
  items: Product[]
): CuratedBundle | null {
  if (items.length < 2) return null;

  const sellingTotal = Math.round(items.reduce((sum, item) => sum + Number(item.price), 0) * 100) / 100;
  const mrpTotal =
    Math.round(
      items.reduce((sum, item) => {
        const effectiveMrp = item.mrp && item.mrp > item.price ? Number(item.mrp) : Math.round(Number(item.price) * 1.15);
        return sum + effectiveMrp;
      }, 0) * 100
    ) / 100;
  const savingsAmount = Math.max(0, Math.round((mrpTotal - sellingTotal) * 100) / 100);
  const savingsPercent = mrpTotal > 0 ? Math.round((savingsAmount / mrpTotal) * 100) : 0;

  return {
    id,
    badge,
    title,
    subtitle,
    highlights,
    items,
    sellingTotal,
    mrpTotal,
    savingsAmount,
    savingsPercent,
  };
}

/**
 * Dynamically builds curated stationery & study package bundles from real in-stock catalog items.
 */
export function buildCuratedBundles(products: Product[]): CuratedBundle[] {
  const inStock = products.filter((p) => Number(p.stock) > 0);
  if (inStock.length < 2) return [];

  const definitions = [
    {
      id: 'exam-prep-kit',
      badge: 'Semester Essential',
      title: 'Exam Prep & Study Combo Kit',
      subtitle: 'Registers, smooth pens, and daily desk tools packed for focused revision.',
      highlights: ['Ready-to-ship genuine brands', 'Combined MRP value savings'],
      matcher: /notebook|register|book|pen|pencil|marker|highlighter|diary|pad/i,
    },
    {
      id: 'art-craft-starter-kit',
      badge: 'Creative Studio',
      title: 'Art, Craft & Paper Studio Bundle',
      subtitle: 'Fine papers, colors, and craft tools curated for studio projects and submissions.',
      highlights: ['Curated stationery assortment', 'Qualifies toward ₹500 free delivery'],
      matcher: /paper|handmade|craft|art|paint|brush|sketch|color|crayon|canvas|glue|tape/i,
    },
    {
      id: 'office-desk-pack',
      badge: 'Office & Campus',
      title: 'All-in-One Desk & Organizer Pack',
      subtitle: 'Complete everyday workspace setup covering writing, filing, and desktop essentials.',
      highlights: ['Ideal for students & home offices', '7-day replacement guarantee'],
      matcher: /file|folder|stapler|clip|scissors|ruler|calculator|pen|notebook|pad|office/i,
    },
  ];

  const bundles: CuratedBundle[] = [];

  for (const def of definitions) {
    const used = new Set<string>();
    const chosen = pickUniqueProducts(inStock, used, def.matcher, 3);
    // Top up to 3 items from remaining in-stock catalog so every kit feels complete
    if (chosen.length < 3) {
      for (const fallbackItem of inStock) {
        if (!used.has(fallbackItem.id)) {
          chosen.push(fallbackItem);
          used.add(fallbackItem.id);
        }
        if (chosen.length >= 3) break;
      }
    }

    // Avoid duplicating the exact same product-ID set across two bundles
    const signature = chosen
      .map((i) => i.id)
      .sort()
      .join('|');
    const duplicate = bundles.some(
      (b) =>
        b.items
          .map((i) => i.id)
          .sort()
          .join('|') === signature
    );
    if (duplicate && bundles.length > 0) continue;

    const built = buildBundleFromItems(
      def.id,
      def.badge,
      def.title,
      def.subtitle,
      def.highlights,
      chosen
    );
    if (built) bundles.push(built);
  }

  return bundles;
}
