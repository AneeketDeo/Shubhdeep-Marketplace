import { NextRequest, NextResponse } from 'next/server';
import { getSuggestedAddOns } from '@/lib/actions/products';

export async function GET(request: NextRequest) {
  try {
    const excludeParam = request.nextUrl.searchParams.get('exclude') || '';
    const titlesParam = request.nextUrl.searchParams.get('titles') || '';
    const limitParam = Number(request.nextUrl.searchParams.get('limit') || '4');
    const limit = Number.isFinite(limitParam) && limitParam > 0 ? Math.min(limitParam, 8) : 4;

    const excludeIds = excludeParam
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const cartTitles = titlesParam
      .split('|')
      .map((s) => s.trim())
      .filter(Boolean);

    const addons = await getSuggestedAddOns(excludeIds, cartTitles, limit);

    return NextResponse.json(
      { addons },
      {
        headers: {
          'Cache-Control': 'public, s-maxage=30, stale-while-revalidate=60',
        },
      }
    );
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Unable to fetch add-ons';
    return NextResponse.json({ addons: [], error: msg }, { status: 500 });
  }
}
