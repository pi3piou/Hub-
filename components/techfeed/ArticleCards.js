'use client';

import { proxiedThumb, timeAgo } from '@/lib/techfeed/list';

/*
 * Les trois tailles d'un article : grande carte, tuile, ligne.
 * Utilisées par Actus et par l'accueil.
 */

function Thumb({ src }) {
  /* La case est TOUJOURS rendue, même sans image : sinon la
     page se décale quand une vignette arrive après coup. */
  return (
    <span className="news-thumb">
      {src && (
        <img
          src={proxiedThumb(src)}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          onError={(e) => {
            const img = e.currentTarget;

            /* Le relais n'accepte que les sites d'origine : pour
               une source ajoutée à la main, on tente l'adresse
               directe. */
            if (!img.dataset.direct) {
              img.dataset.direct = '1';
              img.src = src;
              return;
            }

            /* Image morte : masquée sans retirer le nœud, que
               React réinsérerait (la carte clignoterait). */
            img.style.visibility = 'hidden';
          }}
        />
      )}
    </span>
  );
}

export function ArticleCard({ kind, article, image, isRead, onOpen }) {
  const when = timeAgo(article.date);

  return (
    <button
      type="button"
      className={`news-${kind}` + (isRead ? ' is-read' : '')}
      data-link={article.link}
      onClick={() => onOpen(article)}
    >
      <Thumb src={article.thumbnail || image} />
      <span className="news-text">
        <span className="news-title">{article.title}</span>
        <span className="news-meta">
          {article.source}
          {when && kind !== 'tile' ? ` · ${when}` : ''}
        </span>
      </span>
    </button>
  );
}
