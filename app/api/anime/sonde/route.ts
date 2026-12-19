import { NextResponse } from 'next/server';
import { BASE_URL } from '@/lib/animeHost';

/*
 * SONDE TEMPORAIRE — à supprimer une fois le diagnostic fait.
 *
 * Depuis le 19/12/2026, /api/lien.php répond 401 à notre
 * serveur alors qu'il répond au navigateur. Trois hypothèses,
 * trois essais, et aucun contenu renvoyé : seulement des codes
 * HTTP.
 *
 *   A : jeton frais, sans cookie ni referer précis
 *   B : + les cookies reçus avec la page
 *   C : + le referer exact de la page
 */

export const dynamic = 'force-dynamic';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);

  const slug = (searchParams.get('slug') || 'dandadan').trim();
  const part = (searchParams.get('part') || 'saison2').trim();
  const lang = (searchParams.get('lang') || 'vostfr').trim();

  const pageUrl =
    BASE_URL + '/catalogue/' + slug + '/' + part + '/' + lang + '/';

  try {
    const page = await fetch(pageUrl, {
      cache: 'no-store',
      headers: { 'User-Agent': UA, Accept: 'text/html,*/*;q=0.8' },
    });

    const html = await page.text();

    const jeton =
      html.match(/epsJeton\s*=\s*"([^"]+)"/)?.[1] || '';

    const id =
      searchParams.get('l') ||
      html.match(/"lien:(\d+)"/)?.[1] ||
      '';

    const cookies = (page.headers.getSetCookie?.() || [])
      .map((entry) => entry.split(';')[0])
      .join('; ');

    const target =
      BASE_URL + '/api/lien.php?j=' + encodeURIComponent(jeton) + '&l=' + id;

    const essai = async (headers: Record<string, string>) => {
      const r = await fetch(target, { cache: 'no-store', headers });
      const body = await r.text();

      return {
        statut: r.status,
        /* La forme de la réponse, pas son contenu. */
        aAdresse: /"u"\s*:/.test(body),
        erreur: body.match(/"erreur"\s*:\s*"([^"]*)"/)?.[1] || null,
        taille: body.length,
      };
    };

    return NextResponse.json({
      page: { statut: page.status, taille: html.length, jeton: Boolean(jeton), cookies: Boolean(cookies) },
      id,
      A: await essai({ 'User-Agent': UA, Accept: 'application/json,*/*' }),
      B: await essai({ 'User-Agent': UA, Accept: 'application/json,*/*', Cookie: cookies }),
      C: await essai({
        'User-Agent': UA,
        Accept: 'application/json,*/*',
        Cookie: cookies,
        Referer: pageUrl,
        'X-Requested-With': 'XMLHttpRequest',
      }),
    });
  } catch (error) {
    return NextResponse.json({ erreur: String(error).slice(0, 200) });
  }
}
