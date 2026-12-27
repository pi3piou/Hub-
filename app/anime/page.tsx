'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';

import {
  ResumeItem,
  episodeHref,
  positionLabel,
  readFollowedSlugs,
  readHistory,
  resolveResume,
} from '@/lib/animeResume';

import {
  PlanningItem,
  formatPlanningDay,
  formatPlanningTime,
  getPlanningDayKey,
  loadPlanning,
} from '@/lib/planning';

/*
 * =========================================================
 * À SUIVRE — les séries en cours et la prochaine sortie
 *
 * Même mise en page qu'Actus : une ligne d'information, une
 * grande carte (la série ouverte en dernier), puis des tuiles
 * deux par deux. La dernière, si elle reste seule, est une
 * ligne. Le titre, la recherche et le sélecteur sont dans
 * `components/Navbar.tsx`.
 * =========================================================
 */

interface NextRelease {
  item: PlanningItem;
  isFollowed: boolean;
}

/* La prochaine sortie d'une série suivie ; à défaut, la
   prochaine du planning — l'icône dit laquelle des deux. */
function findNext(planning: PlanningItem[]): NextRelease | null {
  const followed = new Set(readFollowedSlugs());

  const upcoming = planning
    .filter((item) => item.releaseTs * 1000 > Date.now())
    .sort((a, b) => a.releaseTs - b.releaseTs);

  const mine = upcoming.find((item) => followed.has(item.slug));

  if (mine) return { item: mine, isFollowed: true };

  return upcoming[0] ? { item: upcoming[0], isFollowed: false } : null;
}

function whenLabel(ts: number) {
  const day = formatPlanningDay(getPlanningDayKey(ts));

  return `${day.charAt(0).toLowerCase()}${day.slice(1)} à ${formatPlanningTime(ts)}`;
}

function ResumeCard({ kind, item }: { kind: 'lead' | 'tile' | 'row'; item: ResumeItem }) {
  const ratio = item.totalCount > 0 ? Math.min(1, item.watchedCount / item.totalCount) : 0;

  const position = item.isNextSeason
    ? `${item.targetSeason < 900 ? `Saison ${item.targetSeason}` : 'Suite'}, nouvelle`
    : positionLabel(item.targetSeason, item.targetEpisode, item.partLabel);

  const count =
    kind !== 'tile' && item.watchedCount > 0 && item.totalCount > 0
      ? ` · ${item.watchedCount} sur ${item.totalCount} vus`
      : '';

  return (
    <Link
      href={episodeHref(item.slug, item.targetSeason, item.targetEpisode)}
      className={`resume-${kind}`}
    >
      <span className="art">
        {item.image && <img src={item.image} alt="" loading={kind === 'row' ? 'lazy' : 'eager'} />}
        {ratio > 0 && (
          <i className="art-progress">
            <b style={{ width: `${ratio * 100}%` }} />
          </i>
        )}
      </span>
      <span className="resume-text">
        <strong>{item.name}</strong>
        <small>
          {position}
          {count}
        </small>
      </span>
    </Link>
  );
}

export default function FollowPage() {
  const [resume, setResume] = useState<ResumeItem[]>([]);
  const [next, setNext] = useState<NextRelease | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;

    (async () => {
      const planning = await loadPlanning().catch(() => [] as PlanningItem[]);

      const resolved = await Promise.all(
        readHistory()
          .slice(0, 12)
          .map((item) => resolveResume(item, planning).catch(() => null))
      );

      if (!active) return;

      setResume(resolved.filter((item): item is ResumeItem => item !== null));
      setNext(findNext(planning));
      setReady(true);
    })();

    return () => {
      active = false;
    };
  }, []);

  const [lead, ...rest] = resume;
  const paired = rest.length - (rest.length % 2);

  return (
    <main className="page anime-list-page">
      {!ready && (
        <>
          <div className="skeleton-card is-line" />
          <div className="skeleton-card is-lead" />
        </>
      )}

      {next && (
        <Link
          href={`/anime/${encodeURIComponent(next.item.slug)}?season=${next.item.season}`}
          className="next-release"
        >
          <span className="next-icon" aria-hidden="true">
            {next.isFollowed ? (
              '★'
            ) : (
              <svg viewBox="0 0 24 24">
                <rect x="4" y="5.5" width="16" height="14.5" rx="3" />
                <path d="M4 10.5h16M8.5 3v4M15.5 3v4" />
              </svg>
            )}
          </span>
          <span>
            <strong>{next.item.title}</strong>
            <small>Prochaine sortie · {whenLabel(next.item.releaseTs)}</small>
          </span>
          <span className="ios-chevron">›</span>
        </Link>
      )}

      {lead && (
        <>
          <h2 className="ios-section-title">Continuer la lecture</h2>

          <div className="resume-feed">
            <ResumeCard kind="lead" item={lead} />

            {paired > 0 && (
              <div className="resume-grid">
                {rest.slice(0, paired).map((item) => (
                  <ResumeCard kind="tile" key={item.slug} item={item} />
                ))}
              </div>
            )}

            {rest.length > paired && <ResumeCard kind="row" item={rest[paired]} />}
          </div>
        </>
      )}

      {ready && !lead && (
        <div className="ios-empty">
          <strong>Rien en cours</strong>
          <p>Cherche un anime ci-dessus : dès que tu lances un épisode, tu le retrouves ici.</p>
        </div>
      )}
    </main>
  );
}
