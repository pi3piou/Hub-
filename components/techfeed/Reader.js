'use client';

import { memo, useEffect, useMemo, useRef, useState } from 'react';

import { DropdownDivider, DropdownItem } from '@/components/Dropdown';
import { decodeEntities, parseArticle, youTubeID } from '@/lib/techfeed/articleParser';
import { proxiedThumb } from '@/lib/techfeed/list';
import { FONT_SIZES, loadFontSize, saveFontSize, slug } from '@/lib/techfeed/prefs';

/*
 * =========================================================
 * LECTEUR D'ARTICLE — le même que dans l'app iOS
 *
 * - Photo bord à bord, fondue dans la page ; titre en serif.
 * - Texte justifié avec césure française, réglable.
 * - Boutons qui s'effacent quand on descend et reviennent dès
 *   qu'on remonte ; fine barre de progression en bas.
 * - Article suivant en tirant en bas, précédent en tirant en
 *   haut, puis en relâchant.
 *
 * RIEN de ce qui suit le doigt ou le défilement ne passe par
 * un état React : tout est écrit directement dans la page.
 * Avant, chaque toucher redessinait l'article (les photos
 * clignotaient) et la page entière suivait le doigt.
 * =========================================================
 */

const PULL = 85;

const THEMES = [
  { id: 'auto', label: 'Auto' },
  { id: 'white', label: 'Blanc' },
  { id: 'paper', label: 'Papier' },
  { id: 'gray', label: 'Gris perle' },
  { id: 'sage', label: 'Sauge' },
  { id: 'slate', label: 'Ardoise' },
  { id: 'night', label: 'Nuit' },
];

function readPref(key, fallback) {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch (e) {
    return fallback;
  }
}

function writePref(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch (e) {}
}

/* ---------- Photos ---------- */

/*
 * Toujours par le relais du Hub : en direct, certains sites
 * (iPhoneAddict) renvoient leur logo à la place de la photo.
 * L'adresse d'origine ne sert qu'aux sources ajoutées à la
 * main, que le relais refuse.
 */
const Photo = memo(function Photo({ url }) {
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState(false);

  if (attempt === 2) {
    return (
      <button type="button" className="rd-retry" onClick={() => setAttempt(0)}>
        Image non chargée. Réessayer
      </button>
    );
  }

  return (
    <img
      key={attempt}
      className={'rd-photo' + (loaded ? ' is-loaded' : '')}
      src={attempt === 0 ? proxiedThumb(url) : url}
      alt=""
      decoding="async"
      draggable={false}
      onLoad={() => setLoaded(true)}
      onError={() => setAttempt((n) => n + 1)}
    />
  );
});

/* La vignette d'abord, la grande photo par-dessus quand elle
   est prête : jamais de case vide entre les deux. */
const Hero = memo(function Hero({ thumbnail, image }) {
  const [ready, setReady] = useState('');

  const show = (url, className) =>
    url && (
      <img
        key={url}
        className={className}
        src={proxiedThumb(url)}
        alt=""
        draggable={false}
        onLoad={() => className && setReady(url)}
        onError={(e) => {
          const img = e.currentTarget;
          if (img.dataset.direct) {
            img.style.visibility = 'hidden';
            return;
          }
          img.dataset.direct = '1';
          img.src = url;
        }}
      />
    );

  return (
    <div className="rd-hero" aria-hidden="true">
      {show(thumbnail || image, undefined)}
      {thumbnail && image && image !== thumbnail && show(image, 'rd-hero-full' + (ready === image ? ' is-loaded' : ''))}
    </div>
  );
});

/* ---------- Vidéos ---------- */

/* Le lecteur n'est chargé qu'au toucher. */
const Video = memo(function Video({ url }) {
  const [playing, setPlaying] = useState(false);
  const id = youTubeID(url);
  const isFile = /\.(mp4|m4v|mov|m3u8)(\?|$)/i.test(url);
  const isVertical = /\/shorts\/|tiktok/.test(url);

  return (
    <div className={'rd-video' + (isVertical ? ' is-vertical' : '')}>
      {!playing ? (
        <button type="button" onClick={() => setPlaying(true)} aria-label="Lire la vidéo">
          {id && <img src={`https://i.ytimg.com/vi/${id}/hqdefault.jpg`} alt="" draggable={false} />}
          <span aria-hidden="true">
            <svg viewBox="0 0 24 24">
              <path d="M7 4.6v14.8c0 .8.9 1.3 1.6.8l11-7.4a1 1 0 0 0 0-1.6l-11-7.4c-.7-.5-1.6 0-1.6.8Z" />
            </svg>
          </span>
        </button>
      ) : isFile ? (
        <video src={url} controls autoPlay playsInline />
      ) : (
        <iframe
          src={id ? `https://www.youtube-nocookie.com/embed/${id}?playsinline=1&autoplay=1&rel=0` : url}
          title="Vidéo"
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
        />
      )}
    </div>
  );
});

