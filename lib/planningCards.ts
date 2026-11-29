/*
 * =========================================================
 * LES CARTES DU PLANNING, NOUVELLE FORME
 *
 * Anime-Sama a refait ses cartes en novembre 2026. Avant,
 * chacune commençait par son lien :
 *
 *   <div class="planning-card" data-release-ts="…">
 *     <a href="/catalogue/<slug>/saison2/vostfr/">
 *
 * L'ancien analyseur cherchait '<a href="' tout de suite
 * après la carte. Le lien est maintenant précédé d'une
 * classe — <a class="as-carte-lien" href="…"> — et porté en
 * double par l'attribut data-lien de la carte. Le motif ne
 * trouvait donc plus rien, et le planning revenait vide sans
 * la moindre erreur : le pire des échecs, celui qui se tait.
 *
 * On lit maintenant les attributs de la carte, qui portent
 * tout : data-lien, data-release-ts, data-nom, data-img.
 * =========================================================
 */

export interface PlanningCard {
  slug: string;
  season: number;
  lang: 'vostfr' | 'vf';
  title: string;
  image: string;
  releaseTs: number;
}

/* Les entités des attributs HTML : data-nom="L&#039;Attaque" */

function decodeEntities(value: string) {
  return value
    .replace(/&#0?39;|&#x27;/gi, "'")
    .replace(/&quot;|&#34;/gi, '"')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .trim();
}

function titleCase(value: string) {
  return value
    .split(' ')
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

function attribute(attrs: string, name: string) {
  return attrs.match(
    new RegExp(name + '="([^"]*)"', 'i')
  )?.[1];
}

export function parsePlanningCards(html: string): PlanningCard[] {
  const items: PlanningCard[] = [];
  const seen = new Set<string>();

  const cardRegex =
    /<div class="([^"]*planning-card[^"]*)"([^>]*)>/gi;

  for (const match of html.matchAll(cardRegex)) {
    const classes = match[1];
    const attrs = match[2];

    /* Les scans partagent la page et les cartes. Ils n'ont
       ni saison ni lecteur : ils n'ont rien à faire ici. */
    if (/as-carte-scan/i.test(classes)) continue;

    const releaseTs = Number(attribute(attrs, 'data-release-ts') || 0);

    /* Sans horodatage, la carte n'est pas une sortie de la
       semaine mais une vignette de catalogue. */
    if (!releaseTs) continue;

    const start = match.index ?? 0;
    const chunk = html.slice(start, start + 2200);

    const link =
      attribute(attrs, 'data-lien') ||
      chunk.match(/<a[^>]+href="([^"]+)"/i)?.[1] ||
      '';

    const parts = link.match(
      /\/catalogue\/([^/]+)\/saison(\d+)\/(vostfr|vf\d?)/i
    );

    /* Films, hors-séries, versions anglaises : le reste de
       l'application les identifie autrement. */
    if (!parts) continue;

    const slug = parts[1];
    const season = Number(parts[2]);

    /* Une série peut avoir deux doublages ('vf1', 'vf2') ;
       pour nous c'est de la VF. */
    const lang = parts[3].toLowerCase().startsWith('vf') ? 'vf' : 'vostfr';

    const key = slug + '_' + season + '_' + lang + '_' + releaseTs;

    if (seen.has(key)) continue;

    seen.add(key);

    const name = decodeEntities(attribute(attrs, 'data-nom') || '');

    /* La vignette (webp) plutôt que l'affiche pleine taille :
       c'est une liste, pas une fiche. */
    const thumbnail =
      chunk.match(/class="as-carte-image"[\s\S]{0,200}?src="([^"]+)"/i)?.[1] ||
      chunk.match(/src="(https:\/\/cdn[^"]+)"/i)?.[1] ||
      attribute(attrs, 'data-img') ||
      '';

    items.push({
      slug,
      season,
      lang,
      title:
        name ||
        titleCase(decodeEntities(attribute(attrs, 'data-title') || slug)),
      image: thumbnail,
      releaseTs,
    });
  }

  return items.sort((a, b) => a.releaseTs - b.releaseTs);
}
