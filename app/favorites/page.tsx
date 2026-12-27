'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';

import Dropdown, { DropdownDivider, DropdownItem } from '@/components/Dropdown';
import { episodeHref, positionLabel, readStats } from '@/lib/animeResume';

import {
  AniListData,
  TMDBData,
  getAnimeName,
  getCachedAniList,
  getCachedInfo,
  getCachedTMDB,
  loadAniList,
  loadAnimeInfo,
  loadTMDB,
} from '@/lib/animeCache';

import { readMergedProgress } from '@/lib/watchState';

/*
 * watching   → il reste des épisodes disponibles à voir
 * upToDate   → tout ce qui est sorti a été vu, mais rien
 *              ne confirme que la série est terminée
 * done       → TMDB ou AniList confirme la fin, et tu
 *              es à jour
 * todo       → jamais commencé
 */
type Status = 'watching' | 'todo' | 'upToDate' | 'done';

interface HistoryItem {
  slug: string;
  name: string;
  image?: string;
  season: number;
  episode: number;
  lang: 'vostfr' | 'vf';
  updatedAt: number;

  /* Absent des reprises enregistrées avant l'arrivée des
     films : on retombe alors sur une famille générique. */
  partLabel?: string;
}

interface LibraryItem {
  slug: string;
  name: string;
  image?: string;
  status: Status;
  lastActivity: number;
}

function readFavorites() {
  try {
    const raw = localStorage.getItem(
      'anime_favorites'
    );

    if (!raw) return [];

    const parsed = JSON.parse(raw);

    if (!Array.isArray(parsed)) return [];

    return parsed
      .map((item) => {
        if (typeof item === 'string') {
          return {
            slug: item,
            name: getAnimeName(item),
            image: undefined as
              | string
              | undefined,
          };
        }

        if (item && typeof item === 'object') {
          const slug = String(item.slug || '');

          if (!slug) return null;

          return {
            slug,
            name: String(
              item.name || getAnimeName(slug)
            ),
            image: item.image
              ? String(item.image)
              : undefined,
          };
        }

        return null;
      })
      .filter(Boolean) as {
      slug: string;
      name: string;
      image?: string;
    }[];
  } catch {
    return [];
  }
}

function readHistory(): HistoryItem[] {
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
          Number.isInteger(item.season)
      )
      .sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

function formatDate(timestamp: number) {
  const diff = Date.now() - timestamp;

  const minutes = Math.floor(diff / 60000);

  if (minutes < 60) {
    return `Il y a ${Math.max(1, minutes)} min`;
  }

  const hours = Math.floor(minutes / 60);

  if (hours < 24) return `Il y a ${hours} h`;

  const days = Math.floor(hours / 24);

  if (days === 1) return 'Hier';

  if (days < 7) return `Il y a ${days} jours`;

  return new Date(timestamp).toLocaleDateString(
    'fr-FR',
    { day: 'numeric', month: 'short' }
  );
}

const STATUSES: { id: Status; label: string }[] = [
  { id: 'watching', label: 'En cours' },
  { id: 'upToDate', label: 'À jour' },
  { id: 'todo', label: 'À voir' },
  { id: 'done', label: 'Terminé' },
];

/* Statuts décochés dans le menu, gardés en mémoire. */
const HIDDEN_KEY = 'anime_library_hidden';

