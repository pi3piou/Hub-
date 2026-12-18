'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

/*
 * =========================================================
 * SOUS-NAVIGATION D'ANIME — sélecteur en haut de page
 *
 * Comme dans l'app iOS : Catalogue / Planning / Biblio est un
 * sélecteur segmenté DANS l'onglet Anime, pas une seconde
 * barre d'onglets en bas (deux barres empilées étaient
 * illisibles). La navigation principale est `TabBar.tsx`, et
 * le thème se règle dans Réglages.
 *
 * Masqué sur une fiche (/anime/<série>) : on y revient par le
 * bouton retour.
 * =========================================================
 */

const items = [
  { href: '/anime', label: 'Catalogue' },
  { href: '/planning', label: 'Planning' },
  { href: '/favorites', label: 'Biblio' },
];

export default function Navbar() {
  const pathname = usePathname() || '';

  const onSection = pathname === '/anime' || pathname.startsWith('/planning') || pathname.startsWith('/favorites');

  if (!onSection) return null;

  return (
    <nav className="ios-segmented-wrap" aria-label="Sections Anime">
      <div className="ios-segmented">
        {items.map((item) => {
          const active = item.href === '/anime' ? pathname === '/anime' : pathname.startsWith(item.href);

          return (
            <Link
              key={item.href}
              href={item.href}
              className={'ios-segment' + (active ? ' is-active' : '')}
              aria-current={active ? 'page' : undefined}
            >
              {item.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
