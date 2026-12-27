'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';

import Dropdown, { DropdownItem } from '@/components/Dropdown';
import { readFollowedSlugs } from '@/lib/animeResume';

import {
  PlanningItem,
  formatPlanningDay,
  formatPlanningTime,
  getPlanningDayKey,
  loadPlanning,
} from '@/lib/planning';

/*
 * PLANNING — les sorties de la semaine, une carte par jour,
 * à partir d'aujourd'hui. Les jours passés tiennent en une
 * ligne qui se déplie, comme les épisodes déjà vus d'une fiche.
 */

const ONLY_KEY = 'anime_planning_followed';

export default function PlanningPage() {
  const [items, setItems] = useState<PlanningItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [followed, setFollowed] = useState<Set<string>>(new Set());
  const [onlyFollowed, setOnlyFollowed] = useState(false);
  const [showsPast, setShowsPast] = useState(false);

  useEffect(() => {
    setFollowed(new Set(readFollowedSlugs()));

    try {
      setOnlyFollowed(localStorage.getItem(ONLY_KEY) === '1');
    } catch {
      // Toutes les sorties, comme par défaut
    }

    let active = true;

    loadPlanning()
      .then((data) => {
        if (active) setItems(data);
      })
      .catch(() => {
        if (active) setError(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const choose = (only: boolean) => {
    setOnlyFollowed(only);
    try {
      localStorage.setItem(ONLY_KEY, only ? '1' : '0');
    } catch {
      // Le choix vaudra pour cette visite
    }
  };

  const days = useMemo(() => {
    const groups = new Map<string, PlanningItem[]>();

    for (const item of items) {
      if (onlyFollowed && !followed.has(item.slug)) continue;

      const key = getPlanningDayKey(item.releaseTs);
      groups.set(key, [...(groups.get(key) || []), item]);
    }

    return Array.from(groups.entries())
      .map(([key, list]) => ({ key, list: list.sort((a, b) => a.releaseTs - b.releaseTs) }))
      .sort((a, b) => (a.key < b.key ? -1 : 1));
  }, [items, onlyFollowed, followed]);

  const today = new Date().toISOString().slice(0, 10);
  const past = days.filter((day) => day.key < today);
  const coming = days.filter((day) => day.key >= today);

  const title = onlyFollowed ? 'Mes séries' : 'Toutes les sorties';

  const dayCard = ({ key, list }: { key: string; list: PlanningItem[] }) => {
    const label = formatPlanningDay(key);

    return (
      <section key={key}>
        <h2 className="ios-section-title">{label.charAt(0).toUpperCase() + label.slice(1)}</h2>

        <div className="list-card">
          {list.map((item) => (
            <Link
              key={`${item.slug}-${item.season}-${item.lang}-${item.releaseTs}`}
              href={`/anime/${encodeURIComponent(item.slug)}?season=${item.season}`}
              className={'anime-row' + (item.releaseTs * 1000 <= Date.now() ? ' is-past' : '')}
            >
              <span className="art">
                {item.image && <img src={item.image} alt="" loading="lazy" />}
              </span>
              <span className="anime-row-text">
                <strong>
                  {followed.has(item.slug) && (
                    <i role="img" aria-label="Suivie">
                      ★{' '}
                    </i>
                  )}
                  {item.title}
                </strong>
                <small>
                  {formatPlanningTime(item.releaseTs)} · {item.lang.toUpperCase()} · Saison {item.season}
                </small>
              </span>
            </Link>
          ))}
        </div>
      </section>
    );
  };

  return (
    <main className="page anime-list-page">
      <div className="dd-row">
        <Dropdown title={title} label="Sorties affichées" isActive={onlyFollowed}>
          <DropdownItem checked={!onlyFollowed} onSelect={() => choose(false)}>
            Toutes les sorties
          </DropdownItem>
          <DropdownItem checked={onlyFollowed} onSelect={() => choose(true)}>
            Mes séries
          </DropdownItem>
        </Dropdown>
      </div>

      {loading && <div className="skeleton-card is-lead" />}

      {!loading && error && (
        <div className="ios-empty">
          <strong>Planning indisponible</strong>
          <p>La source n’a pas répondu. Réessaie plus tard.</p>
        </div>
      )}

      {!loading && !error && days.length === 0 && (
        <div className="ios-empty">
          <strong>{onlyFollowed ? 'Rien cette semaine' : 'Planning vide'}</strong>
          <p>
            {onlyFollowed
              ? 'Aucune de tes séries ne sort cette semaine.'
              : 'Rien n’a été publié pour l’instant.'}
          </p>
        </div>
      )}

      {past.length > 0 && (
        <div className="list-card">
          <button
            type="button"
            className={'fold-row' + (showsPast ? ' is-open' : '')}
            aria-expanded={showsPast}
            onClick={() => setShowsPast(!showsPast)}
          >
            <span>{past.length === 1 ? '1 jour passé' : `${past.length} jours passés`}</span>
            <svg viewBox="0 0 12 8" aria-hidden="true">
              <path d="M1.5 1.5 6 6l4.5-4.5" />
            </svg>
          </button>
        </div>
      )}

      {showsPast && past.map(dayCard)}
      {coming.map(dayCard)}
    </main>
  );
}
