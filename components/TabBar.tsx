'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent } from 'react';

/*
 * =========================================================
 * BARRE D'ONGLETS — la même que l'app iOS
 *
 * Quatre onglets, une seule barre, flottante, en verre :
 * Accueil · Actus · Anime · Solaire. Elle remplace le menu
 * « hamburger » et la barre propre à Anime Stream : deux
 * navigations différentes selon la page, c'était le premier
 * écart avec l'app.
 *
 * Comme sur iOS 26, elle se réduit quand on fait défiler vers
 * le bas (libellés masqués) et revient dès qu'on remonte.
 *
 * La pilule glisse d'un onglet à l'autre. Sous le doigt, elle
 * se soulève et les icônes grossissent à son passage ; on peut
 * aussi la faire glisser et relâcher sur l'onglet voulu.
 *
 * Il n'y a qu'UN jeu d'icônes, et tout le mouvement est calculé
 * au même endroit, une fois par image, hors de React. La
 * version d'avant superposait une copie grossie des onglets :
 * en glissant lentement, on voyait les deux.
 *
 * Les sous-sections d'Anime (À suivre / Planning / Biblio)
 * vivent DANS l'onglet, en haut de page (voir Navbar.tsx).
 * =========================================================
 */

type Tab = {
  href: string;
  label: string;
  match: (path: string) => boolean;
  icon: JSX.Element;
};

const TABS: Tab[] = [
  {
    href: '/',
    label: 'Accueil',
    match: (p) => p === '/' || p.startsWith('/reglages'),
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 3.2 2.6 11a1 1 0 0 0 .64 1.77H5v7.03c0 .66.54 1.2 1.2 1.2h3.9v-5.4c0-.55.45-1 1-1h1.8c.55 0 1 .45 1 1V21h3.9c.66 0 1.2-.54 1.2-1.2v-7.03h1.76A1 1 0 0 0 21.4 11L12 3.2Z" />
      </svg>
    ),
  },
  {
    href: '/tech',
    label: 'Actus',
    match: (p) => p.startsWith('/tech'),
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M5.5 3h11A2.5 2.5 0 0 1 19 5.5V8h1.5c.83 0 1.5.67 1.5 1.5v9a2.5 2.5 0 0 1-2.5 2.5h-14A2.5 2.5 0 0 1 3 18.5v-13A2.5 2.5 0 0 1 5.5 3Zm1.5 4a.75.75 0 0 0 0 1.5h8a.75.75 0 0 0 0-1.5H7Zm0 3.5a.75.75 0 0 0 0 1.5h8a.75.75 0 0 0 0-1.5H7Zm0 3.5a.75.75 0 0 0 0 1.5h5a.75.75 0 0 0 0-1.5H7ZM19 9.5v9a1 1 0 0 0 1.5.87V9.5H19Z" />
      </svg>
    ),
  },
  {
    href: '/anime',
    label: 'Anime',
    match: (p) => p.startsWith('/anime') || p.startsWith('/planning') || p.startsWith('/favorites'),
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M5 4h14a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3Zm5 4.6v6.8c0 .6.65.97 1.17.66l5.6-3.4a.77.77 0 0 0 0-1.32l-5.6-3.4A.77.77 0 0 0 10 8.6Z" />
      </svg>
    ),
  },
  {
    href: '/solaire',
    label: 'Solaire',
    match: (p) => p.startsWith('/solaire'),
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="4.6" />
        <path d="M12 1.5a1 1 0 0 1 1 1v1.8a1 1 0 1 1-2 0V2.5a1 1 0 0 1 1-1Zm0 17.2a1 1 0 0 1 1 1v1.8a1 1 0 1 1-2 0v-1.8a1 1 0 0 1 1-1ZM22.5 12a1 1 0 0 1-1 1h-1.8a1 1 0 1 1 0-2h1.8a1 1 0 0 1 1 1ZM5.3 12a1 1 0 0 1-1 1H2.5a1 1 0 1 1 0-2h1.8a1 1 0 0 1 1 1Zm13.12-6.42a1 1 0 0 1 0 1.41l-1.27 1.28a1 1 0 1 1-1.42-1.42l1.28-1.27a1 1 0 0 1 1.41 0ZM8.27 15.73a1 1 0 0 1 0 1.42l-1.28 1.27a1 1 0 1 1-1.41-1.41l1.27-1.28a1 1 0 0 1 1.42 0Zm10.15 2.69a1 1 0 0 1-1.41 0l-1.28-1.27a1 1 0 1 1 1.42-1.42l1.27 1.28a1 1 0 0 1 0 1.41ZM8.27 8.27a1 1 0 0 1-1.42 0L5.58 6.99a1 1 0 0 1 1.41-1.41l1.28 1.27a1 1 0 0 1 0 1.42Z" />
      </svg>
    ),
  },
];

