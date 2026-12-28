'use client';

import Link from 'next/link';
import {
  Component,
  ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  AnimeInfoData,
  EpisodesData,
  getAnimeName,
  getCachedAniList,
  getCachedEpisodes,
  getCachedInfo,
  getCachedTMDB,
  loadAniList,
  loadAnimeInfo,
  loadEpisodes,
  loadTMDB,
  prefetchEpisodes,
  SeasonEntry,
} from '@/lib/animeCache';

import Dropdown, { DropdownDivider, DropdownItem } from '@/components/Dropdown';

import { nextInSeason } from '@/lib/animeResume';
import {
  clearSeason,
  getWatchKey,
  markEpisodesUpTo,
  readMergedProgress,
  readWatched,
  writeSeasonProgress,
} from '@/lib/watchState';

interface ContinueItem {
  slug: string;
  name: string;
  image?: string;
  season: number;
  episode: number;
  lang: 'vostfr' | 'vf';
  updatedAt: number;
  partLabel?: string;
}

interface FavoriteItem {
  name: string;
  slug: string;
  image?: string;
}

interface SeasonProgress {
  season: number;
  watched: number;
  total: number;
  lastEpisode: number;
  updatedAt: number;
}

const SYNOPSIS_LIMIT = 140;

/* La même flèche que dans le lecteur d'articles. */
function BackIcon() {
  return (
    <svg viewBox="0 0 24 24" className="is-line" aria-hidden="true">
      <path d="M15 5l-7 7 7 7" />
    </svg>
  );
}
const WATCH_DELAY = 60000;

function readFavorites(): FavoriteItem[] {
  try {
    const raw = localStorage.getItem(
      'anime_favorites'
    );

    if (!raw) return [];

    const parsed = JSON.parse(raw);

    if (!Array.isArray(parsed)) return [];

    return parsed
      .map((item: unknown): FavoriteItem | null => {
        if (typeof item === 'string') {
          return {
            name: getAnimeName(item),
            slug: item,
          };
        }

        if (
          item &&
          typeof item === 'object' &&
          typeof (item as FavoriteItem).slug ===
            'string'
        ) {
          const favorite = item as FavoriteItem;

          return {
            name:
              favorite.name ||
              getAnimeName(favorite.slug),
            slug: favorite.slug,
            image: favorite.image,
          };
        }

        return null;
      })
      .filter(
        (item): item is FavoriteItem =>
          item !== null
      );
  } catch {
    return [];
  }
}

/*
 * =========================================================
 * FILETS DE SÉCURITÉ
 *
 * Deux niveaux : un autour du seul bloc épisodes (n'affecte
 * pas le reste de la fiche si ça casse), et un autour de
 * TOUTE la page (sinon une erreur ailleurs — sélecteur de
 * langue, lecteur, menu de saison — fait planter toute
 * l'appli avec un écran blanc). Les deux affichent un
 * message récupérable au lieu d'un vide silencieux.
 * =========================================================
 */

class EpisodesBoundary extends Component<
  { children: ReactNode },
  { error: string | null }
> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: unknown) {
    return {
      error:
        error instanceof Error
          ? error.message
          : String(error),
    };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="empty-card">
          Erreur d’affichage des épisodes :{' '}
          {this.state.error}
        </div>
      );
    }

    return this.props.children;
  }
}

class PageBoundary extends Component<
  { children: ReactNode },
  { error: string | null }
> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: unknown) {
    return {
      error:
        error instanceof Error
          ? error.message
          : String(error),
    };
  }

  render() {
    if (this.state.error) {
      return (
        <main className="page">
          <div className="error-card">

            <span>⚠️</span>

            <h2>Un problème est survenu</h2>

            <p>{this.state.error}</p>

            <Link
              href="/anime"
              className="primary-button"
            >
              Retour à l&apos;accueil
            </Link>

          </div>
        </main>
      );
    }

    return this.props.children;
  }
}

