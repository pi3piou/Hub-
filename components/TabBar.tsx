'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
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
 * se soulève et grossit l'icône comme une loupe ; on peut
 * aussi la faire glisser et relâcher sur l'onglet voulu.
 * Un simple appui marche comme avant.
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

export default function TabBar() {
  const pathname = usePathname() || '/';
  const router = useRouter();
  const navRef = useRef<HTMLElement | null>(null);
  const press = useRef<{ id: number; x: number; moved: boolean } | null>(null);
  const skipClick = useRef(false);

  /* Position de la pilule : sous le doigt, sinon sur l'onglet
     choisi (sans attendre la page), sinon sur la page ouverte. */
  const [finger, setFinger] = useState<number | null>(null);
  const [chosen, setChosen] = useState<number | null>(null);
  const [lifted, setLifted] = useState(false);
  const [gliding, setGliding] = useState(false);

  const current = TABS.findIndex((tab) => tab.match(pathname));
  const position = finger ?? chosen ?? current;
  const [compact, setCompact] = useState(false);

  useEffect(() => {
    let last = window.scrollY;

    const onScroll = () => {
      const y = window.scrollY;
      const delta = y - last;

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
    setChosen(null);
  }, [pathname]);

  /* La loupe reste visible le temps du trajet, puis se repose. */
  useEffect(() => {
    if (finger !== null || !gliding) return;
    const rest = setTimeout(() => setLifted(false), 240);
    const end = setTimeout(() => setGliding(false), 700);
    return () => {
      clearTimeout(rest);
      clearTimeout(end);
    };
  }, [finger, gliding, chosen]);

  const positionAt = (x: number) => {
    const box = navRef.current!.getBoundingClientRect();
    const raw = ((x - box.left) / box.width) * TABS.length - 0.5;
    return Math.min(TABS.length - 1, Math.max(0, raw));
  };

  const onPointerDown = (e: PointerEvent<HTMLElement>) => {
    if (press.current || e.button !== 0) return;
    press.current = { id: e.pointerId, x: e.clientX, moved: false };
    skipClick.current = false;
    setFinger(Math.round(positionAt(e.clientX)));
    setLifted(true);
    setGliding(true);
  };

  const onPointerMove = (e: PointerEvent<HTMLElement>) => {
    const p = press.current;
    if (!p || p.id !== e.pointerId) return;
    if (!p.moved) {
      if (Math.abs(e.clientX - p.x) < 8) return;
      p.moved = true;
      navRef.current!.setPointerCapture(e.pointerId);
    }
    setFinger(positionAt(e.clientX));
  };

  const onPointerEnd = (e: PointerEvent<HTMLElement>) => {
    const p = press.current;
    if (!p || p.id !== e.pointerId) return;
    press.current = null;
    setFinger(null);

    if (e.type !== 'pointerup') return;

    const index = Math.round(positionAt(e.clientX));

    /* Simple appui : le lien fait la navigation. */
    if (!p.moved) {
      if (index !== current) setChosen(index);
      return;
    }

    skipClick.current = true;
    if (index !== current) {
      setChosen(index);
      router.push(TABS[index].href);
    }
  };

  const content = (tab: Tab) => (
    <>
      <span className="ios-tab-icon">{tab.icon}</span>
      <span className="ios-tab-label">{tab.label}</span>
    </>
  );

  return (
    <nav
      ref={navRef}
      className={
        'ios-tabbar' +
        (compact ? ' is-compact' : '') +
        (lifted ? ' is-lifted' : '') +
        (gliding ? ' is-gliding' : '') +
        (finger !== null && !Number.isInteger(finger) ? ' is-dragging' : '')
      }
      style={{ '--tab-pos': Math.max(0, position) } as CSSProperties}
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
      {TABS.map((tab) => {
        const active = tab.match(pathname);

        return (
          <Link
            key={tab.href}
            href={tab.href}
            className="ios-tab"
            draggable={false}
            aria-current={active ? 'page' : undefined}
            /* Déjà dans l'onglet : la page décide (Actus revient
               à sa liste, ou en haut). */
            onClick={() => {
              if (pathname === tab.href) window.dispatchEvent(new CustomEvent('hub:tab-again'));
            }}
          >
            {content(tab)}
          </Link>
        );
      })}

      {/* La pilule porte sa propre copie des onglets, calée sur
          ceux du dessous : c'est elle qui grossit. */}
      {position >= 0 && (
        <span className="ios-tab-lens" aria-hidden="true">
          <span className="ios-tab-lens-row">
            {TABS.map((tab) => (
              <span key={tab.href} className="ios-tab">
                {content(tab)}
              </span>
            ))}
          </span>
        </span>
      )}
    </nav>
  );
}
