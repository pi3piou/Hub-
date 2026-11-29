import { NextResponse } from 'next/server';
import { BASE_URL } from '@/lib/anime';

/*
 * =========================================================
 * L'ADRESSE D'UN ÉPISODE, À LA DEMANDE
 *
 * Depuis le 12 novembre 2026, une page d'Anime-Sama ne porte
 * plus les adresses des vidéos : seulement des identifiants
 * (`lien:178712`) et un jeton valable 24 h. L'adresse réelle
 * se demande à `/api/lien.php` au moment de regarder.
 *
 * Cette route est ce moment-là. Elle REDIRIGE plutôt que de
 * renvoyer l'adresse en JSON : un `<iframe src>` suit une
 * redirection tout seul, donc le lecteur de la PWA n'a pas
 * une ligne à changer, et l'adresse de l'hébergeur — qui
 * expire, elle aussi — ne traîne nulle part.
 *
 * Elle ne résout QUE l'épisode ouvert. Résoudre une saison
 * entière à l'avance, ce serait quarante-huit requêtes pour
 * en regarder une.
 * =========================================================
 */

export const dynamic = 'force-dynamic';

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) ' +
  'AppleWebKit/537.36 Chrome/124 Safari/537.36';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);

  const jeton = searchParams.get('j')?.trim();
  const id = searchParams.get('l')?.trim();

  if (!jeton || !id || !/^\d+$/.test(id)) {
    return NextResponse.json(
      { error: 'Lien incomplet' },
      { status: 400 }
    );
  }

  const target =
    `${BASE_URL}/api/lien.php` +
    `?j=${encodeURIComponent(jeton)}` +
    `&l=${encodeURIComponent(id)}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const response = await fetch(target, {
      signal: controller.signal,
      cache: 'no-store',

      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json,*/*;q=0.8',
        'X-Requested-With': 'XMLHttpRequest',
        Referer: `${BASE_URL}/`,
      },
    });

    if (!response.ok) {
      return NextResponse.json(
        { error: 'Hébergeur injoignable', statut: response.status },
        { status: 502 }
      );
    }

    const answer = (await response.json()) as {
      u?: string;
      erreur?: string;
    };

    if (answer?.u) {
      /*
       * 302 et non 301 : l'adresse derrière ce lien change à
       * chaque résolution. Une redirection permanente serait
       * mise en cache par le navigateur et servirait demain une
       * adresse morte.
       */
      return NextResponse.redirect(answer.u, {
        status: 302,
        headers: { 'Cache-Control': 'no-store' },
      });
    }

    /*
     * « expire » : le jeton a plus de 24 h. Il vit dans la
     * réponse de /api/anime/episodes, qui est en cache un quart
     * d'heure — recharger la fiche suffit à en obtenir un neuf.
     */
    return NextResponse.json(
      {
        error:
          answer?.erreur === 'expire'
            ? 'Lien expiré, recharge la fiche'
            : 'Lien refusé',
        raison: answer?.erreur ?? 'inconnue',
      },
      { status: 410 }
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
