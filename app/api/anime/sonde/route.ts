import { NextResponse } from 'next/server';

/*
 * SONDE TEMPORAIRE — à supprimer une fois le diagnostic fait.
 *
 * Elle dit seulement si Anime-Sama répond à notre serveur, et
 * sous quelle forme : code HTTP, taille, présence des tableaux
 * d'épisodes, page de vérification Cloudflare. Aucun contenu
 * n'est renvoyé.
 */

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);

  const slug = (searchParams.get('slug') || 'dandadan').trim();
  const part = (searchParams.get('part') || 'saison2').trim();
  const lang = (searchParams.get('lang') || 'vostfr').trim();

  const url =
    'https://anime-sama.to/catalogue/' +
    encodeURIComponent(slug) + '/' +
    encodeURIComponent(part) + '/' +
    encodeURIComponent(lang) + '/';

  try {
    const response = await fetch(url, {
      cache: 'no-store',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
        'Accept-Language': 'fr-FR,fr;q=0.9',
        Referer: 'https://anime-sama.to/',
      },
    });

    const text = await response.text();

    return NextResponse.json({
      url,
      statut: response.status,
      taille: text.length,
      eps1: text.includes('eps1'),
      epsJeton: text.includes('epsJeton'),
      cloudflare:
        text.includes('cf-browser-verification') ||
        text.includes('Attention Required') ||
        text.includes('challenge-platform'),
      serveur: response.headers.get('server'),
    });
  } catch (error) {
    return NextResponse.json({
      url,
      erreur: String(error).slice(0, 200),
    });
  }
}
