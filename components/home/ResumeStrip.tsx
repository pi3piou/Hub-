'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';

import { ContinueItem, atNextEpisode, episodeHref, positionLabel, readHistory } from '@/lib/animeResume';

/* REPRENDRE — les dernières séries ouvertes. */

export default function ResumeStrip({ visit = 0 }: { visit?: number }) {
  const [items, setItems] = useState<ContinueItem[]>([]);

  useEffect(() => {
    setItems(readHistory().slice(0, 8).map(atNextEpisode));
  }, [visit]);

  if (items.length === 0) return null;

  return (
    <section className="resume-strip">
      <h2 className="ios-section-title">Reprendre</h2>

      <div className="resume-scroll">
        {items.map((item) => (
          <Link key={item.slug} href={episodeHref(item.slug, item.season, item.episode)}>
            <span className="art">
              {item.image && <img src={item.image} alt="" />}
              <i className="art-play" aria-hidden="true">
                ▶
              </i>
            </span>
            <strong>{item.name}</strong>
            <small>{positionLabel(item.season, item.episode, item.partLabel)}</small>
          </Link>
        ))}
      </div>
    </section>
  );
}
