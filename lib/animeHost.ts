/*
 * =========================================================
 * L'ADRESSE D'ANIME-SAMA, EN UN SEUL ENDROIT
 *
 * Le site change de nom de domaine quand l'ancien se fait
 * bloquer : .to en novembre 2026, .tv en décembre. À chaque
 * fois, tout s'arrête — catalogue, épisodes, planning — et
 * sans message d'erreur clair, puisque le serveur répond
 * poliment qu'il ne trouve rien.
 *
 * Deux conséquences tirées de ces deux pannes :
 *
 *   1. L'adresse ne vit plus qu'ici. Un seul endroit à
 *      changer, au lieu de trois dispersés.
 *
 *   2. Elle se laisse surcharger par une variable
 *      d'environnement, ANIME_SAMA_BASE. Le prochain
 *      déménagement se règle alors dans les réglages Vercel,
 *      en trente secondes, sans toucher au code ni attendre
 *      une recompilation de l'app.
 * =========================================================
 */

export const BASE_URL = (
  process.env.ANIME_SAMA_BASE || 'https://anime-sama.tv'
).replace(/\/+$/, '');