/* `--near` : 1 pour l'icône sous la pilule, 0 pour celles qui
   en sont à un onglet ou plus. */
function paint(nav: HTMLElement, pos: number, lift: number) {
  nav.style.setProperty('--tab-pos', pos.toFixed(4));
  nav.style.setProperty('--tab-lift', lift.toFixed(4));
  nav.querySelectorAll<HTMLElement>('.ios-tab').forEach((tab, index) => {
    tab.style.setProperty('--near', Math.max(0, 1 - Math.abs(index - pos)).toFixed(3));
  });
}

export default function TabBar() {
  const pathname = usePathname() || '/';
  const router = useRouter();
  const navRef = useRef<HTMLElement | null>(null);
  const press = useRef<{ id: number; x: number; moved: boolean } | null>(null);
  const skipClick = useRef(false);
  const [compact, setCompact] = useState(false);

  const current = TABS.findIndex((tab) => tab.match(pathname));
  const currentRef = useRef(current);
  currentRef.current = current;

  /* Position de départ, pour le tout premier affichage. Ensuite,
     seule la boucle ci-dessous y touche. */
  const [initial] = useState(Math.max(0, current));

  const motion = useRef({
    pos: initial,
    speed: 0,
    target: initial,
    lift: 0,
    liftSpeed: 0,
    held: false,
    frame: 0,
    time: 0,
  });

  /* Une image : deux ressorts (position, soulèvement), puis une
     seule écriture pour la pilule et les quatre icônes. */
  const tick = useCallback((now: number) => {
    const m = motion.current;
    const nav = navRef.current;
    if (!nav) return;

    const elapsed = Math.min(0.034, Math.max(0.001, (now - m.time) / 1000));
    m.time = now;

    const steps = 4;
    const dt = elapsed / steps;
    const [stiffness, damping] = m.held ? [1500, 72] : [380, 29];

    for (let i = 0; i < steps; i++) {
      m.speed += ((m.target - m.pos) * stiffness - m.speed * damping) * dt;
      m.pos += m.speed * dt;

      /* Reste soulevée pendant le trajet, se repose à l'arrivée. */
      const up = m.held || Math.abs(m.target - m.pos) > 0.2 ? 1 : 0;
      m.liftSpeed += ((up - m.lift) * 420 - m.liftSpeed * 30) * dt;
      m.lift += m.liftSpeed * dt;
    }

    const still =
      !m.held &&
      Math.abs(m.target - m.pos) < 0.001 &&
      Math.abs(m.speed) < 0.01 &&
      Math.abs(m.lift) < 0.002 &&
      Math.abs(m.liftSpeed) < 0.02;

    if (still) {
      m.pos = m.target;
      m.speed = 0;
      m.lift = 0;
      m.liftSpeed = 0;
    }

    paint(nav, m.pos, m.lift);
    m.frame = still ? 0 : requestAnimationFrame(tick);
  }, []);

  const animate = useCallback(() => {
    const m = motion.current;

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      m.pos = m.target;
      if (navRef.current) paint(navRef.current, m.pos, 0);
      return;
    }

    if (m.frame) return;
    m.time = performance.now();
    m.frame = requestAnimationFrame(tick);
  }, [tick]);

  useEffect(() => {
    const m = motion.current;
    return () => {
      cancelAnimationFrame(m.frame);
      m.frame = 0;
    };
  }, []);

  useEffect(() => {
    let last = window.scrollY;

    const onScroll = () => {
      const y = window.scrollY;
      const delta = y - last;

      // En haut de page, toujours pleine, même après un saut.
      if (y <= 80) setCompact(false);
      if (Math.abs(delta) < 6) return;

      // Réduite en descendant (au-delà du haut de page),
      // pleine dès qu'on remonte — comme iOS 26.
      setCompact(delta > 0 && y > 80);
      last = y;
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Pleine taille à chaque changement de page.
  useEffect(() => {
    setCompact(false);
    if (motion.current.held) return;
    motion.current.target = Math.max(0, currentRef.current);
    animate();
  }, [pathname, animate]);

  const positionAt = (x: number) => {
    const box = navRef.current!.getBoundingClientRect();
    const raw = ((x - box.left) / box.width) * TABS.length - 0.5;
    return Math.min(TABS.length - 1, Math.max(0, raw));
  };

  const onPointerDown = (e: PointerEvent<HTMLElement>) => {
    if (press.current || e.button !== 0) return;
    press.current = { id: e.pointerId, x: e.clientX, moved: false };
    skipClick.current = false;
    motion.current.target = Math.round(positionAt(e.clientX));
    motion.current.held = true;
    animate();
  };

  const onPointerMove = (e: PointerEvent<HTMLElement>) => {
    const p = press.current;
    if (!p || p.id !== e.pointerId) return;
    if (!p.moved) {
      if (Math.abs(e.clientX - p.x) < 8) return;
      p.moved = true;
      navRef.current!.setPointerCapture(e.pointerId);
    }
    motion.current.target = positionAt(e.clientX);
  };

  const onPointerEnd = (e: PointerEvent<HTMLElement>) => {
    const p = press.current;
    if (!p || p.id !== e.pointerId) return;
    press.current = null;
    motion.current.held = false;

    /* Geste interrompu : la pilule revient à sa place. */
    if (e.type !== 'pointerup') {
      motion.current.target = Math.max(0, current);
      return;
    }

    const index = Math.round(positionAt(e.clientX));
    motion.current.target = index;

    /* Simple appui : le lien fait la navigation. */
    if (!p.moved) return;

    skipClick.current = true;
    if (index !== current) router.push(TABS[index].href);
  };

  return (
    <nav
      ref={navRef}
      className={'ios-tabbar' + (compact ? ' is-compact' : '')}
      style={{ '--tab-pos': initial } as CSSProperties}
      aria-label="Navigation principale"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onPointerLeave={(e) => {
        if (press.current && !press.current.moved) onPointerEnd(e);
      }}
      onClickCapture={(e) => {
        if (!skipClick.current) return;
        skipClick.current = false;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <span className="ios-tab-pill" aria-hidden="true" />

      {TABS.map((tab, index) => {
        const active = tab.match(pathname);

        return (
          <Link
            key={tab.href}
            href={tab.href}
            className="ios-tab"
            style={{ '--near': index === initial ? 1 : 0 } as CSSProperties}
            draggable={false}
            aria-current={active ? 'page' : undefined}
            /* Déjà dans l'onglet : la page décide (Actus revient
               à sa liste, ou en haut). */
            onClick={() => {
              if (pathname === tab.href) window.dispatchEvent(new CustomEvent('hub:tab-again'));
            }}
          >
            <span className="ios-tab-icon">{tab.icon}</span>
            <span className="ios-tab-label">{tab.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
