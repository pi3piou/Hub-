'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';

import { ArticleCard } from '@/components/techfeed/ArticleCards';
import { fetchOneSource, loadListCache, mergeArticles } from '@/lib/techfeed/list';
import { loadHiddenSources, loadRead, loadSources } from '@/lib/techfeed/prefs';

/*
 * LA UNE — trois articles non lus des sources cochées dans
 * Actus : un en grand, deux en dessous. La liste enregistrée
 * s'affiche tout de suite, les flux la complètent ensuite.
 */

export default function FrontPage({ visit = 0 }) {
  const router = useRouter();
  const [articles, setArticles] = useState([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let active = true;

    const cached = loadListCache();
    const hidden = loadHiddenSources();
    const all = loadSources();
    const hiddenNames = new Set(all.filter((s) => hidden.includes(s.id)).map((s) => s.name));

    /* Figé à l'arrivée : un article ne change pas de place
       pendant qu'on lit la page. */
    const read = new Set(loadRead());
    const unread = (list) => list.filter((a) => !read.has(a.link) && !hiddenNames.has(a.source));

    if (cached.length > 0) {
      setArticles(unread(cached));
      setIsLoading(false);
    }

    Promise.all(
      all.filter((s) => !hidden.includes(s.id)).map((s) => fetchOneSource(s))
    ).then((results) => {
      if (!active) return;
      /* Relue maintenant : Actus a pu l'enrichir entre-temps. */
      setArticles(unread(mergeArticles(loadListCache(), results.flat())));
      setIsLoading(false);
    });

    return () => {
      active = false;
    };
  }, [visit]);

  const front = useMemo(() => articles.slice(0, 3), [articles]);

  const open = (article) => router.push('/tech?article=' + encodeURIComponent(article.link));

  return (
    <section className="front-page" aria-label="À la une">
      {front.length > 0 ? (
        <>
          <ArticleCard kind="lead" eager article={front[0]} onOpen={open} />

          {front.length > 1 && (
            <div className="news-pair">
              {front.slice(1).map((a) => (
                <ArticleCard kind="tile" eager key={a.link} article={a} onOpen={open} />
              ))}
            </div>
          )}
        </>
      ) : isLoading ? (
        <div className="skeleton-card is-lead" />
      ) : (
        <p className="ios-card-note">Aucun article non lu pour le moment.</p>
      )}

      <Link href="/tech" className="ios-link">
        Tous les articles
      </Link>
    </section>
  );
}
