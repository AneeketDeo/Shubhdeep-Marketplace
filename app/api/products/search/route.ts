import { NextRequest, NextResponse } from 'next/server';
import { searchProductsFast } from '@/lib/actions/products';

export async function GET(request: NextRequest) {
  try {
    const q = request.nextUrl.searchParams.get('q') || '';
    const limitParam = Number(request.nextUrl.searchParams.get('limit') || '8');
    const limit = Number.isFinite(limitParam) && limitParam > 0 ? Math.min(limitParam, 20) : 8;

    const results = await searchProductsFast(q, limit);

    return NextResponse.json(
      { results },
      {
        headers: {
          'Cache-Control': 'public, s-maxage=30, stale-while-revalidate=60',
        },
      }
    );
  } catch (error: any) {
    return NextResponse.json(
      { results: [], error: error.message || 'Search failed' },
      { status: 500 }
    );
  }
}
