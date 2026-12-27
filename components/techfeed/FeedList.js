'use client';

import { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import Drawer from './Drawer';
import { ArticleCard } from './ArticleCards';
import SearchField from '@/components/SearchField';
import Dropdown, { DropdownDivider, DropdownItem } from '@/components/Dropdown';
import { loadCache, saveEntry } from '@/lib/techfeed/articleCache';
import { composeBlocks, fetchOneSource, loadListCache, mergeArticles, saveListCache } from '@/lib/techfeed/list';
import {
  loadRead, saveRead, loadSources, applySourceColors, slug,
  loadHiddenSources, saveHiddenSources, applyFontSize, loadFontSize,
} from '@/lib/techfeed/prefs';

const useIsoLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

const PREFETCH_CONCURRENCY = 2;
/*
 * Seuil abaisse a 52px, et surtout : le doigt tire desormais
 * la liste au 1 pour 1 jusqu'a ce seuil. Avant, chaque pixel
 * de doigt ne donnait que 0,6px de traction et il fallait
 * declencher a 70px — soit pres de 120px de geste reel avant
 * que quoi que ce soit se declenche.
 */

const PULL_THRESHOLD = 52;
const PULL_MAX = 110;
const PULL_RESISTANCE = 0.35;
const REFRESH_MIN_INTERVAL = 60 * 1000;
/* Sans accents ni majuscules : « energie » trouve « Énergie ». */
function fold(text) {
  return String(text).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

export default function FeedList() {
  const [sources, setSources] = useState([]);
  const [articles, setArticles] = useState([]);
  const [pending, setPending] = useState([]);
  const [hidden, setHidden] = useState([]);
  const [query, setQuery] = useState('');
  const [pageBySource, setPageBySource] = useState({});
  const [loadingMore, setLoadingMore] = useState(false);
  const [initialLoad, setInitialLoad] = useState(true);
  const [selected, setSelected] = useState(null);
  const [fullContent, setFullContent] = useState(null);
  const [loading, setLoading] = useState(false);
  /*
   * Le contenu des articles n'est PLUS un etat React.
   *
   * Il etait prefetche article par article, et chaque reponse
   * declenchait un setState, donc un rendu complet de la liste
   * — jusqu'a 300 rendus d'affilee au chargement. Avec le flou
   * d'arriere-plan que portait chaque carte, ca repeignait la
   * page en continu : c'est ce qui faisait scintiller les
   * images.
   *
   * Le contenu vit maintenant dans `storedCache`, une ref :
   * meme donnee, aucun rendu declenche.
   */
  const [imageCache, setImageCache] = useState({});
  const [readLinks, setReadLinks] = useState([]);
  const [refreshing, setRefreshing] = useState(false);
  const [dragX, setDragX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [navX, setNavX] = useState(0);
  const [navAnimating, setNavAnimating] = useState(false);

  /*
   * Le bandeau du haut n'est plus la en permanence.
   *
   * Il flottait sans fond au-dessus du contenu, si bien que le
   * titre de l'article et le nom de la source se superposaient
   * en une bouillie illisible. Plutot que de lui coller un fond
   * opaque qui mangerait une bande d'ecran a demeure, on le
   * fait apparaitre seulement quand il sert :
   *
   *   - dans la liste, le nom de l'app n'a d'interet qu'en haut
   *     de page. Il s'efface des qu'on defile.
   *   - dans un article, c'est l'inverse : il ne prend le
   *     relais qu'une fois le vrai titre sorti de l'ecran.
   *
   * Meme mecanisme que la fiche d'anime, avec un seuil de
   * retour plus bas que celui d'aller pour eviter le
   * clignotement quand on s'arrete pile dessus.
   */
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    let ticking = false;

    const update = () => {
      ticking = false;

      const y =
        window.scrollY || document.documentElement.scrollTop || 0;

      setScrolled((prev) => {
        if (y > 64 && !prev) return true;
        if (y < 28 && prev) return false;
        return prev;
      });
    };

    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(update);
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    update();

    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const touchStartX = useRef(null);
  const touchStartY = useRef(null);
  const pullStartY = useRef(null);
  const storedCache = useRef({});
  const inFlight = useRef(new Set());
  const queue = useRef([]);
  const running = useRef(0);
  const ready = useRef(false);
  const lastRefresh = useRef(0);
  const refreshingRef = useRef(false);
  const articlesRef = useRef([]);
  const pendingRef = useRef([]);
  const swipeMode = useRef(null);
  const animating = useRef(false);
  const visibleRef = useRef([]);
  const indexRef = useRef(-1);
  /* Où en était la liste quand l'article s'est ouvert. */
  const listPlace = useRef(null);
  const cameFromHome = useRef(false);

  useEffect(() => {
    const stored = loadCache();
    storedCache.current = stored;
    const asImage = {};
    for (const key of Object.keys(stored)) {
      if (stored[key].image) asImage[key] = stored[key].image;
    }
    setImageCache(asImage);
    setReadLinks(loadRead());
    setHidden(loadHiddenSources());
    applyFontSize(loadFontSize());

    const list = loadSources();
    setSources(list);
    applySourceColors(list);

    const cached = loadListCache();
    if (cached.length > 0) {
      setArticles(cached);
      articlesRef.current = cached;
      setInitialLoad(false);
    }

    /*
     * L'accueil ouvre un article par /tech?article=<lien>. Il
     * l'a déjà rangé dans la liste enregistrée. Lu ici plutôt
     * que par useSearchParams, qui imposerait une frontière
     * Suspense à toute la page.
     */
    try {
      const asked = new URLSearchParams(window.location.search).get('article');
      const found = asked && cached.find((a) => a.link === asked);

      if (found) {
        cameFromHome.current = true;
        setSelected(found);
        markRead(found);
      }
    } catch (e) {
      // URL illisible : on reste sur la liste
    }

    ready.current = true;
    fetchAllSources(list, true);
  }, []);

  useEffect(() => { articlesRef.current = articles; }, [articles]);
  useEffect(() => { pendingRef.current = pending; }, [pending]);

  async function fetchAllSources(list, mergeNow) {
    const results = await Promise.all(list.map((s) => fetchOneSource(s, 1)));
    const incoming = results.flat();

    const known = new Set([
      ...articlesRef.current.map((a) => a.link),
      ...pendingRef.current.map((a) => a.link),
    ]);
    const fresh = incoming.filter((a) => a.link && !known.has(a.link));

    if (mergeNow || articlesRef.current.length === 0) {
      setArticles((prev) => mergeArticles(prev, fresh));
    } else if (fresh.length > 0) {
      setPending((prev) => [...prev, ...fresh]);
    }

    setPageBySource((prev) => {
      const next = { ...prev };
      for (const s of list) if (!next[s.id]) next[s.id] = 1;
      return next;
    });
    setInitialLoad(false);
    lastRefresh.current = Date.now();
  }

  function showPending() {
    if (pending.length === 0) return;
    const toAdd = pending;
    setPending([]);
    setArticles((prev) => mergeArticles(prev, toAdd));
    scrollTop();
  }

  function handleSourcesChange(list) {
    setSources(list);
    applySourceColors(list);
    const names = new Set(list.map((s) => s.name));
    setArticles((prev) => {
      const kept = prev.filter((a) => names.has(a.source));
      if (kept.length === prev.length) return prev;
      saveListCache(kept);
      return kept;
    });
    setPending((prev) => prev.filter((a) => names.has(a.source)));
    fetchAllSources(list, true);
  }

  /* Une source décochée disparaît tout de suite, et le choix
     est gardé en mémoire. */
  function toggleSource(id) {
    setHidden((prev) =>
      saveHiddenSources(prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id])
    );
  }

  function toggleAllSources() {
    setHidden(saveHiddenSources(shownSources.length === sources.length ? sources.map((s) => s.id) : []));
  }

  function scrollTop() {
    window.scrollTo(0, 0);
  }

  function markRead(article) {
    setReadLinks((prev) => {
      if (prev.includes(article.link)) return prev;
      return saveRead([...prev, article.link]);
    });
  }

  function openArticle(article) {
    listPlace.current = { link: article.link, y: window.scrollY };
    setSelected(article);
    scrollTop();
    markRead(article);
  }

  function closeArticle() {
    /* Ouvert depuis l'accueil : on y retourne. */
    if (cameFromHome.current && window.history.length > 1) {
      cameFromHome.current = false;
      window.history.back();
      return;
    }

    showList();
  }

  function showList() {
    if (listPlace.current && selected) listPlace.current.last = selected.link;
    setSelected(null);
    setNavX(0);
    setNavAnimating(false);
    animating.current = false;
  }

  /*
   * En sortant d'un article, la liste retrouve sa place. Si on
   * est passé à un autre article dans le lecteur, elle se place
   * sur celui-ci. Avant le premier affichage, pour ne pas voir
   * la page sauter.
   */
  useIsoLayoutEffect(() => {
    const place = listPlace.current;
    if (selected || !place) return;
    listPlace.current = null;

    const card =
      place.last !== place.link
        ? document.querySelector(`[data-link="${CSS.escape(place.last || '')}"]`)
        : null;

    if (card) card.scrollIntoView({ block: 'center' });
    else window.scrollTo(0, place.y);
  }, [selected]);

  /* Toucher « Actus » alors qu'on y est déjà : retour à la
     liste, ou en haut de la liste. */
  useEffect(() => {
    const onTabAgain = () => {
      if (selected) {
        cameFromHome.current = false;
        window.history.replaceState(window.history.state, '', '/tech');
        showList();
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    };

    window.addEventListener('hub:tab-again', onTabAgain);
    return () => window.removeEventListener('hub:tab-again', onTabAgain);
  }, [selected]);

  function goToArticle(index, dir) {
    const next = visibleRef.current[index];
    if (!next) {
      animating.current = false;
      setNavAnimating(false);
      setNavX(0);
      return;
    }
    setNavAnimating(false);
    setNavX(dir * -(window.innerWidth || 400));
    setSelected(next);
    markRead(next);
    window.scrollTo(0, 0);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        setNavAnimating(true);
        setNavX(0);
        setTimeout(() => {
          setNavAnimating(false);
          animating.current = false;
        }, 280);
      });
    });
  }

  async function refreshFeed() {
    if (refreshingRef.current) return;
    refreshingRef.current = true;
    setRefreshing(true);
    await fetchAllSources(sources, false);
    refreshingRef.current = false;
    setRefreshing(false);
  }

  useEffect(() => {
    function onVisible() {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastRefresh.current < REFRESH_MIN_INTERVAL) return;
      refreshFeed();
    }
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
    /* Pas de tableau de dependances ici : `refreshFeed` capture
       `sources`, qui change quand on ajoute une source. Sans
       cette reinscription a chaque rendu, le rafraichissement au
       retour dans l'app continuerait d'interroger l'ancienne
       liste. */
  });

  useEffect(() => {
    if (!selected) return;

    function onStart(e) {
      if (e.touches.length > 1 || animating.current) return;
      const t = e.touches[0];
      touchStartX.current = t.clientX;
      touchStartY.current = t.clientY;
      swipeMode.current = t.clientX < 40 ? 'back' : 'nav';
      setDragging(true);
      setNavAnimating(false);
    }

    function onMove(e) {
      if (touchStartX.current === null || animating.current) return;
      const t = e.touches[0];
      const dx = t.clientX - touchStartX.current;
      const dy = Math.abs(t.clientY - touchStartY.current);

      if (dy > 60 && Math.abs(dx) < dy) {
        touchStartX.current = null;
        swipeMode.current = null;
        setDragging(false);
        setDragX(0);
        setNavX(0);
        return;
      }

      if (swipeMode.current === 'back') {
        setDragX(Math.max(dx, 0));
      } else if (swipeMode.current === 'nav') {
        const atFirst = indexRef.current <= 0 && dx > 0;
        const atLast = indexRef.current >= visibleRef.current.length - 1 && dx < 0;
        setNavX(dx * (atFirst || atLast ? 0.25 : 1));
      }
    }

    function onEnd() {
      if (touchStartX.current === null) return;
      const width = window.innerWidth || 400;
      const mode = swipeMode.current;
      touchStartX.current = null;
      swipeMode.current = null;
      setDragging(false);

      if (mode === 'back') {
        setDragX((current) => {
          if (current > width * 0.28 || current > 130) {
            setTimeout(() => {
              closeArticle();
              setDragX(0);
            }, 220);
            return width;
          }
          return 0;
        });
        return;
      }

      setNavAnimating(true);
      setNavX((current) => {
        const threshold = Math.min(width * 0.3, 140);
        const idx = indexRef.current;
        if (current < -threshold && idx < visibleRef.current.length - 1) {
          animating.current = true;
          setTimeout(() => goToArticle(idx + 1, -1), 200);
          return -width;
        }
        if (current > threshold && idx > 0) {
          animating.current = true;
          setTimeout(() => goToArticle(idx - 1, 1), 200);
          return width;
        }
        return 0;
      });
    }

    window.addEventListener('touchstart', onStart, { passive: true });
    window.addEventListener('touchmove', onMove, { passive: true });
    window.addEventListener('touchend', onEnd);
    window.addEventListener('touchcancel', onEnd);
    return () => {
      window.removeEventListener('touchstart', onStart);
      window.removeEventListener('touchmove', onMove);
      window.removeEventListener('touchend', onEnd);
      window.removeEventListener('touchcancel', onEnd);
    };
  }, [selected]);

  function atTop() {
    const y = window.scrollY || document.documentElement.scrollTop || 0;
    return y <= 0;
  }

  /*
   * =======================================================
   * TIRER POUR RAFRAICHIR
   *
   * Les ecouteurs sont poses a la main, en NON PASSIF. React
   * attache ses gestionnaires tactiles en mode passif : on ne
   * peut donc pas y appeler preventDefault, et iOS continuait
   * de faire rebondir la page pendant qu'on tirait. Le geste
   * luttait contre l'elastique du systeme — d'ou la sensation
   * de devoir forcer.
   * =======================================================
   */

  const pullZoneRef = useRef(null);
  const pullDistanceRef = useRef(0);

  /*
   * Le geste de traction est écrit DIRECTEMENT dans le DOM, via
   * ces trois références.
   *
   * Avant, chaque pixel parcouru appelait setPullDistance, donc
   * relançait un rendu React de la liste entière — jusqu'à 300
   * cartes reconstruites par pixel de doigt. Le geste était
   * mathématiquement correct mais arrivait à l'écran avec du
   * retard, d'où cette sensation de caoutchouc qui ne suit pas
   * la main. React n'apprend le résultat qu'au relâchement.
   */

  const indicatorRef = useRef(null);
  const spinnerRef = useRef(null);
  const feedRef = useRef(null);

  useEffect(() => {
    const zone = pullZoneRef.current;

    if (!zone) return;

    const setPull = (value) => {
      pullDistanceRef.current = value;

      const indicator = indicatorRef.current;
      const spinner = spinnerRef.current;
      const feed = feedRef.current;

      if (indicator) {
        indicator.style.height = Math.max(value, 0) + 'px';
        indicator.style.opacity = String(
          Math.min(value / 18, 1)
        );
      }

      if (spinner) {
        spinner.style.transform =
          'rotate(' + value * 4 + 'deg)';

        /* Le trait s'éclaircit une fois le seuil franchi :
           on sait qu'on peut lâcher sans avoir à deviner. */
        if (value >= PULL_THRESHOLD) {
          spinner.classList.add('is-armed');
        } else {
          spinner.classList.remove('is-armed');
        }
      }

      if (feed) {
        feed.style.transform =
          'translateY(' + value * 0.3 + 'px)';
      }
    };

    function onStart(e) {
      const target = e.target;

      /* Le menu des sources et le panneau défilent eux-mêmes. */
      if (target && target.closest && target.closest('.dd-menu, .drawer')) {
        pullStartY.current = null;
        return;
      }

      if (!atTop()) {
        pullStartY.current = null;
        return;
      }

      pullStartY.current = e.touches[0].clientY;
    }

    function onMove(e) {
      if (pullStartY.current === null) return;

      const dy = e.touches[0].clientY - pullStartY.current;

      if (dy <= 0) {
        setPull(0);
        return;
      }

      if (!atTop()) {
        pullStartY.current = null;
        setPull(0);
        return;
      }

      /* Tant qu'on tire vers le bas depuis le haut de la
         liste, le geste nous appartient : on empeche iOS de
         faire rebondir la page par-dessus. */
      if (e.cancelable) e.preventDefault();

      /* 1 pour 1 jusqu'au seuil, puis resistance croissante :
         c'est la courbe des listes natives d'iOS. */
      const pulled =
        dy <= PULL_THRESHOLD
          ? dy
          : PULL_THRESHOLD +
            (dy - PULL_THRESHOLD) * PULL_RESISTANCE;

      setPull(Math.min(pulled, PULL_MAX));
    }

    function onEnd() {
      if (pullDistanceRef.current >= PULL_THRESHOLD) {
        refreshFeed();
      }

      setPull(0);
      pullStartY.current = null;
    }

    zone.addEventListener('touchstart', onStart, { passive: true });
    zone.addEventListener('touchmove', onMove, { passive: false });
    zone.addEventListener('touchend', onEnd);
    zone.addEventListener('touchcancel', onEnd);

    return () => {
      zone.removeEventListener('touchstart', onStart);
      zone.removeEventListener('touchmove', onMove);
      zone.removeEventListener('touchend', onEnd);
      zone.removeEventListener('touchcancel', onEnd);
    };
  });

  async function fetchArticleContent(article) {
    const key = article.link;
    if (inFlight.current.has(key)) return null;
    inFlight.current.add(key);
    try {
      const res = await fetch('/api/article?url=' + encodeURIComponent(article.link));
      const data = await res.json();
      const content = data.content;
      if (content) {
        storedCache.current = saveEntry(storedCache.current, key, content, data.image);
        if (data.image) setImageCache((prev) => ({ ...prev, [key]: data.image }));
      }
      return content;
    } catch (e) {
      return null;
    } finally {
      inFlight.current.delete(key);
    }
  }

  function drainQueue() {
    while (running.current < PREFETCH_CONCURRENCY && queue.current.length > 0) {
      const article = queue.current.shift();
      running.current += 1;
      fetchArticleContent(article).then(() => {
        running.current -= 1;
        drainQueue();
      });
    }
  }

  useEffect(() => {
    if (!ready.current) return;
    const toPrefetch = [...articles, ...pendingRef.current].filter(
      (a) => storedCache.current[a.link] === undefined && !inFlight.current.has(a.link)
    );
    if (toPrefetch.length === 0) return;
    queue.current.push(...toPrefetch);
    drainQueue();
    /* `contentCache` a disparu des dependances : l'effet se
       relancait apres CHAQUE article recupere, refiltrant
       toute la liste a chaque fois. La file se vide toute
       seule par recursion dans drainQueue. */
  }, [articles, pending]);

  /*
   * L'observateur d'intersection qui posait/retirait la classe
   * `seen` a ete supprime : il RETIRAIT la classe des que la
   * carte quittait l'ecran, donc chaque vignette rejouait son
   * animation d'apparition a chaque passage. C'etait la cause
   * des images qui sautaient pendant le defilement. La vignette
   * apparait maintenant une seule fois, au chargement de
   * l'image.
   */

  useEffect(() => {
    if (!selected) return;
    const cached = storedCache.current[selected.link];

    if (cached && cached.content !== undefined) {
      setFullContent(cached.content);
      setLoading(false);
      return;
    }
    setFullContent(null);
    setLoading(true);
    fetchArticleContent(selected)
      .then((content) => setFullContent(content))
      .finally(() => setLoading(false));
  }, [selected]);

  async function loadMore() {
    setLoadingMore(true);
    const results = await Promise.all(
      shownSources.map(async (s) => {
        const nextPage = (pageBySource[s.id] || 1) + 1;
        const list = await fetchOneSource(s, nextPage);
        return { id: s.id, nextPage, list };
      })
    );

    setArticles((prev) => mergeArticles(prev, results.flatMap((r) => r.list)));
    setPageBySource((prev) => {
      const next = { ...prev };
      for (const r of results) next[r.id] = r.nextPage;
      return next;
    });
    setLoadingMore(false);
  }

  const shownSources = sources.filter((s) => !hidden.includes(s.id));
  const showsAll = shownSources.length === sources.length;

  /* Par NOM caché, et non par nom montré : un article dont la
     source n'est pas reconnue reste visible. */
  const listed = useMemo(() => {
    const hiddenNames = new Set(sources.filter((s) => hidden.includes(s.id)).map((s) => s.name));
    return hiddenNames.size === 0 ? articles : articles.filter((a) => !hiddenNames.has(a.source));
  }, [articles, sources, hidden]);

  const words = fold(query).split(/\s+/).filter(Boolean);
  const isSearching = words.length > 0;

  const visibleArticles = isSearching
    ? listed.filter((a) => {
        const text = fold(`${a.title} ${a.source} ${a.excerpt || ''}`);
        return words.every((w) => text.includes(w));
      })
    : listed;

  const blocks = useMemo(() => composeBlocks(listed), [listed]);

  const pendingCount = pending.filter(
    (a) => !sources.some((s) => s.name === a.source && hidden.includes(s.id))
  ).length;

  const sourcesTitle = showsAll
    ? 'Toutes les sources'
    : shownSources.length === 0
      ? 'Aucune source'
      : shownSources.length <= 2
        ? shownSources.map((s) => s.label || s.name).join(', ')
        : `${shownSources.length} sources sur ${sources.length}`;

  const currentIndex = selected
    ? visibleArticles.findIndex((a) => a.link === selected.link)
    : -1;

  visibleRef.current = visibleArticles;
  indexRef.current = currentIndex;

  if (selected) {
    return (
      <>
        <button className="float-btn" onClick={closeArticle} aria-label="Retour">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </button>
        <h1
          className={
            'app-title is-reader' + (scrolled ? ' is-visible' : '')
          }
        >
          {selected.source}
        </h1>

        <div
          className={'reader-page' + (dragging ? ' dragging' : '') + (navAnimating ? ' nav-anim' : '')}
          style={{
            transform: `translateX(${dragX + navX}px)`,
            opacity: dragX > 0 ? Math.max(1 - dragX / 700, 0.4) : 1,
          }}
        >
          <div className="reader" style={{ '--tint': `var(--tint-${slug(selected.source)})` }}>
            <h2 className="reader-title">{selected.title}</h2>

            {loading && (
              <div style={{ marginTop: 16 }}>
                <div className="tf-skeleton-line" />
                <div className="tf-skeleton-line" />
                <div className="tf-skeleton-line" />
              </div>
            )}
            {!loading && fullContent && (
              <div className="reader-body reader-full" dangerouslySetInnerHTML={{ __html: fullContent }} />
            )}
            {!loading && !fullContent && (
              <p className="reader-body">{selected.excerpt || "Impossible de charger l'article complet."}</p>
            )}

            {/* Seulement si le texte n'a pas pu être extrait. */}
            {!loading && !fullContent && (
              <a className="source-link" href={selected.link} target="_blank" rel="noopener noreferrer">
                Voir la page originale ↗
              </a>
            )}
          </div>
        </div>
      </>
    );
  }

  const readSet = new Set(readLinks);

  /* Le premier écran, photos chargées d'office. */
  const firstLinks = new Set(listed.slice(0, 8).map((a) => a.link));

  const card = (kind, article) => (
    <ArticleCard
      key={article.link}
      kind={kind}
      article={article}
      image={imageCache[article.link]}
      isRead={readSet.has(article.link)}
      eager={firstLinks.has(article.link)}
      onOpen={openArticle}
    />
  );

  return (
    <div ref={pullZoneRef}>
      <Drawer onSourcesChange={handleSourcesChange} />

      <h1 className="ios-large-title tech-large-title">Actus</h1>

      <SearchField
        value={query}
        onChange={setQuery}
        placeholder="Rechercher dans les actus"
      />

      <div className="dd-row">
        <Dropdown title={sourcesTitle} label="Sources affichées" isActive={!showsAll} keepOpen>
          {(close) => (
            <>
              <DropdownItem checked={showsAll} onSelect={toggleAllSources}>
                Toutes les sources
              </DropdownItem>
              <DropdownDivider />
              {sources.map((s) => (
                <DropdownItem key={s.id} checked={!hidden.includes(s.id)} onSelect={() => toggleSource(s.id)}>
                  {s.label || s.name}
                </DropdownItem>
              ))}
              <DropdownDivider />
              <DropdownItem
                onSelect={() => {
                  close();
                  window.dispatchEvent(new CustomEvent('techfeed:open-drawer'));
                }}
              >
                Gérer les sources…
              </DropdownItem>
            </>
          )}
        </Dropdown>
      </div>

      {pendingCount > 0 && (
        <button className="new-articles-pill" onClick={showPending}>
          ↑ {pendingCount} {pendingCount > 1 ? 'nouveaux articles' : 'nouvel article'}
        </button>
      )}

      <div
        ref={indicatorRef}
        className={'pull-indicator' + (refreshing ? ' spinning' : '')}
        style={
          refreshing
            ? { height: 44, opacity: 1 }
            : { height: 0, opacity: 0 }
        }
      >
        <span ref={spinnerRef} className="pull-spinner" />
      </div>

      <div className="news-feed" ref={feedRef}>
        {sources.length > 0 && shownSources.length === 0 ? (
          <div className="ios-empty">
            <strong>Aucune source cochée</strong>
            <p>Coche au moins une source dans le menu, sous le titre.</p>
          </div>
        ) : visibleArticles.length === 0 ? (
          initialLoad ? (
            <>
              <div className="skeleton-card" />
              <div className="skeleton-card" />
              <div className="skeleton-card" />
            </>
          ) : (
            <div className="ios-empty">
              <strong>{isSearching ? 'Aucun résultat' : 'Aucun article'}</strong>
              <p>
                {isSearching
                  ? 'Aucun article ne contient ces mots.'
                  : 'Rien à afficher pour ces sources pour l’instant.'}
              </p>
            </div>
          )
        ) : isSearching ? (
          <div className="news-rows">{visibleArticles.map((a) => card('row', a))}</div>
        ) : (
          blocks.map((block) => {
            if (block.kind === 'day') {
              return <h2 className="ios-section-title" key={block.key}>{block.title}</h2>;
            }
            if (block.kind === 'lead') return card('lead', block.items[0]);

            return (
              <div className={block.kind === 'pair' ? 'news-pair' : 'news-rows'} key={block.key}>
                {block.items.map((a) => card(block.kind === 'pair' ? 'tile' : 'row', a))}
              </div>
            );
          })
        )}
      </div>

      {!isSearching && visibleArticles.length > 0 && (
        <button className="load-more-btn" onClick={loadMore} disabled={loadingMore}>
          {loadingMore ? 'Chargement…' : 'Charger des articles plus anciens'}
        </button>
      )}
    </div>
  );
}