function AnimeInfoPageContent({
  params,
  searchParams,
}: {
  params: { slug: string };
  searchParams?: { season?: string; episode?: string };
}) {
  const slug = decodeURIComponent(params.slug);

  /*
   * Une carte "Continuer" ou "Prochaines sorties" sur
   * l'accueil peut suggérer une saison précise via
   * ?season=N — utile ici puisqu'on ne navigue plus vers
   * une page dédiée par saison. Le bouton "Reprendre" de
   * l'accueil ajoute aussi ?episode=N : dans ce cas, on
   * ouvre directement le lecteur sur ce numéro d'épisode
   * au lieu de simplement révéler la liste de la saison.
   */
  const requestedSeason = searchParams?.season
    ? Number(searchParams.season)
    : null;

  const requestedEpisode = searchParams?.episode
    ? Number(searchParams.episode)
    : null;

  const [info, setInfo] =
    useState<AnimeInfoData | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const [favorite, setFavorite] = useState(false);

  const [continueItem, setContinueItem] =
    useState<ContinueItem | null>(null);

  const [progress, setProgress] = useState<
    Map<number, SeasonProgress>
  >(new Map());

  const [expanded, setExpanded] = useState(false);
  const [showAlt, setShowAlt] = useState(false);

  /*
   * =======================================================
   * SAISON ACTIVE — une seule à la fois, choisie dans le
   * menu déroulant : la fiche montre toujours exactement une
   * saison, ses épisodes en dessous.
   * =======================================================
   */

  const [activeSeason, setActiveSeason] =
    useState<number | null>(null);

  const [lang, setLang] =
    useState<'vostfr' | 'vf'>('vostfr');

  const [data, setData] =
    useState<EpisodesData | null>(null);

  const [episodesLoading, setEpisodesLoading] =
    useState(false);

  const [episodesError, setEpisodesError] =
    useState(false);

  const [watched, setWatched] =
    useState<number[]>([]);

  /* Épisodes déjà vus du début : repliés en une ligne. */
  const [showsWatched, setShowsWatched] = useState(false);

  /* Épisode qu'on vient de cocher en laissant des trous avant
     lui : on propose de cocher aussi les précédents. */
  const [gapBefore, setGapBefore] =
    useState<number | null>(null);

  /*
   * =======================================================
   * LECTEUR — reste sur la même page, jamais de
   * navigation vers une autre route pour lire un épisode
   * =======================================================
   */

  const [selectedEpisode, setSelectedEpisode] =
    useState<number | null>(null);

  const [playerIndex, setPlayerIndex] = useState(0);

  const episodesRef = useRef<HTMLElement | null>(null);

  const playerSectionRef =
    useRef<HTMLDivElement | null>(null);

  /*
   * =======================================================
   * AFFICHE PLEIN ÉCRAN — léger effet de parallaxe (l'image
   * défile un peu plus lentement que la page) et titre qui
   * glisse dans une barre compacte une fois l'affiche
   * quittée. Pas d'étirement élastique : sur une image de
   * définition modeste, ça l'agrandissait encore plus et
   * ça accrochait au lieu de glisser.
   * =======================================================
   */

  const heroFrameRef = useRef<HTMLDivElement | null>(
    null
  );

  const heroTitleRef =
    useRef<HTMLHeadingElement | null>(null);

  const [isCompact, setIsCompact] = useState(false);

  useEffect(() => {
    let ticking = false;

    const update = () => {
      ticking = false;

      const y = Math.max(window.scrollY, 0);
      const frame = heroFrameRef.current;

      if (frame) {
        const shift = Math.min(y * 0.18, 60);

        frame.style.transform = `translateY(${-shift}px)`;
      }

      /* Le titre compact prend le relais quand le grand est
         sorti de l'écran, jamais les deux à la fois. L'écart
         évite un clignotement quand on s'arrête pile dessus. */
      const bottom =
        heroTitleRef.current?.getBoundingClientRect()
          .bottom ?? 0;

      setIsCompact((prev) =>
        heroTitleRef.current
          ? bottom < (prev ? 30 : 10)
          : false
      );
    };

    const handleScroll = () => {
      if (!ticking) {
        ticking = true;
        window.requestAnimationFrame(update);
      }
    };

    window.addEventListener('scroll', handleScroll, {
      passive: true,
    });

    update();

    return () => {
      window.removeEventListener(
        'scroll',
        handleScroll
      );
    };
  }, []);

  /*
   * =======================================================
   * FICHE
   * =======================================================
   */

  useEffect(() => {
    let active = true;

    const cached = getCachedInfo(slug);

    if (cached) {
      setInfo(cached);
      setLoading(false);
    }

    loadAnimeInfo(slug)
      .then((data) => {
        if (!active) return;

        setInfo(data);
        setError(false);
      })
      .catch(() => {
        if (!active) return;

        if (!cached) setError(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [slug]);

  /*
   * =======================================================
   * DONNÉES LOCALES
   * =======================================================
   */

  useEffect(() => {
    const favorites = readFavorites();

    setFavorite(
      favorites.some((item) => item.slug === slug)
    );

    setProgress(readMergedProgress(slug));

    try {
      const raw = localStorage.getItem(
        `anime_continue_${slug}`
      );

      setContinueItem(
        raw ? JSON.parse(raw) : null
      );
    } catch {
      setContinueItem(null);
    }
  }, [slug]);

  /*
   * =======================================================
   * PRÉCHARGEMENT
   * =======================================================
   */

  useEffect(() => {
    if (!info) return;

    const target =
      continueItem?.season ||
      info.seasons?.[0] ||
      1;

    prefetchEpisodes(
      slug,
      target,
      continueItem?.lang || 'vostfr'
    );

    /*
     * TMDB en priorité (statut + détail par saison),
     * AniList en repli si TMDB ne matche pas.
     */
    if (!getCachedTMDB(slug)) {
      loadTMDB(
        slug,
        info.name,
        info.altTitles || [],
        info.seasons?.length || 0
      ).catch(() => {
        // Simple enrichissement, pas bloquant
      });
    }

    if (!getCachedAniList(slug)) {
      loadAniList(
        slug,
        info.name,
        info.altTitles || []
      ).catch(() => {
        // Simple enrichissement, pas bloquant
      });
    }
  }, [info, continueItem, slug]);

  /*
   * =======================================================
   * TOTAUX CONNUS
   * =======================================================
   */

  const totals = useMemo(() => {
    let watched = 0;
    let episodes = 0;

    progress.forEach((item) => {
      watched += item.watched;
      episodes += item.total;
    });

    return { watched, episodes };
  }, [progress]);

  const seasonEntries = useMemo(() => {
    return info?.seasonEntries?.length
      ? info.seasonEntries
      : (info?.seasons || []).map((number) => ({
          number,
          label: `Saison ${number}`,
          langs: [] as string[],
          path: `saison${number}`,
          kind: 'season' as const,
        }));
  }, [info]);

  /*
   * =======================================================
   * TROIS FAMILLES DE PARTIES
   *
   * Anime-Sama range dans la même liste les saisons, les
   * films et les hors-séries. Les afficher à plat mettrait
   * « Film 2 » juste après « Saison 3 » sans rien dire de
   * leur nature — or c'est exactement la distinction qu'on
   * vient chercher dans ce menu. Une famille vide disparaît
   * plutôt que d'afficher un titre sans rien dessous.
   *
   * Les fiches mises en cache par la version précédente
   * n'ont pas de `kind` : on les traite comme des saisons,
   * ce qu'elles étaient forcément à l'époque.
   * =======================================================
   */

  const seasonGroups = useMemo(() => {
    const kindOf = (entry: SeasonEntry) =>
      entry.kind || 'season';

    const groups = [
      {
        key: 'season',
        title: 'Saisons',
        items: seasonEntries.filter(
          (entry) => kindOf(entry) === 'season'
        ),
      },
      {
        key: 'film',
        title: 'Films',
        items: seasonEntries.filter(
          (entry) => kindOf(entry) === 'film'
        ),
      },
      {
        key: 'special',
        title: 'Épisodes spéciaux',
        items: seasonEntries.filter(
          (entry) => kindOf(entry) === 'special'
        ),
      },
    ];

    return groups.filter(
      (group) => group.items.length > 0
    );
  }, [seasonEntries]);

  const countOf = (key: string) =>
    seasonGroups.find((group) => group.key === key)
      ?.items.length || 0;

  const seasonCount = countOf('season');
  const filmCount = countOf('film');
  const specialCount = countOf('special');

  const firstSeason =
    seasonEntries[0]?.number || 1;

  const activeEntry = useMemo(() => {
    return seasonEntries.find(
      (entry) => entry.number === activeSeason
    );
  }, [seasonEntries, activeSeason]);

  /*
   * =======================================================
   * SAISON ACTIVE PAR DÉFAUT
   *
   * Priorité : la saison demandée par l'URL (?season=,
   * utilisée par les cartes de l'accueil), sinon la saison
   * de "Continuer la lecture" si elle existe encore parmi
   * les saisons connues, sinon la première saison — la
   * fiche montre toujours une saison, jamais un choix vide.
   * =======================================================
   */

  const didAutoOpen = useRef(false);

  useEffect(() => {
    if (!info) return;
    if (didAutoOpen.current) return;
    if (seasonEntries.length === 0) return;

    didAutoOpen.current = true;

    const hasRequestedSeason =
      requestedSeason !== null &&
      seasonEntries.some(
        (entry) => entry.number === requestedSeason
      );

    if (hasRequestedSeason && requestedSeason !== null) {
      setLang(
        continueItem?.season === requestedSeason
          ? continueItem.lang || 'vostfr'
          : 'vostfr'
      );
      setActiveSeason(requestedSeason);

      /*
       * "Reprendre" depuis l'accueil ajoute ?episode=N :
       * on ouvre directement le lecteur sur cet épisode
       * au lieu de simplement montrer le rail.
       */
      if (
        requestedEpisode !== null &&
        requestedEpisode >= 0
      ) {
        setSelectedEpisode(requestedEpisode);
        saveContinue(
          requestedEpisode,
          requestedSeason,
          continueItem?.season === requestedSeason
            ? continueItem.lang || 'vostfr'
            : 'vostfr'
        );
      }

      return;
    }

    const hasContinueSeason =
      continueItem &&
      seasonEntries.some(
        (entry) => entry.number === continueItem.season
      );

    if (hasContinueSeason && continueItem) {
      setLang(continueItem.lang || 'vostfr');
      setActiveSeason(continueItem.season);
      return;
    }

    setLang('vostfr');
    setActiveSeason(firstSeason);
  }, [
    info,
    continueItem,
    seasonEntries,
    requestedSeason,
    requestedEpisode,
    firstSeason,
  ]);

  const selectSeason = (seasonNumber: number) => {
    if (activeSeason === seasonNumber) return;

    const initialLang =
      continueItem?.season === seasonNumber
        ? continueItem.lang || 'vostfr'
        : 'vostfr';

    setLang(initialLang);
    setActiveSeason(seasonNumber);

    /* Nouvelle saison : le lecteur en cours se referme,
       il faut choisir un épisode de cette saison-ci. */
    setSelectedEpisode(null);

    /* La liste monte en haut de l'écran : on VOIT la saison
       changer. La hauteur minimale évite que la page
       redescende quand la saison n'a que quelques épisodes. */
    const section = episodesRef.current;
    if (section) {
      section.style.minHeight = 'calc(100svh - 72px)';
      window.requestAnimationFrame(() =>
        section.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
        })
      );
    }
  };

  /*
   * =======================================================
   * CHARGEMENT DES ÉPISODES DE LA SAISON ACTIVE
   *
   * Tout est protégé par try/catch : basculer sur une
   * langue qui n'existe pas vraiment pour cette saison ne
   * doit jamais planter la page.
   * =======================================================
   */

  useEffect(() => {
    if (activeSeason === null) return;

    let active = true;

    let cached: EpisodesData | null = null;

    try {
      cached = getCachedEpisodes(
        slug,
        activeSeason,
        lang
      );
    } catch {
      cached = null;
    }

    if (cached) {
      setData(cached);
      setEpisodesLoading(false);
      setEpisodesError(false);
    } else {
      setData(null);
      setEpisodesLoading(true);
      setEpisodesError(false);
    }

    Promise.resolve()
      .then(() =>
        loadEpisodes(slug, activeSeason, lang)
      )
      .then((result) => {
        if (!active) return;

        setData(result);
        setEpisodesError(false);
      })
      .catch(() => {
        if (!active) return;

        if (!cached) {
          setEpisodesError(true);
          setData(null);
        }
      })
      .finally(() => {
        if (active) setEpisodesLoading(false);
      });

    return () => {
      active = false;
    };
  }, [slug, activeSeason, lang]);

  /* Épisodes déjà vus, pour la saison/langue active */
  useEffect(() => {
    setShowsWatched(false);
    setGapBefore(null);

    if (activeSeason === null) {
      setWatched([]);
      return;
    }

    setWatched(readWatched(slug, activeSeason, lang));
  }, [slug, activeSeason, lang]);

  /* Lecteur (mirroir) par défaut à chaque nouveau chargement */
  useEffect(() => {
    setPlayerIndex(data?.defaultPlayerIndex || 0);
  }, [data]);

  const episodeCount = useMemo(() => {
    if (!data) return 0;

    const list =
      data.players?.[data.defaultPlayerIndex || 0]
        ?.urls;

    return list?.length || data.totalEpisodes || 0;
  }, [data]);

  /*
   * =======================================================
   * NOM D'UNE ENTRÉE
   *
   * Un film s'appelle « Stampede », pas « Épisode 15 ». Les
   * saisons n'ont pas de noms et retombent donc sur la
   * numérotation, qui est la bonne réponse pour elles.
   * =======================================================
   */

  const episodeLabel = (index: number) => {
    const name = data?.episodeNames?.[index];

    return name && name.trim()
      ? name
      : `Épisode ${index + 1}`;
  };

  /* Le premier épisode pas encore vu : tout ce qui précède
     se replie, sauf si on en regarde un. */
  let nextEpisode = 0;

  while (
    nextEpisode < episodeCount &&
    watched.includes(nextEpisode)
  ) {
    nextEpisode += 1;
  }

  const isUnfolded =
    showsWatched ||
    (selectedEpisode !== null &&
      selectedEpisode < nextEpisode);

  const currentEpisodes = useMemo(() => {
    if (!data?.players?.[playerIndex]) return [];

    return data.players[playerIndex].urls || [];
  }, [data, playerIndex]);

  const videoUrl =
    selectedEpisode !== null
      ? currentEpisodes[selectedEpisode] || ''
      : '';

  /*
   * =======================================================
   * CONTINUER LA LECTURE
   * =======================================================
   */

  const saveContinue = (
    episodeIndex: number,
    season = activeSeason,
    inLang = lang
  ) => {
    if (season === null) return;

    try {
      const item: ContinueItem = {
        slug,
        name: info?.name || getAnimeName(slug),
        image: info?.image,
        season,
        episode: episodeIndex,
        lang: inLang,
        updatedAt: Date.now(),

        /*
         * Le libellé du site voyage avec la reprise. Sans lui,
         * l'accueil n'aurait que le numéro — et pour un film,
         * ce numéro est fabriqué : il afficherait « Saison
         * 900 ». Le stocker ici évite d'avoir à recharger la
         * fiche entière juste pour nommer une ligne.
         */
        partLabel: seasonEntries.find(
          (entry) => entry.number === season
        )?.label,
      };

      localStorage.setItem(
        `anime_continue_${slug}`,
        JSON.stringify(item)
      );

      setContinueItem(item);

      const historyRaw = localStorage.getItem(
        'anime_history'
      );

      let history: ContinueItem[] = historyRaw
        ? JSON.parse(historyRaw)
        : [];

      if (!Array.isArray(history)) {
        history = [];
      }

      history = history.filter(
        (entry) => entry.slug !== slug
      );

      history.unshift(item);

      localStorage.setItem(
        'anime_history',
        JSON.stringify(history.slice(0, 20))
      );
    } catch {
      // localStorage indisponible
    }
  };

  /*
   * =======================================================
   * APPUI SUR UN ÉPISODE → LE LECTEUR S'OUVRE ICI
   * =======================================================
   */

  const openEpisode = (episodeIndex: number) => {
    if (activeSeason === null) return;
    if (episodeIndex < 0 || episodeIndex >= episodeCount) {
      return;
    }

    setSelectedEpisode(episodeIndex);
    saveContinue(episodeIndex);

    window.requestAnimationFrame(() => {
      playerSectionRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
    });
  };

  const jumpToContinue = () => {
    setLang(startAt.lang);
    setActiveSeason(startAt.season);
    setSelectedEpisode(startAt.episode);

    /* Sans ça, une série lancée par « Commencer » n'arrivait
       jamais dans « À suivre ». */
    saveContinue(startAt.episode, startAt.season, startAt.lang);

    window.requestAnimationFrame(() => {
      playerSectionRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
    });
  };

  /*
   * =======================================================
   * MARQUAGE AUTOMATIQUE APRÈS 60 SECONDES DE LECTURE
   * =======================================================
   */

  const markEpisodeWatched = (
    episodeIndex: number
  ) => {
    if (activeSeason === null) return;

    if (watched.includes(episodeIndex)) return;

    const next = [...watched, episodeIndex].sort(
      (a, b) => a - b
    );

    setWatched(next);

    try {
      localStorage.setItem(
        getWatchKey(slug, activeSeason, lang),
        JSON.stringify(next)
      );
    } catch {
      // localStorage indisponible
    }

    writeSeasonProgress(slug, lang, {
      season: activeSeason,
      watched: next.length,
      total: episodeCount,
      lastEpisode: episodeIndex,
      updatedAt: Date.now(),
    });

    setProgress(readMergedProgress(slug));
  };

  const markRef = useRef(markEpisodeWatched);

  useEffect(() => {
    markRef.current = markEpisodeWatched;
  });

  useEffect(() => {
    if (!videoUrl || selectedEpisode === null) {
      return;
    }

    const timer = setTimeout(() => {
      markRef.current(selectedEpisode);
    }, WATCH_DELAY);

    return () => clearTimeout(timer);
  }, [videoUrl, selectedEpisode]);

  /*
   * =======================================================
   * COCHER / DÉCOCHER À LA MAIN
   * =======================================================
   */

  /*
   * Des épisodes cochés à la main au-delà de la reprise : elle
   * avance avec eux. Sinon le bouton proposerait l'épisode 5
   * alors que neuf sont vus.
   */

  const moveResume = (seen: number[]) => {
    if (
      !continueItem ||
      continueItem.season !== activeSeason ||
      continueItem.lang !== lang ||
      !seen.includes(continueItem.episode)
    ) {
      return;
    }

    let last = continueItem.episode;

    while (seen.includes(last + 1)) last += 1;

    if (last !== continueItem.episode) saveContinue(last);
  };

  const applyWatched = (next: number[]) => {
    setWatched(next);
    setProgress(readMergedProgress(slug));
    moveResume(next);
  };

  const toggleEpisode = (episodeIndex: number) => {
    if (activeSeason === null || episodeCount === 0) {
      return;
    }

    const isWatched = watched.includes(episodeIndex);

    const next = isWatched
      ? watched.filter((index) => index !== episodeIndex)
      : [...watched, episodeIndex].sort((a, b) => a - b);

    if (next.length === 0) {
      clearSeason(slug, activeSeason, lang);
    } else {
      try {
        localStorage.setItem(
          getWatchKey(slug, activeSeason, lang),
          JSON.stringify(next)
        );
      } catch {
        // localStorage indisponible
      }

      writeSeasonProgress(slug, lang, {
        season: activeSeason,
        watched: next.length,
        total: episodeCount,
        lastEpisode: isWatched
          ? next[next.length - 1]
          : episodeIndex,
        updatedAt: Date.now(),
      });
    }

    const hasGap =
      !isWatched &&
      next.indexOf(episodeIndex) < episodeIndex;

    setGapBefore(hasGap ? episodeIndex : null);
    applyWatched(next);
  };

  const markUpTo = (episodeIndex: number) => {
    if (activeSeason === null || episodeCount === 0) {
      return;
    }

    setGapBefore(null);
    applyWatched(
      markEpisodesUpTo(
        slug,
        activeSeason,
        lang,
        episodeIndex,
        episodeCount
      )
    );
  };

  const toggleWholeActiveSeason = () => {
    if (activeSeason === null || episodeCount === 0) {
      return;
    }

    setGapBefore(null);

    const isComplete =
      watched.length >= episodeCount;

    if (isComplete) {
      if (
        !window.confirm(
          'Retirer la progression de cette saison ?'
        )
      ) {
        return;
      }

      clearSeason(slug, activeSeason, lang);

      setWatched([]);
      setProgress(readMergedProgress(slug));

      return;
    }

    if (
      !window.confirm(
        `Marquer les ${episodeCount} épisodes comme vus ?`
      )
    ) {
      return;
    }

    const next = markEpisodesUpTo(
      slug,
      activeSeason,
      lang,
      episodeCount - 1,
      episodeCount
    );

    applyWatched(next);
  };

  /*
   * =======================================================
   * FAVORI
   * =======================================================
   */

  const toggleFavorite = () => {
    try {
      const favorites = readFavorites();

      const next = favorite
        ? favorites.filter(
            (item) => item.slug !== slug
          )
        : [
            ...favorites,
            {
              name:
                info?.name || getAnimeName(slug),
              slug,
              image: info?.image,
            },
          ];

      localStorage.setItem(
        'anime_favorites',
        JSON.stringify(next)
      );

      setFavorite(!favorite);
    } catch (err) {
      console.error(err);
    }
  };

  const title = info?.name || getAnimeName(slug);

  /*
   * « S900 É1 » ne veut rien dire pour personne : 900 est un
   * numéro fabriqué pour les films. Quand la reprise pointe
   * sur autre chose qu'une saison, on affiche le libellé du
   * site plutôt que ce numéro interne.
   */

  /* Ce que lance le gros bouton : l'épisode quitté en route,
     sinon le suivant, sinon la saison d'après. */
  const startAt = useMemo((): {
    season: number;
    episode: number;
    lang: 'vostfr' | 'vf';
  } => {
    if (!continueItem) {
      return { season: firstSeason, episode: 0, lang: 'vostfr' };
    }
    const { season, episode } = continueItem;
    const inLang = continueItem.lang || 'vostfr';
    const here = nextInSeason(slug, season, inLang, episode);
    if (here !== null) {
      return { season, episode: here, lang: inLang };
    }
    const following = (info?.seasons || [])
      .filter((number) => number > season)
      .sort((a, b) => a - b)[0];
    const there = following
      ? nextInSeason(slug, following, inLang, 0)
      : null;
    return there !== null
      ? { season: following, episode: there, lang: inLang }
      : { season, episode, lang: inLang };
    /* `progress` : relu à chaque épisode coché. */
  }, [continueItem, firstSeason, info, progress, slug]);

  const continueLabel = useMemo(() => {
    const entry = seasonEntries.find(
      (item) => item.number === startAt.season
    );
    const episode = `É${startAt.episode + 1}`;

    if (entry?.kind && entry.kind !== 'season') {
      return `${entry.label} · ${episode}`;
    }

    return `S${startAt.season} ${episode}`;
  }, [startAt, seasonEntries]);

  const synopsis = info?.synopsis || '';

  const isLongSynopsis =
    synopsis.length > SYNOPSIS_LIMIT;

  /*
   * =======================================================
   * SQUELETTE
   * =======================================================
   */

  if (loading && !info) {
    return (
      <main className="page anime-page">

        <div className="rd-bar">

          <Link
            href="/anime"
            className="rd-button"
            aria-label="Retour"
          >
            <BackIcon />
          </Link>

        </div>

        <div className="skeleton skeleton-hero" />

        <div className="skeleton skeleton-line" />
        <div className="skeleton skeleton-line short" />

        <div className="skeleton skeleton-block" />

      </main>
    );
  }

  /*
   * =======================================================
   * ERREUR
   * =======================================================
   */

  if (error || !info) {
    return (
      <main className="page">
        <div className="error-card">

          <span>⚠️</span>

          <h2>
            Impossible de charger cet anime
          </h2>

          <p>
            La source n&apos;a pas répondu
            correctement.
          </p>

          <Link
            href="/anime"
            className="primary-button"
          >
            Retour à l&apos;accueil
          </Link>

        </div>
      </main>
    );
  }

  /*
   * =======================================================
   * PAGE
   * =======================================================
   */

  /* Une ligne de texte, comme dans l'app. */
  const facts = [
    info.type,
    info.year,
    info.status,
    seasonCount > 0 &&
      `${seasonCount} saison${seasonCount > 1 ? 's' : ''}`,
    filmCount > 0 &&
      `${filmCount} film${filmCount > 1 ? 's' : ''}`,
    totals.episodes > 0 && `${totals.episodes} épisodes`,
  ].filter(Boolean);

  return (
    <main className="page anime-page">

      {/* ===================================================
          BOUTONS FLOTTANTS — restent fixes à l'écran quel
          que soit le défilement, comme sur Apple TV+
          =================================================== */}

      <div className="rd-bar">

        <Link
          href="/anime"
          className="rd-button"
          aria-label="Retour"
        >
          <BackIcon />
        </Link>

        <button
          type="button"
          className={`rd-button ${
            favorite ? 'is-favorite' : ''
          }`}
          onClick={toggleFavorite}
          aria-label="Favori"
          aria-pressed={favorite}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="m12 3.2 2.7 5.5 6.1.9-4.4 4.3 1 6-5.4-2.8-5.4 2.8 1-6-4.4-4.3 6.1-.9z" />
          </svg>
        </button>

      </div>

      <div
        className={`hero-compact-title ${
          isCompact ? 'is-visible' : ''
        }`}
      >
        {title}
      </div>

      {/* ===================================================
          AFFICHE PLEIN ÉCRAN — titre et informations écrits
          par-dessus l'image, comme une fiche Apple TV+
          =================================================== */}

      <section className="hero-banner">

        <div
          className="hero-banner-frame"
          ref={heroFrameRef}
        >

          {info.image ? (
            <img
              src={info.image}
              alt={title}
              className="hero-banner-img"
            />
          ) : (
            <div className="hero-banner-img hero-banner-img-empty" />
          )}

        </div>

        <div className="hero-banner-scrim" />

        <div className="hero-banner-content">

          <h1 ref={heroTitleRef}>{title}</h1>

          {info.altTitles?.length > 0 && (
            <div className="alt-titles">

              <p
                className={
                  showAlt ? 'is-open' : ''
                }
              >
                {info.altTitles.join(' · ')}
              </p>

              {info.altTitles.length > 2 && (
                <button
                  className="text-button"
                  onClick={() =>
                    setShowAlt(!showAlt)
                  }
                >
                  {showAlt
                    ? 'Réduire'
                    : 'Voir tous les titres'}
                </button>
              )}

            </div>
          )}

          {facts.length > 0 && (
            <p className="anime-facts">{facts.join(' · ')}</p>
          )}

          {info.genres?.length > 0 && (
            <p className="anime-facts">
              {info.genres.slice(0, 4).join(', ')}
            </p>
          )}

        </div>

      </section>

      {/* ===================================================
          BOUTON PRINCIPAL — reste sur la page, ouvre le
          lecteur ici et y défile au lieu de naviguer
          =================================================== */}

      <button
        type="button"
        className="primary-button hero-action"
        onClick={jumpToContinue}
        onMouseEnter={() =>
          prefetchEpisodes(
            slug,
            startAt.season,
            startAt.lang
          )
        }
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M7 4.6v14.8c0 .8.9 1.3 1.6.8l11-7.4a1 1 0 0 0 0-1.6l-11-7.4c-.7-.5-1.6 0-1.6.8Z" />
        </svg>
        {continueItem
          ? `Continuer · ${continueLabel}`
          : 'Commencer'}
      </button>

      {/* ===================================================
          SYNOPSIS
          =================================================== */}

      {synopsis && (
        <section className="anime-synopsis">

          <p
            className={
              !expanded && isLongSynopsis
                ? 'is-clamped'
                : ''
            }
          >
            {synopsis}
          </p>

          {isLongSynopsis && (
            <button
              className="text-button"
              onClick={() =>
                setExpanded(!expanded)
              }
            >
              {expanded
                ? 'Réduire'
                : 'Voir plus'}
            </button>
          )}

        </section>
      )}

      {/* ===================================================
          ÉPISODES — un titre, des menus déroulants pour la
          saison et la langue, le lecteur, puis UNE carte avec
          une ligne par épisode, comme dans l'app iOS.
          =================================================== */}

      <section className="episodes" ref={episodesRef}>

        <div className="ios-section-head">
          <h2 className="ios-section-title">Épisodes</h2>
          {episodeCount > 0 && (
            <span>
              {watched.length} sur {episodeCount} vus
            </span>
          )}
        </div>

        <div className="dd-row">

          <Dropdown
            title={
              activeEntry?.label ||
              (activeSeason
                ? `Saison ${activeSeason}`
                : 'Saisons')
            }
            label="Saison"
          >
            {seasonGroups.map((group) => (
              <div key={group.key}>

                {/* Le nom de la famille n'apparaît que s'il y
                    en a plusieurs. */}

                {seasonGroups.length > 1 && (
                  <DropdownDivider title={group.title} />
                )}

                {group.items.map((entry) => {
                  const item = progress.get(entry.number);

                  return (
                    <DropdownItem
                      key={entry.number}
                      checked={activeSeason === entry.number}
                      onSelect={() =>
                        selectSeason(entry.number)
                      }
                    >
                      {entry.label}
                      {item && item.total > 0
                        ? ` (${item.watched}/${item.total})`
                        : ''}
                    </DropdownItem>
                  );
                })}

              </div>
            ))}

            <DropdownDivider />

            <DropdownItem
              disabled={episodeCount === 0}
              onSelect={toggleWholeActiveSeason}
            >
              {episodeCount > 0 &&
              watched.length >= episodeCount
                ? 'Tout décocher…'
                : 'Tout marquer comme vu…'}
            </DropdownItem>
          </Dropdown>

          {data?.hasVF && data.hasVOSTFR !== false && (
            <Dropdown
              title={lang === 'vf' ? 'VF' : 'VOSTFR'}
              label="Langue"
            >
              <DropdownItem
                checked={lang === 'vostfr'}
                onSelect={() => setLang('vostfr')}
              >
                VOSTFR
              </DropdownItem>
              <DropdownItem
                checked={lang === 'vf'}
                onSelect={() => setLang('vf')}
              >
                VF
              </DropdownItem>
            </Dropdown>
          )}

        </div>

        {data?.fallback &&
          data.requestedLang !== data.lang && (
            <p className="episode-hint">
              Pas de{' '}
              {data.requestedLang === 'vf'
                ? 'VF'
                : 'VOSTFR'}{' '}
              disponible pour cette saison — lecture
              en{' '}
              {data.lang === 'vf' ? 'VF' : 'VOSTFR'}
              .
            </p>
          )}

        <EpisodesBoundary>

          {/* LECTEUR — apparaît ici dès qu'un
              épisode est choisi, jamais de
              changement de page. */}

          {selectedEpisode !== null && (
            <div
              ref={playerSectionRef}
              className="season-player"
            >

              <div className="season-player-head">

                <span className="section-eyebrow">
                  {data?.episodeNames?.[selectedEpisode]
                    ? episodeLabel(selectedEpisode)
                    : `ÉPISODE ${selectedEpisode + 1}`}
                </span>

                <button
                  className="text-button"
                  onClick={() =>
                    setSelectedEpisode(null)
                  }
                >
                  Réduire
                </button>

              </div>

              <section className="player-container">

                {videoUrl ? (
                  <iframe
                    key={videoUrl}
                    src={videoUrl}
                    title={`${title} — ${episodeLabel(
                      selectedEpisode
                    )}`}
                    allowFullScreen
                    className="video-frame"
                  />
                ) : (
                  <div className="player-empty">

                    {episodesLoading ? (
                      <>
                        <span className="loader large" />
                        <p>Chargement…</p>
                      </>
                    ) : (
                      <>
                        <span>▶</span>
                        <p>
                          Lecteur indisponible
                        </p>
                      </>
                    )}

                  </div>
                )}

              </section>

              {(data?.players?.length || 0) > 1 && (
                <div className="players">

                  <span>Lecteur</span>

                  <div className="player-list">

                    {data?.players.map(
                      (item, index) => (
                        <button
                          key={`${item.name}-${index}`}
                          className={
                            playerIndex === index
                              ? 'player-selected'
                              : ''
                          }
                          onClick={() =>
                            setPlayerIndex(index)
                          }
                        >
                          {item.name}
                        </button>
                      )
                    )}

                  </div>

                </div>
              )}

              {/* PRÉCÉDENT / SUIVANT — change l'épisode
                  affiché directement, sans repasser par
                  le rail en dessous. */}

              <div className="player-episode-nav">

                <button
                  type="button"
                  className="player-episode-nav-button"
                  onClick={() =>
                    openEpisode(selectedEpisode - 1)
                  }
                  disabled={selectedEpisode <= 0}
                >
                  ‹ Précédent
                </button>

                <button
                  type="button"
                  className="player-episode-nav-button"
                  onClick={() =>
                    openEpisode(selectedEpisode + 1)
                  }
                  disabled={
                    selectedEpisode >=
                    episodeCount - 1
                  }
                >
                  Suivant ›
                </button>

              </div>

            </div>
          )}

          {episodesLoading && episodeCount === 0 ? (
            /* Haut : la page ne remonte pas pendant qu'on
               change de saison. */
            <div className="episodes-loading">
              <span className="loader" />
            </div>
          ) : episodeCount > 0 ? (
            <div className="list-card">

              {nextEpisode > 0 && (
                <button
                  type="button"
                  className={`fold-row ${
                    isUnfolded ? 'is-open' : ''
                  }`}
                  aria-expanded={isUnfolded}
                  onClick={() =>
                    setShowsWatched(!isUnfolded)
                  }
                >
                  <span>
                    {nextEpisode === 1
                      ? '1 épisode vu'
                      : `${nextEpisode} épisodes vus`}
                  </span>
                  <svg viewBox="0 0 12 8" aria-hidden="true">
                    <path d="M1.5 1.5 6 6l4.5-4.5" />
                  </svg>
                </button>
              )}

              {Array.from({ length: episodeCount }).map(
                (_, index) => {
                  if (!isUnfolded && index < nextEpisode) {
                    return null;
                  }

                  const isWatched =
                    watched.includes(index);

                  const isPlaying =
                    selectedEpisode === index;

                  /* Sur une série jamais commencée, « À
                     suivre » n'apprendrait rien. */
                  const isNext =
                    index === nextEpisode &&
                    watched.length > 0;

                  return (
                    <div key={index}>

                      <div
                        className={`episode-row ${
                          isWatched ? 'is-watched' : ''
                        } ${isPlaying ? 'is-playing' : ''} ${
                          isNext ? 'is-next' : ''
                        }`}
                      >

                        <button
                          type="button"
                          className="episode-open"
                          onClick={() => openEpisode(index)}
                        >
                          <span>{episodeLabel(index)}</span>
                          {(isPlaying || isNext) && (
                            <small>
                              {isPlaying
                                ? 'En lecture'
                                : 'À suivre'}
                            </small>
                          )}
                        </button>

                        <button
                          type="button"
                          className="episode-check"
                          role="checkbox"
                          aria-checked={isWatched}
                          aria-label={`${episodeLabel(
                            index
                          )} vu`}
                          onClick={() =>
                            toggleEpisode(index)
                          }
                        >
                          <span aria-hidden="true">
                            {isWatched ? '✓' : ''}
                          </span>
                        </button>

                      </div>

                      {gapBefore === index && (
                        <button
                          type="button"
                          className="episode-gap"
                          onClick={() => markUpTo(index)}
                        >
                          Cocher aussi les épisodes d’avant
                        </button>
                      )}

                    </div>
                  );
                }
              )}

            </div>
          ) : (
            !episodesLoading && (
              <div className="empty-card">
                {episodesError
                  ? 'Impossible de charger les épisodes.'
                  : 'Aucun épisode disponible pour cette sélection.'}
              </div>
            )
          )}

        </EpisodesBoundary>

      </section>

    </main>
  );
}

export default function AnimeInfoPage({
  params,
  searchParams,
}: {
  params: { slug: string };
  searchParams?: { season?: string; episode?: string };
}) {
  return (
    <PageBoundary>
      <AnimeInfoPageContent
        params={params}
        searchParams={searchParams}
      />
    </PageBoundary>
  );
}
