'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

import ProfileCard from '@/components/ProfileCard';
import VersionCard from '@/components/VersionCard';
import { FONT_SIZES, loadFontSize, saveFontSize } from '@/lib/techfeed/prefs';

/*
 * =========================================================
 * RÉGLAGES — comme l'écran Réglages de l'app iOS
 *
 * Ce que le menu « hamburger » proposait (thème, sources des
 * actus) est regroupé ici, accessible par la roue dentée de
 * l'accueil, avec le profil de synchronisation.
 * =========================================================
 */

const THEME_KEY = 'anime_theme';

type Theme = 'auto' | 'light' | 'dark';

const THEMES: { id: Theme; label: string }[] = [
  { id: 'auto', label: 'Auto' },
  { id: 'light', label: 'Clair' },
  { id: 'dark', label: 'Sombre' },
];

function applyTheme(theme: Theme) {
  const resolved =
    theme === 'auto'
      ? window.matchMedia('(prefers-color-scheme: light)').matches
        ? 'light'
        : 'dark'
      : theme;

  document.documentElement.setAttribute('data-theme', resolved);
}

export default function SettingsPage() {
  const router = useRouter();
  const [theme, setTheme] = useState<Theme>('dark');

  const [fontSize, setFontSize] = useState('medium');

  useEffect(() => {
    setFontSize(loadFontSize());

    try {
      const stored = localStorage.getItem(THEME_KEY);
      if (stored === 'auto' || stored === 'light' || stored === 'dark') setTheme(stored);
    } catch {
      // localStorage indisponible
    }
  }, []);

  const choose = (next: Theme) => {
    setTheme(next);
    applyTheme(next);
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      // localStorage indisponible
    }
  };

  const openSources = () => {
    router.push('/tech');
    window.setTimeout(() => {
      window.dispatchEvent(new CustomEvent('techfeed:open-drawer'));
    }, 260);
  };

  return (
    <main className="page ios-page">
      <header className="ios-nav">
        <Link href="/" className="ios-back" aria-label="Retour à l’accueil">
          ‹ Accueil
        </Link>
        <h1 className="ios-large-title">Réglages</h1>
      </header>

      <section className="ios-group">
        <h2 className="ios-group-title">Apparence</h2>
        <div className="ios-card">
          <div className="ios-row">
            <span>Thème</span>
            <div className="ios-mini-segmented" role="radiogroup" aria-label="Thème">
              {THEMES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="radio"
                  aria-checked={theme === t.id}
                  className={theme === t.id ? 'is-active' : ''}
                  onClick={() => choose(t.id)}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="ios-group">
        <h2 className="ios-group-title">Actus</h2>
        <div className="ios-card">
          <button type="button" className="ios-row is-button" onClick={openSources}>
            <span>Gérer les sources</span>
            <span className="ios-chevron">›</span>
          </button>
          <div className="ios-row">
            <span>Texte</span>
            <div className="ios-mini-segmented" role="radiogroup" aria-label="Taille du texte des articles">
              {FONT_SIZES.map((size) => (
                <button
                  key={size.id}
                  type="button"
                  role="radio"
                  aria-checked={fontSize === size.id}
                  className={fontSize === size.id ? 'is-active' : ''}
                  onClick={() => {
                    setFontSize(size.id);
                    saveFontSize(size.id);
                  }}
                >
                  {size.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="ios-group">
        <ProfileCard />
      </section>

      <VersionCard />
    </main>
  );
}
