import { NextResponse } from 'next/server';
import { BASE_URL } from '@/lib/animeHost';

/*
 * =========================================================
 * L'ADRESSE D'UN ÉPISODE, À LA DEMANDE
 *
 * Depuis le 12 novembre 2026, une page d'Anime-Sama ne porte
 * plus les adresses des vidéos : seulement des identifiants
 * (lien:178712) et un jeton. L'adresse réelle se demande à
 * /api/lien.php au moment de regarder.
 *
 * Cette route est ce moment-là. Elle REDIRIGE plutôt que de
 * renvoyer l'adresse en JSON : un <iframe src> suit une
 * redirection tout seul, donc le lecteur de la PWA n'a pas
 * une ligne à changer, et l'adresse de l'hébergeur — qui
 * expire, elle aussi — ne traîne nulle part.
 *
 * -------------------------------------------------------
 * LE JETON NE VOYAGE PAS (19 décembre 2026)
 *
 * Jusqu'ici on réutilisait le jeton lu au moment de dresser
 * la liste des épisodes. Anime-Sama s'est mis à répondre 401 :
 * un jeton frappé pour une requête n'est pas accepté depuis
 * une autre. Vérifié : dans une même requête, il passe.
 *
 * On en refabrique donc un ici, en relisant la page de la
 * partie — d'où les paramètres s, p et g qui l'accompagnent.
 * Ça coûte une page de plus au lancement d'un épisode, et
 * seulement à ce moment-là.
 *
 * Le jeton reçu reste le plan B : si la page ne se lit pas,
 * on tente quand même avec lui.
 * =========================================================
 */

export const dynamic = 'force-dynamic';

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) ' +
  'AppleWebKit/537.36 Chrome/124 Safari/537.36';

interface Answer {
  u?: string;
  erreur?: string;
}

async function demander(
  jeton: string,
  id: string,
  referer: string,
  cookies: string
) {
  const target =
    BASE_URL +
    '/api/lien.php?j=' +
    encodeURIComponent(jeton) +
    '&l=' +
    encodeURIComponent(id);

  const headers: Record<string, string> = {
    'User-Agent': USER_AGENT,
    Accept: 'application/json,*/*;q=0.8',
    'X-Requested-With': 'XMLHttpRequest',
    Referer: referer,
  };

  if (cookies) headers.Cookie = cookies;

  const response = await fetch(target, {
    cache: 'no-store',
    headers,
  });

  if (!response.ok) {
    return { statut: response.status, answer: null as Answer | null };
  }

  return {
    statut: response.status,
    answer: (await response.json()) as Answer,
  };
}

/* La page de la partie : un jeton neuf, et ses cookies. */

async function relirePage(pageUrl: string) {
  const response = await fetch(pageUrl, {
    cache: 'no-store',
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
      'Accept-Language': 'fr-FR,fr;q=0.9',
    },
  });

  if (!response.ok) return null;

  const html = await response.text();

  const jeton = html.match(/epsJeton\s*=\s*"([^"]+)"/)?.[1];

  if (!jeton) return null;

  const cookies = (response.headers.getSetCookie?.() || [])
    .map((entry) => entry.split(';')[0])
    .join('; ');

  return { jeton, cookies };
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);

  const jetonRecu = searchParams.get('j')?.trim() || '';
  const id = searchParams.get('l')?.trim();

  const slug = searchParams.get('s')?.trim();
  const part = searchParams.get('p')?.trim();
  const lang = searchParams.get('g')?.trim();

  if (!id || !/^\d+$/.test(id)) {
    return NextResponse.json(
      { error: 'Lien incomplet' },
      { status: 400 }
    );
  }

  const pageUrl =
    slug && part && lang
      ? BASE_URL +
        '/catalogue/' +
        encodeURIComponent(slug) +
        '/' +
        encodeURIComponent(part) +
        '/' +
        encodeURIComponent(lang) +
        '/'
      : BASE_URL + '/';

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 9000);

  try {
    const frais =
      slug && part && lang ? await relirePage(pageUrl) : null;

    let tentative = frais
      ? await demander(frais.jeton, id, pageUrl, frais.cookies)
      : { statut: 0, answer: null as Answer | null };

    /* Page illisible, ou refus quand même : le jeton d'origine
       vaut mieux que rien. */
    if (!tentative.answer?.u && jetonRecu) {
      tentative = await demander(jetonRecu, id, pageUrl, '');
    }

    const adresse = tentative.answer?.u;

    if (adresse) {
      /*
       * 302 et non 301 : l'adresse derrière ce lien change à
       * chaque résolution. Une redirection permanente serait
       * mise en cache par le navigateur et servirait demain
       * une adresse morte.
       */
      return NextResponse.redirect(adresse, {
        status: 302,
        headers: { 'Cache-Control': 'no-store' },
      });
    }

    return NextResponse.json(
      {
        error:
          tentative.answer?.erreur === 'expire'
            ? 'Lien expiré, recharge la fiche'
            : 'Hébergeur injoignable',
        statut: tentative.statut,
        raison: tentative.answer?.erreur ?? 'inconnue',
      },
      { status: 502 }
    );
  } catch {
    return NextResponse.json(
      { error: 'Hébergeur injoignable' },
      { status: 504 }
    );
  } finally {
    clearTimeout(timeout);
  }
}
