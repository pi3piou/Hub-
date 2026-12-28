import {
  getCachedInfo,
  loadAnimeInfo,
  loadEpisodes,
  partLabel,
  FILM_ID_BASE,
} from '@/lib/animeCache';

import { PlanningItem } from '@/lib/planning';

import {
  getSeasonProgress,
  isSeasonComplete,
  readMergedProgress,
  readWatched,
  writeSeasonProgress,
} from '@/lib/watchState';

/*
 * =========================================================
 * REPRISE — ce qu'on regarde, et où on en est
 *
 * Partagé par l'accueil, « À suivre », le Planning et la
 * Biblio, pour que ces pages disent toujours la même chose.
 * =========================================================
 */

export interface ContinueItem {
  partLabel?: string;
  slug: string;
  name: string;
  image?: string;
  season: number;
  episode: number;
  lang: 'vostfr' | 'vf';
  updatedAt: number;
}

/* Élément prêt à afficher, avec sa progression */
export interface ResumeItem extends ContinueItem {
  targetSeason: number;
  targetEpisode: number;
  isNextSeason: boolean;
  watchedCount: number;
  totalCount: number;
}

export function readHistory(): ContinueItem[] {
  try {
    const raw = localStorage.getItem(
      'anime_history'
    );

    if (!raw) return [];

    const parsed = JSON.parse(raw);

    if (!Array.isArray(parsed)) return [];

    return parsed
      .filter(
        (item) =>
          item &&
          item.slug &&
          Number.isInteger(item.season) &&
          Number.isInteger(item.episode)
      )
      .sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

/* Séries suivies : favoris et séries déjà ouvertes. */
export function readFavoriteSlugs(): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem('anime_favorites') || '[]');

    if (!Array.isArray(parsed)) return [];

    return parsed
      .map((item) => (typeof item === 'string' ? item : item?.slug))
      .filter(Boolean) as string[];
  } catch {
    return [];
  }
}

export function readFollowedSlugs(): string[] {
  return Array.from(new Set([...readFavoriteSlugs(), ...readHistory().map((item) => item.slug)]));
}

/* Épisodes vus et séries commencées, sans aucune requête. */
export function readStats() {
  let totalWatched = 0;
  let seriesTracked = 0;

  for (const slug of readFollowedSlugs()) {
    const merged = readMergedProgress(slug);

    if (merged.size > 0) seriesTracked++;

    merged.forEach((item) => {
      totalWatched += item.watched;
    });
  }

  return { totalWatched, seriesTracked, favoritesCount: readFavoriteSlugs().length };
}

/* « S1 É5 », ou le nom du site pour un film ou un hors-série. */
export function positionLabel(season: number, episode: number, stored?: string) {
  if (season >= FILM_ID_BASE) return `${partLabel(season, stored)} · É${episode + 1}`;

  return `S${season} É${episode + 1}`;
}

export function episodeHref(slug: string, season: number, episode: number) {
  return `/anime/${encodeURIComponent(slug)}?season=${season}&episode=${episode}`;
}

/*
 * =========================================================
 * DÉCISION D'AFFICHAGE (Continuer la lecture)
 *
 * Un anime quitte la file d'attente quand sa saison
 * est terminée, sauf si une saison suivante existe
 * ou si un nouvel épisode vient de sortir.
 * =========================================================
 */
/*
 * La même règle que l'app (`ResumeResolver.swift`) : un épisode
 * quitté en route se reprend, un épisode vu laisse sa place au
 * suivant de la saison. `null` : la saison est finie.
 */
export function nextInSeason(
  slug: string,
  season: number,
  lang: 'vostfr' | 'vf',
  from: number
): number | null {
  const watched = new Set(readWatched(slug, season, lang));
  if (!watched.has(from)) return from;

  const total = getSeasonProgress(slug, season, lang)?.total ?? 0;
  let next = from + 1;
  while (watched.has(next)) next += 1;
  if (total === 0 || next < total) return next;

  /* La fin est vue : reste-t-il un trou plus tôt ? */
  let gap = 0;
  while (watched.has(gap)) gap += 1;
  return gap < total ? gap : null;
}

export function atNextEpisode(item: ContinueItem): ContinueItem {
  return {
    ...item,
    episode: nextInSeason(item.slug, item.season, item.lang, item.episode) ?? item.episode,
  };
}

export async function resolveResume(
  item: ContinueItem,
  planning: PlanningItem[]
): Promise<ResumeItem | null> {
  const progress = getSeasonProgress(
    item.slug,
    item.season,
    item.lang
  );

  if (!isSeasonComplete(progress)) {
    return {
      ...item,
      targetSeason: item.season,
      targetEpisode: atNextEpisode(item).episode,
      isNextSeason: false,
      watchedCount: progress?.watched ?? 0,
      totalCount: progress?.total ?? 0,
    };
  }

  const release = planning.find(
    (entry) =>
      entry.slug === item.slug &&
      entry.season === item.season &&
      entry.releaseTs * 1000 <= Date.now()
  );

  if (release && progress) {
    try {
      const fresh = await loadEpisodes(
        item.slug,
        item.season,
        item.lang
      );

      const total =
        fresh.players[fresh.defaultPlayerIndex]
          ?.urls.length || fresh.totalEpisodes;

      if (total > progress.total) {
        const watched = readWatched(
          item.slug,
          item.season,
          item.lang
        );

        writeSeasonProgress(
          item.slug,
          item.lang,
          {
            ...progress,
            total,
            updatedAt: Date.now(),
          }
        );

        return {
          ...item,
          targetSeason: item.season,
          targetEpisode: Math.min(
            watched.length,
            total - 1
          ),
          isNextSeason: false,
          watchedCount: watched.length,
          totalCount: total,
        };
      }
    } catch {
      // Comportement par défaut
    }
  }

  let info = getCachedInfo(item.slug);

  if (!info) {
    try {
      info = await loadAnimeInfo(item.slug);
    } catch {
      info = null;
    }
  }

  const nextSeason = info?.seasons
    ?.filter((number) => number > item.season)
    .sort((a, b) => a - b)[0];

  if (nextSeason) {
    const nextProgress = getSeasonProgress(
      item.slug,
      nextSeason,
      item.lang
    );

    if (isSeasonComplete(nextProgress)) {
      return null;
    }

    return {
      ...item,
      targetSeason: nextSeason,
      targetEpisode:
        nextInSeason(item.slug, nextSeason, item.lang, 0) ?? 0,
      isNextSeason: !nextProgress,
      watchedCount: nextProgress?.watched ?? 0,
      totalCount: nextProgress?.total ?? 0,
    };
  }

  return null;
}