function readHidden(): Status[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(HIDDEN_KEY) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/*
 * En dessous de ce seuil, la correspondance externe
 * (TMDB ou AniList) est trop incertaine pour qu'on
 * s'y fie.
 */
const CONFIDENCE_MIN = 0.5;

function trustAniList(anilist: AniListData | null) {
  return Boolean(
    anilist?.matched &&
      (anilist.confidence ?? 0) >= CONFIDENCE_MIN
  );
}

function trustTMDB(tmdb: TMDBData | null) {
  return Boolean(
    tmdb?.matched &&
      (tmdb.confidence ?? 0) >= CONFIDENCE_MIN
  );
}

export default function LibraryPage() {
  const [items, setItems] = useState<
    LibraryItem[]
  >([]);

  const [history, setHistory] = useState<
    HistoryItem[]
  >([]);

  const [hidden, setHidden] = useState<Status[]>([]);

  const [stats, setStats] = useState<ReturnType<typeof readStats> | null>(null);

  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;

    setHidden(readHidden());
    setStats(readStats());

    (async () => {
      const favorites = readFavorites();

      const historyItems = readHistory();

      setHistory(historyItems);

      /* Favoris + animes déjà regardés */
      const known = new Map<
        string,
        { name: string; image?: string }
      >();

      for (const item of favorites) {
        known.set(item.slug, {
          name: item.name,
          image: item.image,
        });
      }

      for (const item of historyItems) {
        if (!known.has(item.slug)) {
          known.set(item.slug, {
            name: item.name,
            image: item.image,
          });
        }
      }

      const entries = await Promise.all(
        Array.from(known.entries())
          .slice(0, 40)
          .map(async ([slug, meta]) => {
            let info = getCachedInfo(slug);

            if (!info) {
              try {
                info = await loadAnimeInfo(slug);
              } catch {
                info = null;
              }
            }

            /*
             * TMDB en priorité : donne le statut et
             * le détail par saison. AniList en repli
             * si TMDB ne matche pas. Simple
             * enrichissement, jamais bloquant.
             */
            let tmdb = getCachedTMDB(slug);

            if (!tmdb) {
              try {
                tmdb = await loadTMDB(
                  slug,
                  info?.name || meta.name,
                  info?.altTitles || [],
                  info?.seasons?.length || 0
                );
              } catch {
                tmdb = null;
              }
            }

            let anilist = getCachedAniList(slug);

            if (!anilist) {
              try {
                anilist = await loadAniList(
                  slug,
                  info?.name || meta.name,
                  info?.altTitles || []
                );
              } catch {
                anilist = null;
              }
            }

            const merged =
              readMergedProgress(slug);

            let watched = 0;
            let total = 0;

            /*
             * Une saison compte comme suivie dès
             * qu'elle a un total connu, même
             * partiellement vue.
             */
            merged.forEach((entry) => {
              watched += entry.watched;
              total += entry.total;
            });

            /*
             * A-t-on vu tout ce qui est
             * actuellement disponible ?
             */
            const hasKnownTotal = total > 0;

            const caughtUp =
              hasKnownTotal &&
              watched >= total;

            /*
             * La fin de série est confirmée si TMDB
             * dit "Ended", ou à défaut si AniList dit
             * "FINISHED" — les deux avec une
             * confiance suffisante.
             */
            const isFinished =
              (trustTMDB(tmdb) &&
                tmdb!.status === 'Ended') ||
              (trustAniList(anilist) &&
                anilist!.status === 'FINISHED');

            let status: Status = 'watching';

            if (merged.size === 0) {
              status = 'todo';
            } else if (isFinished && caughtUp) {
              status = 'done';
            } else if (caughtUp) {
              /*
               * Tout vu, mais rien ne confirme
               * une fin : on ne prétend pas savoir.
               */
              status = 'upToDate';
            }

            const lastActivity =
              historyItems.find(
                (entry) => entry.slug === slug
              )?.updatedAt || 0;

            return {
              slug,
              name: info?.name || meta.name,
              image: info?.image || meta.image,
              status,
              lastActivity,
            } as LibraryItem;
          })
      );

      if (!active) return;

      entries.sort(
        (a, b) => b.lastActivity - a.lastActivity
      );

      setItems(entries);
      setLoading(false);
    })();

    return () => {
      active = false;
    };
  }, []);

  const visible = items.filter((item) => !hidden.includes(item.status));
  const shown = STATUSES.filter((status) => !hidden.includes(status.id));
  const showsAll = shown.length === STATUSES.length;

  const title = showsAll
    ? 'Toutes les séries'
    : shown.length === 0
      ? 'Aucune série'
      : shown.map((status) => status.label).join(', ');

  const choose = (next: Status[]) => {
    setHidden(next);
    try {
      localStorage.setItem(HIDDEN_KEY, JSON.stringify(next));
    } catch {
      // Le choix vaudra pour cette visite
    }
  };

  const saveHistory = (next: HistoryItem[]) => {
    if (next.length > 0) {
      localStorage.setItem('anime_history', JSON.stringify(next));
    } else {
      localStorage.removeItem('anime_history');
    }
    setHistory(next);
  };

  return (
    <main className="page anime-list-page">
      <div className="dd-row">
        <Dropdown title={title} label="Séries affichées" isActive={!showsAll} keepOpen>
          <DropdownItem
            checked={showsAll}
            onSelect={() => choose(showsAll ? STATUSES.map((status) => status.id) : [])}
          >
            Toutes les séries
          </DropdownItem>
          <DropdownDivider />
          {STATUSES.map((status) => (
            <DropdownItem
              key={status.id}
              checked={!hidden.includes(status.id)}
              onSelect={() =>
                choose(
                  hidden.includes(status.id)
                    ? hidden.filter((id) => id !== status.id)
                    : [...hidden, status.id]
                )
              }
            >
              {status.label}
              {!loading && ` (${items.filter((item) => item.status === status.id).length})`}
            </DropdownItem>
          ))}
        </Dropdown>
      </div>

      {stats && (stats.seriesTracked > 0 || stats.favoritesCount > 0) && (
        <div className="stat-row">
          <div>
            <strong>{stats.totalWatched}</strong>
            <span>épisodes vus</span>
          </div>
          <div>
            <strong>{stats.seriesTracked}</strong>
            <span>séries suivies</span>
          </div>
          <div>
            <strong>{stats.favoritesCount}</strong>
            <span>favoris</span>
          </div>
        </div>
      )}

      {loading ? (
        <div className="library-grid">
          <div className="skeleton-card" />
          <div className="skeleton-card" />
        </div>
      ) : items.length === 0 ? (
        <div className="ios-empty">
          <strong>Bibliothèque vide</strong>
          <p>Ajoute une série en favori depuis sa fiche.</p>
        </div>
      ) : visible.length === 0 ? (
        <div className="ios-empty">
          <strong>Rien à afficher</strong>
          <p>Aucune série n’a le statut choisi. Coche-en d’autres dans le menu au-dessus.</p>
        </div>
      ) : (
        <div className="library-grid">
          {visible.map((item) => (
            <Link key={item.slug} href={`/anime/${encodeURIComponent(item.slug)}`}>
              <span className="art">
                {item.image && <img src={item.image} alt="" loading="lazy" />}
              </span>
              <strong>{item.name}</strong>
              <small>{STATUSES.find((status) => status.id === item.status)?.label}</small>
            </Link>
          ))}
        </div>
      )}

      {/* HISTORIQUE — retirer une ligne enlève aussi la série
          d'« À suivre ». */}

      {history.length > 0 && (
        <section>
          <div className="ios-section-head">
            <h2 className="ios-section-title">Récemment regardés</h2>
            <button
              type="button"
              className="ios-link"
              onClick={() => {
                if (window.confirm('Effacer tout l’historique ?')) saveHistory([]);
              }}
            >
              Effacer
            </button>
          </div>

          <div className="list-card">
            {history.slice(0, 12).map((item) => (
              <div className="history-row" key={`${item.slug}-${item.season}-${item.lang}`}>
                <Link href={episodeHref(item.slug, item.season, item.episode)} className="anime-row">
                  <span className="art">
                    {item.image && <img src={item.image} alt="" loading="lazy" />}
                  </span>
                  <span className="anime-row-text">
                    <strong>{item.name}</strong>
                    <small>
                      {positionLabel(item.season, item.episode, item.partLabel)} · {formatDate(item.updatedAt)}
                    </small>
                  </span>
                </Link>

                <button
                  type="button"
                  className="row-delete"
                  aria-label={`Retirer ${item.name} de l’historique`}
                  onClick={() => saveHistory(history.filter((entry) => entry !== item))}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