/* ---------- Texte ---------- */

const Blocks = memo(function Blocks({ blocks }) {
  const lede = blocks.findIndex((b) => b.type === 'p');

  return blocks.map((block, i) => {
    switch (block.type) {
      case 'p':
        return <p key={i} className={i === lede ? 'rd-lede' : undefined}>{block.text}</p>;
      case 'li':
        return <p key={i} className="rd-li">{block.text}</p>;
      case 'h':
        return <h3 key={i}>{block.text}</h3>;
      case 'quote':
        return <blockquote key={i}>{block.text}</blockquote>;
      case 'caption':
        return <p key={i} className="rd-caption">{block.text}</p>;
      case 'img':
        return <Photo key={i} url={block.url} />;
      case 'video':
        return <Video key={i} url={block.url} />;
      case 'tweet':
        return (
          <a key={i} className="rd-tweet" href={block.url} target="_blank" rel="noopener noreferrer">
            {block.text}
            <span>Voir sur X ↗</span>
          </a>
        );
      case 'deal':
        return (
          <div key={i} className="rd-deal">
            <strong>{block.name}</strong>
            <div>
              <b>{block.price}</b>
              {block.oldPrice && <s>{block.oldPrice}</s>}
              {block.discount && <i>{block.discount}</i>}
            </div>
            {block.code && <small>Code : <code>{block.code}</code></small>}
          </div>
        );
      default:
        return null;
    }
  });
});

/* ---------- Options ---------- */

function Options({ article, look, setLook }) {
  const [open, setOpen] = useState(false);
  const [size, setSize] = useState(() => loadFontSize());
  const [copied, setCopied] = useState(false);
  const rootRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const outside = (e) => {
      if (!rootRef.current?.contains(e.target)) setOpen(false);
    };
    const escape = (e) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', outside);
    window.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('pointerdown', outside);
      window.removeEventListener('keydown', escape);
    };
  }, [open]);

  const at = Math.max(0, FONT_SIZES.findIndex((s) => s.id === size));
  const resize = (step) => {
    const next = FONT_SIZES[at + step];
    if (!next) return;
    setSize(next.id);
    saveFontSize(next.id);
  };

  const share = async () => {
    try {
      if (navigator.share) {
        await navigator.share({ title: decodeEntities(article.title), url: article.link });
        setOpen(false);
      } else {
        await navigator.clipboard.writeText(article.link);
        setCopied(true);
      }
    } catch (e) {
      // Partage annulé
    }
  };

  return (
    <div className="rd-options" ref={rootRef}>
      <button
        type="button"
        className="rd-button"
        aria-label="Options de l’article"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="5" cy="12" r="2" />
          <circle cx="12" cy="12" r="2" />
          <circle cx="19" cy="12" r="2" />
        </svg>
      </button>

      {open && (
        <div className="dd-menu" role="menu" aria-label="Options de l’article">
          <div className="rd-size">
            <button type="button" aria-label="Texte plus petit" disabled={at === 0} onClick={() => resize(-1)}>A</button>
            <span>{FONT_SIZES[at].label}</span>
            <button type="button" aria-label="Texte plus grand" disabled={at === FONT_SIZES.length - 1} onClick={() => resize(1)}>A</button>
          </div>
          <DropdownDivider />
          <DropdownItem checked={look.justified} onSelect={() => setLook({ justified: !look.justified })}>
            Texte justifié
          </DropdownItem>
          <DropdownItem checked={look.serif} onSelect={() => setLook({ serif: !look.serif })}>
            Police avec empattements
          </DropdownItem>
          <DropdownDivider />
          <div className="rd-themes" role="group" aria-label="Fond">
            <span>Fond : {THEMES.find((t) => t.id === look.theme)?.label}</span>
            <div>
              {THEMES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  data-swatch={t.id}
                  aria-label={t.label}
                  aria-pressed={look.theme === t.id}
                  onClick={() => setLook({ theme: t.id })}
                />
              ))}
            </div>
          </div>
          <DropdownDivider />
          <DropdownItem onSelect={share}>{copied ? 'Lien copié' : 'Partager'}</DropdownItem>
        </div>
      )}
    </div>
  );
}

