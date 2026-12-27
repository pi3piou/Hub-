/*
 * =========================================================
 * LISTE D'ARTICLES — partagée par l'accueil et par Actus
 *
 * Les deux pages lisent et complètent la MÊME liste
 * enregistrée : un article touché sur l'accueil est donc
 * forcément connu d'Actus, qui l'ouvre.
 * =========================================================
 */

/*
 * Le numéro de version de cette clé n'est pas décoratif : le
 * changer JETTE la liste enregistrée sur l'appareil, vignettes
 * comprises. À refaire à chaque correction de l'extraction des
 * images côté serveur, sinon les anciennes vignettes restent.
 */
const LIST_KEY = 'techfeed-list-cache-v3';
const LIST_MAX = 300;

export function loadListCache() {
  try {
    const raw = localStorage.getItem(LIST_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch (e) {
    return [];
  }
}

export function saveListCache(list) {
  try {
    localStorage.setItem(LIST_KEY, JSON.stringify(list.slice(0, LIST_MAX)));
  } catch (e) {}
}

/*
 * Ajoute les nouveautés, et met à jour la vignette d'un article
 * déjà connu quand le flux en propose une autre. Si rien n'a
 * changé, rend la liste d'origine : aucun nouveau rendu.
 */
export function mergeArticles(prev, incoming) {
  const byLink = new Map(incoming.filter((a) => a.link).map((a) => [a.link, a]));

  let touched = false;

  const updated = prev.map((a) => {
    const fresh = byLink.get(a.link);
    if (!fresh || !fresh.thumbnail || fresh.thumbnail === a.thumbnail) return a;
    touched = true;
    return { ...a, thumbnail: fresh.thumbnail };
  });

  const known = new Set(prev.map((a) => a.link));
  const added = Array.from(byLink.values()).filter((a) => !known.has(a.link));

  if (!touched && added.length === 0) return prev;

  const merged = [...added, ...updated].sort((a, b) => new Date(b.date) - new Date(a.date));

  saveListCache(merged);

  return merged;
}

export async function fetchOneSource(source, page = 1) {
  try {
    const url =
      '/api/feed?url=' + encodeURIComponent(source.url) +
      '&name=' + encodeURIComponent(source.name) +
      '&page=' + page;
    const res = await fetch(url);
    const data = await res.json();
    return data.articles || [];
  } catch (e) {
    return [];
  }
}

/*
 * Fait transiter la vignette par le proxy du Hub plutôt que de
 * la charger directement depuis le téléphone. Certains sites
 * (iPhoneAddict) répondent avec leur propre logo quand la
 * requête ne vient pas visiblement de chez eux. Seule l'adresse
 * d'affichage change ; celle du cache reste l'adresse d'origine.
 */
export function proxiedThumb(url) {
  return url ? `/api/img?u=${encodeURIComponent(url)}` : url;
}

/* « il y a 2 h », « hier »… */
export function timeAgo(date) {
  const time = new Date(date).getTime();
  if (!Number.isFinite(time)) return '';

  const minutes = Math.round((Date.now() - time) / 60000);
  if (minutes < 2) return 'à l’instant';
  if (minutes < 60) return `il y a ${minutes} min`;

  const hours = Math.round(minutes / 60);
  if (hours < 24) return `il y a ${hours} h`;

  const days = Math.round(hours / 24);
  if (days === 1) return 'hier';
  if (days < 7) return `il y a ${days} jours`;

  return new Date(time).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });
}

function dayTitle(date) {
  const day = new Date(date);
  if (Number.isNaN(day.getTime())) return 'Sans date';

  const today = new Date();
  if (day.toDateString() === today.toDateString()) return 'Aujourd’hui';

  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (day.toDateString() === yesterday.toDateString()) return 'Hier';

  const text = day.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/*
 * Compose la page comme un journal : par jour, une grande
 * carte, deux tuiles, puis cinq lignes, deux tuiles, cinq
 * lignes… toujours dans l'ordre des dates.
 */
export function composeBlocks(articles) {
  const days = [];

  for (const article of articles) {
    const title = dayTitle(article.date);
    const last = days[days.length - 1];
    if (last && last.title === title) last.items.push(article);
    else days.push({ title, items: [article] });
  }

  const blocks = [];

  for (const day of days) {
    blocks.push({ kind: 'day', key: 'jour-' + day.items[0].link, title: day.title, items: [] });

    const push = (kind, items) => blocks.push({ kind, key: kind + '-' + items[0].link, items });

    push('lead', day.items.slice(0, 1));

    let rest = day.items.slice(1);
    while (rest.length > 0) {
      if (rest.length >= 2) {
        push('pair', rest.slice(0, 2));
        rest = rest.slice(2);
      }
      if (rest.length > 0) {
        push('rows', rest.slice(0, 5));
        rest = rest.slice(5);
      }
    }
  }

  return blocks;
}
