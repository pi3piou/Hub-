'use client';

import { proxiedThumb, timeAgo } from '@/lib/techfeed/list';

/*
 * Les trois tailles d'un article : grande carte, tuile, ligne.
 * Utilisées par Actus et par l'accueil.
 */

/*
 * `eager` : photos visibles dès l'ouverture. En chargement
 * différé, le navigateur les laisse parfois vides jusqu'au
 * premier défilement. La clé repart d'une image neuve quand
 * l'adresse change (sinon un échec passé la garde masquée).
 */
function Thumb({ src, eager }) {
  /* La case est TOUJOURS rendue, même sans image : sinon la
     page se décale quand une vignette arrive après coup. */
  return (
    <span className="news-thumb">
      {src && (
        <img
          key={src}
          loading={eager ? 'eager' : 'lazy'}
          src={proxiedThumb(src)}
          alt=""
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

export function ArticleCard({ kind, article, image, isRead, eager, onOpen }) {
  const when = timeAgo(article.date);

  return (
    <button
      type="button"
      className={`news-${kind}` + (isRead ? ' is-read' : '')}
      data-link={article.link}
      onClick={() => onOpen(article)}
    >
      <Thumb src={article.thumbnail || image} eager={eager} />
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