/* ---------- Article voisin ---------- */

function Ring({ down }) {
  return (
    <span className="rd-ring" aria-hidden="true">
      <svg viewBox="0 0 40 40">
        <circle cx="20" cy="20" r="18.5" pathLength="1" />
        <path d={down ? 'm14 17.5 6 6 6-6' : 'm14 22.5 6-6 6 6'} />
      </svg>
    </span>
  );
}

/* ---------- Page ---------- */

function Reader({ article, content, image, loading, previous, next, direction, onStep, onClose }) {
  const rootRef = useRef(null);
  const actions = useRef({});
  actions.current = { previous, next, onStep };

  const [look, setLookState] = useState(() => ({
    theme: readPref('reader-theme', 'auto'),
    serif: readPref('reader-serif', '1') === '1',
    justified: readPref('reader-justified', '1') === '1',
  }));

  const setLook = (change) => {
    const updated = { ...look, ...change };
    setLookState(updated);
    writePref('reader-theme', updated.theme);
    writePref('reader-serif', updated.serif ? '1' : '0');
    writePref('reader-justified', updated.justified ? '1' : '0');
  };

  const hero = decodeEntities(image || article.thumbnail || '');
  const parsed = useMemo(
    () => (content ? parseArticle(content, article.title, hero) : null),
    [content, article.title, hero]
  );
  const hasText = Boolean(parsed && parsed.blocks.length > 0);

  const date = new Date(article.date);
  const when = Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

  /* Défilement et tirage : voir l'en-tête du fichier. */
  useEffect(() => {
    const root = rootRef.current;
    let touching = false;
    let frame = 0;
    let turn = 0;
    let hidden = false;
    let pull = { top: 0, bottom: 0 };
    /* Tirage du haut, mesuré au doigt : iOS annonce toujours une
       position de 0 au-dessus du début de la page. */
    let topFrom = null;
    let topPull = 0;

    const measure = () => {
      const y = window.scrollY;
      const max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      pull = { top: topPull, bottom: Math.max(0, y - max) };
      return { y, max };
    };

    const draw = () => {
      frame = 0;
      const { y, max } = measure();

      const progress = max > 0 ? Math.min(1, Math.max(0, y / max)) : 0;
      root.style.setProperty('--rd-progress', progress.toFixed(4));
      root.classList.toggle('is-reading', progress > 0.01 && progress < 0.995);

      root.style.setProperty('--rd-top', Math.min(1, pull.top / PULL).toFixed(3));
      root.style.setProperty('--rd-bottom', Math.min(1, pull.bottom / PULL).toFixed(3));
      root.classList.toggle('is-top-armed', pull.top >= PULL);
      root.classList.toggle('is-bottom-armed', pull.bottom >= PULL);

      /* Boutons : cachés en descendant, de retour en remontant. */
      if (y < 120) {
        turn = y;
        hidden = false;
      } else if (pull.bottom === 0) {
        turn = hidden ? Math.max(turn, y) : Math.min(turn, y);
        if (Math.abs(y - turn) > 30) {
          hidden = y > turn;
          turn = y;
        }
      }
      root.classList.toggle('is-quiet', hidden);
    };

    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(draw);
    };
    const onStart = (e) => {
      /* Le menu et les boutons ne tirent pas la page ; deux
         doigts non plus. */
      touching = e.touches.length === 1 && !e.target.closest('.rd-bar');
      topFrom = window.scrollY > 0 ? null : { x: e.touches[0].clientX, y: e.touches[0].clientY };
      topPull = 0;
      onScroll();
    };
    const onMove = (e) => {
      if (!touching) return;
      const { clientX: x, clientY: y } = e.touches[0];

      if (window.scrollY > 0) {
        topFrom = null;
        topPull = 0;
      } else {
        if (!topFrom) topFrom = { x, y };
        const dx = Math.abs(x - topFrom.x);
        const dy = y - topFrom.y;
        /* iOS donne la position du doigt MOINS le décalage de la
           page. Mesuré sur iPad : 147 lus pour une page descendue
           de 91. Un geste de côté ne compte pas. */
        topPull = dy > dx ? dy * 0.62 : 0;
      }
      onScroll();
    };
    /* Il faut tirer PUIS relâcher : un défilement lancé trop
       fort ne change jamais d'article. */
    const onEnd = (e) => {
      if (!touching || e.touches.length > 0) return;
      touching = false;
      measure();
      topPull = 0;
      onScroll();
      const { previous: before, next: after, onStep: step } = actions.current;
      if (before && pull.top >= PULL) step(-1);
      else if (after && pull.bottom >= PULL) step(1);
    };
    const onCancel = () => {
      touching = false;
      topPull = 0;
      onScroll();
    };

    draw();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    root.addEventListener('touchstart', onStart, { passive: true });
    root.addEventListener('touchmove', onMove, { passive: true });
    root.addEventListener('touchend', onEnd);
    root.addEventListener('touchcancel', onCancel);

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      root.removeEventListener('touchstart', onStart);
      root.removeEventListener('touchmove', onMove);
      root.removeEventListener('touchend', onEnd);
      root.removeEventListener('touchcancel', onCancel);
    };
  }, []);

  return (
    <div
      ref={rootRef}
      className={'rd' + (look.serif ? ' is-serif' : '') + (look.justified ? ' is-justified' : '')}
      data-look={look.theme}
      style={{ '--tint': `var(--tint-${slug(article.source)}, var(--ios-blue))` }}
    >
      <div className="rd-backdrop" aria-hidden="true" />

      <article className="rd-page" key={article.link} data-from={direction || undefined} lang="fr">
        <Hero thumbnail={decodeEntities(article.thumbnail || '')} image={hero} />

        <div className="rd-column">
          <div className="rd-kicker">
            <span>{article.source}</span>
            {hasText && <small>{parsed.minutes} min de lecture</small>}
          </div>

          <h1>{decodeEntities(article.title)}</h1>
          {when && <time dateTime={article.date}>{when.charAt(0).toUpperCase() + when.slice(1)}</time>}
          <hr />

          {loading ? (
            <div className="rd-skeleton" role="status" aria-label="Chargement de l’article">
              {[0, 1, 2, 3, 4, 5, 6].map((n) => <span key={n} />)}
            </div>
          ) : hasText ? (
            <div className="rd-body">
              <Blocks blocks={parsed.blocks} />
            </div>
          ) : (
            <div className="rd-body">
              {article.excerpt && <p className="rd-lede">{decodeEntities(article.excerpt)}</p>}
              <p className="rd-note">Le texte complet n’a pas pu être extrait de cette page.</p>
              <a className="rd-site" href={article.link} target="_blank" rel="noopener noreferrer">
                Lire sur {article.source}
              </a>
            </div>
          )}

          {next && !loading && (
            <button
              type="button"
              className="rd-next"
              style={{ '--tint': `var(--tint-${slug(next.source)}, var(--ios-blue))` }}
              onClick={() => onStep(1)}
            >
              <Ring down />
              <span className="rd-near">
                <small>
                  <span className="rd-idle">Article suivant · {next.source}</span>
                  <span className="rd-armed">Relâche pour ouvrir</span>
                </small>
                <strong>{decodeEntities(next.title)}</strong>
              </span>
              {next.thumbnail && <img src={proxiedThumb(decodeEntities(next.thumbnail))} alt="" draggable={false} />}
            </button>
          )}
        </div>
      </article>

      {previous && (
        <div
          className="rd-previous"
          aria-hidden="true"
          style={{ '--tint': `var(--tint-${slug(previous.source)}, var(--ios-blue))` }}
        >
          <Ring />
          <span className="rd-near">
            <small>
              <span className="rd-idle">Article précédent</span>
              <span className="rd-armed">Relâche pour ouvrir</span>
            </small>
            <strong>{decodeEntities(previous.title)}</strong>
          </span>
        </div>
      )}

      <div className="rd-bar">
        <button type="button" className="rd-button" onClick={onClose} aria-label="Retour">
          <svg viewBox="0 0 24 24" className="is-line" aria-hidden="true">
            <path d="M15 5l-7 7 7 7" />
          </svg>
        </button>
        <Options article={article} look={look} setLook={setLook} />
      </div>

      <div className="rd-progress" aria-hidden="true">
        <span />
      </div>
    </div>
  );
}

export default memo(Reader);
