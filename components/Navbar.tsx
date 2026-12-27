'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

import SearchField from '@/components/SearchField';

/*
 * =========================================================
 * EN-TÊTE D'ANIME — titre, recherche, sélecteur
 *
 * Commun à À suivre, Planning et Biblio, toujours à la même
 * place, comme dans l'app iOS. Il vit dans la mise en page
 * générale : passer d'une page à l'autre ne l'efface pas.
 *
 * Pendant une recherche, les résultats prennent la place de
 * la page (attribut `data-anime-search`, voir globals.css).
 *
 * Masqué sur une fiche (/anime/<série>) : on y revient par le
 * bouton retour.
 * =========================================================
 */

interface AnimeItem {
  name: string;
  slug: string;
  image?: string;
}

const items = [
  { href: '/anime', label: 'À suivre' },
  { href: '/planning', label: 'Planning' },
  { href: '/favorites', label: 'Biblio' },
];

export default function Navbar() {
  const pathname = usePathname() || '';

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<AnimeItem[]>([]);
  const [searching, setSearching] = useState(false);

  const onSection = items.some((item) => item.href === pathname);
  const value = query.trim();
  const isSearching = onSection && value.length >= 2;

  /* Changer de page referme la recherche. */
  useEffect(() => {
    setQuery('');
  }, [pathname]);

  useEffect(() => {
    const root = document.documentElement;
    if (isSearching) root.setAttribute('data-anime-search', '');
    else root.removeAttribute('data-anime-search');
    return () => root.removeAttribute('data-anime-search');
  }, [isSearching]);

  useEffect(() => {
    if (value.length < 2) {
      setResults([]);
      setSearching(false);
      return;
    }

    const controller = new AbortController();
    setSearching(true);

    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(`/api/search?q=${encodeURIComponent(value)}`, {
          signal: controller.signal,
          cache: 'no-store',
        });
        const data = response.ok ? await response.json() : null;
        setResults(Array.isArray(data?.results) ? data.results : []);
      } catch (error) {
        /* Interrompue par une lettre de plus : la suivante est
           déjà partie, ne pas annoncer « aucun résultat ». */
        if ((error as Error).name === 'AbortError') return;
        setResults([]);
      }
      setSearching(false);
    }, 350);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [value]);

  if (!onSection) return null;

  return (
    <>
      <header className="anime-head">
        <h1 className="ios-large-title">Anime</h1>
        <SearchField value={query} onChange={setQuery} placeholder="Rechercher un anime" />
      </header>

      <nav className="ios-segmented-wrap" aria-label="Sections Anime">
        <div className="ios-segmented">
          {items.map((item) => {
            const active = item.href === pathname;

            return (
              <Link
                key={item.href}
                href={item.href}
                className={'ios-segment' + (active ? ' is-active' : '')}
                aria-current={active ? 'page' : undefined}
                onClick={() => setQuery('')}
              >
                {item.label}
              </Link>
            );
          })}
        </div>
      </nav>

      {isSearching && (
        <section className="anime-results" aria-live="polite">
          {results.length > 0 ? (
            <div className="list-card">
              {results.map((item) => (
                <Link key={item.slug} href={`/anime/${encodeURIComponent(item.slug)}`} className="anime-row">
                  <span className="art">
                    {item.image && (
                      <img
                        src={item.image}
                        alt=""
                        loading="lazy"
                        onError={(event) => {
                          event.currentTarget.style.visibility = 'hidden';
                        }}
                      />
                    )}
                  </span>
                  <span className="anime-row-text">
                    <strong>{item.name}</strong>
                  </span>
                </Link>
              ))}
            </div>
          ) : (
            <div className="ios-empty">
              {searching ? (
                <span className="loader" />
              ) : (
                <>
                  <strong>Aucun résultat</strong>
                  <p>Essaie avec moins de mots, ou le titre d’origine.</p>
                </>
              )}
            </div>
          )}
        </section>
      )}
    </>
  );
}
