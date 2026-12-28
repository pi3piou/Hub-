'use client';

import { useCallback, useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import Drawer from './Drawer';
import Reader from './Reader';
import { ArticleCard } from './ArticleCards';
import SearchField from '@/components/SearchField';
import Dropdown, { DropdownDivider, DropdownItem } from '@/components/Dropdown';
import { loadCache, saveEntry } from '@/lib/techfeed/articleCache';
import { composeBlocks, fetchOneSource, loadListCache, mergeArticles, saveListCache } from '@/lib/techfeed/list';
import {
  loadRead, saveRead, loadSources, applySourceColors,
  loadHiddenSources, saveHiddenSources, applyFontSize, loadFontSize,
} from '@/lib/techfeed/prefs';

const useIsoLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

const PREFETCH_CONCURRENCY = 2;
/* Les plus anciens se chargent à l'ouverture. */
const PREFETCH_MAX = 120;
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

function articleURL(article) {
  return '/tech?article=' + encodeURIComponent(article.link);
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
  /* D'où arrive l'article affiché : 'next', 'previous' ou rien. */
  const [direction, setDirection] = useState(null);

  const pullStartY = useRef(null);
  const storedCache = useRef({});
  /* lien → requête en cours, pour ne jamais la lancer deux fois. */
  const inFlight = useRef(new Map());
  const queue = useRef([]);
  /* Déjà mis dans la file pendant cette visite : jamais deux fois. */
  const queued = useRef(new Set());
  const running = useRef(0);
  const ready = useRef(false);
  const lastRefresh = useRef(0);
  const refreshingRef = useRef(false);
  const articlesRef = useRef([]);
  const pendingRef = useRef([]);
  const visibleRef = useRef([]);
  /* Ordre de lecture, figé à l'ouverture : des articles qui
     arrivent entre-temps ne décalent pas le suivant. */
  const [reading, setReading] = useState([]);
  const selectedRef = useRef(null);
  /* L'article ouvert a sa propre étape dans l'historique : le
     balayage « retour » d'iOS ramène donc à la liste. */
  const pushed = useRef(false);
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
        setReading(cached);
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
      /* Avec ceux qui attendaient derrière la pastille. */
      const waiting = pendingRef.current;
      setPending([]);
      setArticles((prev) => mergeArticles(prev, [...waiting, ...fresh]));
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
    pushed.current = true;
    /* On replace la liste nous-mêmes au retour : le navigateur la
       remettrait à l'ancien endroit. */
    window.history.scrollRestoration = 'manual';
    window.history.pushState(null, '', articleURL(article));
    setReading(visibleRef.current);
    setDirection(null);
    setSelected(article);
    scrollTop();
    markRead(article);
  }

  function closeArticle() {
    /* Retour à l'étape d'avant : la liste, ou l'accueil si
       l'article a été ouvert de là. */
    if (pushed.current || (cameFromHome.current && window.history.length > 1)) {
      window.history.back();
      return;
    }

    window.history.replaceState(null, '', '/tech');
    showList();
  }

  function showList() {
    if (listPlace.current && selectedRef.current) listPlace.current.last = selectedRef.current.link;
    pushed.current = false;
    cameFromHome.current = false;
    setSelected(null);
  }

  /* Article suivant (1) ou précédent (-1). */
  function step(delta) {
    const at = reading.findIndex((a) => a.link === selectedRef.current?.link);
    const target = at < 0 ? null : reading[at + delta];
    if (!target) return;

    window.history.replaceState(null, '', articleURL(target));
    setDirection(delta > 0 ? 'next' : 'previous');
    setSelected(target);
    markRead(target);
  }

  /* Un article passé en revue commence en haut, avant d'être
     peint. */
  useIsoLayoutEffect(() => {
    if (selected) window.scrollTo(0, 0);
  }, [selected]);

  /* Retour ou avance dans l'historique (geste d'iOS, touche
     « retour »). */
  useEffect(() => {
    const onPop = () => {
      if (window.location.pathname !== '/tech') return;
      const asked = new URLSearchParams(window.location.search).get('article');

      if (!asked) {
        if (selectedRef.current) showList();
        return;
      }
      if (selectedRef.current?.link === asked) return;

      const found = articlesRef.current.find((a) => a.link === asked);
      if (!found) return;
      listPlace.current = { link: found.link, y: window.scrollY };
      pushed.current = true;
      setReading(visibleRef.current);
      setDirection(null);
      setSelected(found);
    };

    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  /* Le lecteur ne se redessine que si SON contenu change, pas à
     chaque rendu de la liste : ses actions sont donc fixes. */
  const readerActions = useRef({});
  readerActions.current = { closeArticle, step };
  const onReaderClose = useCallback(() => readerActions.current.closeArticle(), []);
  const onReaderStep = useCallback((delta) => readerActions.current.step(delta), []);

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
    window.history.scrollRestoration = 'auto';

    const card =
      place.last !== place.link
        ? document.querySelector(`[data-link="${CSS.escape(place.last || '')}"]`)
        : null;

    if (card) card.scrollIntoView({ block: 'center' });
    else window.scrollTo(0, place.y);
  }, [selected]);

  /* Toucher « Actus » alors qu'on y est déjà : en haut de la
     liste. */
  useEffect(() => {
    const onTabAgain = () => {
      if (!selectedRef.current) window.scrollTo({ top: 0, behavior: 'smooth' });
    };

    window.addEventListener('hub:tab-again', onTabAgain);
    return () => window.removeEventListener('hub:tab-again', onTabAgain);
  }, []);

  /*
   * Liste tirée au doigt : les nouveautés entrent tout de suite
   * dans la liste, comme dans l'app. Au retour dans l'app, elles
   * attendent derrière la pastille, pour ne pas déplacer ce
   * qu'on est en train de lire.
   */
  async function refreshFeed(pulled = false) {
    if (refreshingRef.current) return;
    refreshingRef.current = true;
    setRefreshing(true);
    await fetchAllSources(sources, pulled);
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

    /* Sous le doigt, la liste suit sans délai ; au relâchement,
       elle remonte en douceur (transition de la feuille de style). */
    const setPull = (value, released = false) => {
      pullDistanceRef.current = value;

      const indicator = indicatorRef.current;
      const spinner = spinnerRef.current;
      const feed = feedRef.current;
      const transition = released ? '' : 'none';

      if (indicator) indicator.style.transition = transition;
      if (feed) feed.style.transition = transition;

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
          value > 0 ? 'translateY(' + value * 0.3 + 'px)' : '';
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
      if (pullStartY.current === null && pullDistanceRef.current === 0) return;

      const pulled = pullDistanceRef.current >= PULL_THRESHOLD;

      setPull(0, true);
      pullStartY.current = null;

      /* La roue reste ouverte tant que ça charge. */
      if (refreshingRef.current && indicatorRef.current) {
        indicatorRef.current.style.height = '44px';
        indicatorRef.current.style.opacity = '1';
      }

      if (pulled) refreshFeed(true);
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

  function fetchArticleContent(article) {
    const key = article.link;
    /* Déjà demandé par le préchargement : on attend SA réponse. */
    if (inFlight.current.has(key)) return inFlight.current.get(key);

    const request = (async () => {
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
    })();

    inFlight.current.set(key, request);
    return request;
  }

  function drainQueue() {
    while (running.current < PREFETCH_CONCURRENCY && queue.current.length > 0) {
      const article = queue.current.shift();
      /* Ouvert entre-temps : il est déjà en mémoire. */
      if (storedCache.current[article.link] !== undefined) continue;
      running.current += 1;
      fetchArticleContent(article).then(() => {
        running.current -= 1;
        drainQueue();
      });
    }
  }

  useEffect(() => {
    if (!ready.current) return;
    const toPrefetch = [...pendingRef.current, ...articles].slice(0, PREFETCH_MAX).filter(
      (a) => storedCache.current[a.link] === undefined && !queued.current.has(a.link)
    );
    if (toPrefetch.length === 0) return;
    for (const a of toPrefetch) queued.current.add(a.link);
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

  /* Avant l'affichage : un article déjà en mémoire s'ouvre
     directement, sans passer par « chargement ». */
  useIsoLayoutEffect(() => {
    if (!selected) return;
    const cached = storedCache.current[selected.link];

    if (cached && cached.content !== undefined) {
      setFullContent(cached.content);
      setLoading(false);
      return;
    }

    let active = true;
    setFullContent(null);
    setLoading(true);
    fetchArticleContent(selected).then((content) => {
      if (!active) return;
      setFullContent(content);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [selected]);

  /* Un site peut ne rien donner de plus ancien : le dire. */
  const [noOlder, setNoOlder] = useState(false);
  useEffect(() => setNoOlder(false), [sources, hidden]);

  async function loadMore() {
    setLoadingMore(true);
    const results = await Promise.all(
      shownSources.map(async (s) => {
        const nextPage = (pageBySource[s.id] || 1) + 1;
        const list = await fetchOneSource(s, nextPage);
        return { id: s.id, nextPage, list };
      })
    );

    const known = new Set(articles.map((a) => a.link));
    setNoOlder(!results.some((r) => r.list.some((a) => !known.has(a.link))));
    setArticles((prev) => mergeArticles(prev, results.flatMap((r) => r.list)));
    /* Page vide ou en panne : on la redemandera. */
    setPageBySource((prev) => {
      const next = { ...prev };
      for (const r of results) if (r.list.length > 0) next[r.id] = r.nextPage;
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

  visibleRef.current = visibleArticles;
  selectedRef.current = selected;

  if (selected) {
    const at = reading.findIndex((a) => a.link === selected.link);

    return (
      <Reader
        article={selected}
        content={fullContent}
        loading={loading}
        previous={at > 0 ? reading[at - 1] : null}
        next={at >= 0 ? reading[at + 1] || null : null}
        direction={direction}
        onStep={onReaderStep}
        onClose={onReaderClose}
      />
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
          {loadingMore
            ? 'Chargement…'
            : noOlder
              ? 'Rien de plus ancien. Réessayer'
              : 'Charger des articles plus anciens'}
        </button>
      )}
    </div>
  );
}
