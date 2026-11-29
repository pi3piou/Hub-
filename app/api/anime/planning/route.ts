import { NextResponse } from 'next/server';

import { fetchText } from '@/lib/anime';
import { PLANNING_URL } from '@/lib/planning';
import { parsePlanningCards } from '@/lib/planningCards';

export async function GET() {
  const html = await fetchText(PLANNING_URL, 3600);

  if (!html) {
    return NextResponse.json(
      { error: 'Planning indisponible' },
      { status: 502 }
    );
  }

  /* Cartes refaites par Anime-Sama en novembre 2026 : le
     lien n'est plus le premier attribut. Voir
     lib/planningCards.ts. */
  const items = parsePlanningCards(html);

  return NextResponse.json(
    {
      items,
      total: items.length,
      fetchedAt: Date.now(),
    },
    {
      headers: {
        'Content-Type':
          'application/json; charset=utf-8',

        'Cache-Control':
          'public, s-maxage=3600, stale-while-revalidate=86400',
      },
    }
  );
}
