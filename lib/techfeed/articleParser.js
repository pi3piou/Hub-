/*
 * =========================================================
 * ARTICLE → BLOCS
 *
 * Même découpage que l'app iOS (ArticleBlocks.swift) : le HTML
 * simplifié de /api/article devient une liste de blocs
 * (paragraphe, intertitre, photo, légende, citation, vidéo,
 * tweet, bon plan), et les restes d'interface du site
 * d'origine sont retirés. Une correction faite ici est à
 * reporter dans l'app, et inversement.
 * =========================================================
 */

const JUNK = [
  'j’accepte tout', "j'accepte tout", 'accepter et fermer', 'traceurs déposés',
  'politique cookies', 'politique de cookies', 'retirer votre consentement',
  'vos choix en matière de cookies', 'ce contenu est bloqué',
  'abonnez-vous à notre newsletter', 'inscrivez-vous à notre newsletter',
  'téléchargez notre application', 'suivez-nous sur', 'rejoignez-nous sur',
  'résumé par ia', 'nous générons pour vous un résumé',
  'recevez tous les soirs un résumé', 'le récap’ de numerama',
];

/* Encarts de fin d'article : rien d'utile après. */
const STOP = [
  'vous avez lu 0 article', 'articles sur numerama ce mois',
  'zéro publicité, fonctions avancées', 'découvrez les nombreux avantages',
  "tout le monde n'a pas les moyens", 'tout le monde n’a pas les moyens',
  'soutenez la rédaction', 'soutenez notre journalisme', 'abonnez-vous pour lire',
  'pour lire la suite', 'les abonnés numerama+ offrent',
  'produits en rapport sur notre comparateur',
];

const DEBRIS = [
  'Ne plus voir cette pub', 'Lire l’article complet', "Lire l'article complet",
  'Lire la suite', 'Partager sur Facebook', 'Partager sur X',
];

/* Débuts de phrase : là où finit un crédit photo et où
   reprend le texte. */
const STARTERS = new Set([
  'Le', 'La', 'Les', 'L’', "L'", 'Un', 'Une', 'Des', 'De', 'Du', 'D’', 'Au', 'Aux', 'À',
  'Dans', 'Depuis', 'Pour', 'Avec', 'Sur', 'En', 'Et', 'Mais', 'Ce', 'Cette', 'Ces', 'Cet',
  'Il', 'Elle', 'Ils', 'Elles', 'On', 'Nous', 'Vous', 'Surtout', 'Dernier', 'Dernière',
  'Enfin', 'Quand', 'Reste', 'Au-delà', 'Après', 'Avant', 'Si', 'Selon', 'Pourtant', 'Car',
  'Alors', 'Puis', 'Côté', 'Entre', 'Comme', 'C’est', 'Chez', 'Son', 'Sa', 'Ses', 'Leur',
  'Leurs', 'Toutefois', 'Ainsi', 'Or', 'Plus', 'Moins', 'Mieux', 'Aujourd’hui', 'Hier',
  'Demain', 'Cependant', 'Néanmoins', 'Bref', 'Évidemment', 'Problème', 'Résultat',
]);

/* Un <textarea> décode les entités sans jamais exécuter ni
   charger ce qu'on lui donne. */
export function decodeEntities(text) {
  const raw = String(text || '');
  if (!raw.includes('&')) return raw;
  const box = document.createElement('textarea');
  box.innerHTML = raw;
  return box.value;
}

function normalize(text) {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}]/gu, '');
}

function clean(html) {
  let text = decodeEntities(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

  const zen = text.indexOf('Lecture Zen');
  if (zen >= 0) text = text.slice(zen + 'Lecture Zen'.length).trim();

  for (const debris of DEBRIS) text = text.split(debris).join('');
  text = text.trim();

  const lower = text.toLowerCase();
  return JUNK.some((m) => lower.includes(m)) ? '' : text;
}

/* « photo-1024x576.jpg?resize=… » est « photo.jpg ». */
export function imageKey(url) {
  return String(url || '').split(/[?#]/)[0].replace(/-\d{2,4}x\d{2,4}(?=\.\w+$)/, '');
}

function webURL(raw) {
  const url = decodeEntities(raw).trim();
  return /^https?:\/\//i.test(url) ? url : null;
}

function wordCount(text) {
  return text.split(/\s+/).filter(Boolean).length;
}

function splitCredit(text) {
  const tokens = text.trim().split(' ').filter(Boolean);
  for (let i = 1; i < tokens.length; i++) {
    const token = tokens[i];
    const head = token.includes('’') ? token.split('’')[0] + '’' : token;
    if (STARTERS.has(token) || STARTERS.has(head) || STARTERS.has(token.replace(/^\p{P}+|\p{P}+$/gu, ''))) {
      return [tokens.slice(0, i).join(' '), tokens.slice(i).join(' ')];
    }
  }
  return [text.trim(), ''];
}

/* « 899 € 1 569 € -42 % » → prix, ancien prix, remise. */
function parsePrices(tokens) {
  let i = 0;

  const price = () => {
    const start = i;
    if (!/^\d{1,3}(,\d{1,2})?$/.test(tokens[i] || '')) return null;
    let digits = tokens[i++];
    if (!digits.includes(',') && /^\d{3}(,\d{1,2})?$/.test(tokens[i] || '')) digits += tokens[i++];
    if (tokens[i] !== '€') {
      i = start;
      return null;
    }
    i++;
    return { value: parseFloat(digits.replace(',', '.')), text: tokens.slice(start, i).join(' ') };
  };

  const now = price();
  if (!now) return null;
  const old = price();

  let discount = null;
  if ((tokens[i] || '').startsWith('-')) {
    discount = parseFloat(tokens[i].replace(/[-%]/g, ''));
    i++;
    if (tokens[i] === '%') i++;
  }

  return i === tokens.length ? { now, old, discount } : null;
}

/* « Nom Prix € [Ancien €] [-NN %] Voir l’offre [CODE] Texte ».
   « AirPods Pro 3 188 € » est ambigu : on garde la première
   coupure cohérente. */
function parseDeal(text) {
  const cta = text.search(/Voir l[’']offre/);
  if (cta < 0) return null;

  const head = text.slice(0, cta).split(' ').filter(Boolean);
  const tail = text.slice(cta + 'Voir l’offre'.length).split(' ').filter(Boolean);

  let code = null;
  if (/^(?=.*\d)(?=.*[A-Z])[A-Z0-9]{5,}$/.test(tail[0] || '')) code = tail.shift();

  if (head.length < 3) return null;

  for (let end = 1; end < head.length; end++) {
    const p = parsePrices(head.slice(end));
    if (!p) continue;
    if (p.old && p.now.value >= p.old.value) continue;
    if (p.old && p.discount !== null && Math.abs((1 - p.now.value / p.old.value) * 100 - p.discount) > 3) continue;

    return {
      deal: {
        type: 'deal',
        name: head.slice(0, end).join(' '),
        price: p.now.text,
        oldPrice: p.old ? p.old.text : null,
        discount: p.discount !== null ? `-${p.discount} %` : null,
        code,
      },
      rest: tail.join(' '),
    };
  }
  return null;
}

function splitParagraph(text) {
  const lower = text.toLowerCase();
  if (/découvrir l[’']offre$/.test(lower)) return [];
  if (lower.startsWith('sommaire ') || lower.includes('toutes les catégories')) return [];

  const found = parseDeal(text);
  if (found) {
    return found.rest.length > 30 ? [found.deal, { type: 'p', text: found.rest }] : [found.deal];
  }

  const marker = text.indexOf('// Source :');
  if (marker >= 0) {
    const legend = text.slice(0, marker).trim();
    const [credit, body] = splitCredit(text.slice(marker + '// Source :'.length));
    const pieces = [];
    if (legend) pieces.push({ type: 'caption', text: credit ? `${legend} · ${credit}` : legend });
    if (body.length > 30) pieces.push({ type: 'p', text: body });
    return pieces;
  }

  return [{ type: 'p', text }];
}

/* Numerama glisse un lien et l'intertitre suivant DANS le
   paragraphe : on remet l'intertitre à sa place. */
function hoistHeadings(blocks) {
  const headings = blocks.filter((b) => b.type === 'h').map((b) => b.text);
  if (headings.length === 0) return blocks;

  const out = [];
  const seen = new Set();
  const addHeading = (text) => {
    if (seen.has(text)) return;
    seen.add(text);
    out.push({ type: 'h', text });
  };

  for (const block of blocks) {
    if (block.type === 'h') {
      addHeading(block.text);
      continue;
    }
    if (block.type !== 'p') {
      out.push(block);
      continue;
    }

    const heading = headings.find((h) => {
      if (h.length < 20 || block.text.length <= h.length + 10) return false;
      const at = block.text.indexOf(h);
      return at >= 0 && /^\p{Lu}/u.test(block.text.slice(at + h.length).trim());
    });

    if (!heading) {
      out.push(block);
      continue;
    }

    const at = block.text.indexOf(heading);
    const before = block.text.slice(0, at).trim();
    const after = block.text.slice(at + heading.length).trim();
    if (before.length > 160) out.push({ type: 'p', text: before });
    addHeading(heading);
    if (after.length > 30) out.push({ type: 'p', text: after });
  }
  return out;
}

function overlaps(a, b) {
  if (a.length <= 40 || b.length <= 40) return a === b;
  return a.startsWith(b.slice(0, 60)) || b.startsWith(a.slice(0, 60));
}

export function parseArticle(html, title) {
  const re =
    /<(h[1-6]|p|blockquote|figcaption)\b[^>]*>([\s\S]*?)<\/\1>|<img\b[^>]*?src=["']([^"']+)["'][^>]*>|<(?:iframe|video)\b[^>]*?src=["']([^"']+)["'][^>]*>/gi;

  const titleKey = normalize(decodeEntities(title));
  const seenText = new Set();
  const seenImages = new Set();

  let blocks = [];
  let words = 0;
  let m;

  while ((m = re.exec(html || ''))) {
    if (m[3]) {
      const url = webURL(m[3]);
      const key = url && imageKey(url);
      /* « /icon/ » : petits logos (plateformes JustWatch), pas des photos. */
      if (!url || url.includes('/icon/') || seenImages.has(key)) continue;
      seenImages.add(key);
      blocks.push({ type: 'img', url });
      continue;
    }

    if (m[4]) {
      const url = webURL(m[4]);
      if (url) blocks.push({ type: 'video', url });
      continue;
    }

    const tag = m[1].toLowerCase();
    const tweetMatch = tag === 'blockquote' && m[0].match(/data-tweet="([^"]+)"/);
    const tweet = tweetMatch ? webURL(tweetMatch[1]) : null;
    const text = clean(tweet ? m[2].replace(/<a [^>]*>Voir sur X<\/a>/, '') : m[2]);
    if (!text) continue;

    const lower = text.toLowerCase();
    if (STOP.some((s) => lower.includes(s))) break;

    const key = normalize(text);
    if (seenText.has(key)) continue;
    seenText.add(key);

    if (tag === 'figcaption') {
      const legend = text.split(/\/\/ source :/i).map((s) => s.trim()).filter(Boolean).join(' · ');
      blocks.push({ type: 'caption', text: legend });
    } else if (tag[0] === 'h') {
      if (key !== titleKey) blocks.push({ type: 'h', text });
    } else if (tag === 'blockquote') {
      blocks.push(tweet ? { type: 'tweet', text, url: tweet } : { type: 'quote', text });
      words += wordCount(text);
    } else {
      if (text.startsWith('• ')) {
        /* Puce : « data-dot » marque un point ajouté par le serveur. */
        const item = text.slice(2);
        const added = /^<p data-dot/i.test(m[0]);
        blocks.push({ type: 'li', text: added ? item.replace(/\.$/, '') : item });
        words += wordCount(item);
        continue;
      }
      if (text.length <= 30 && !text.endsWith('.')) continue;
      if (blocks.some((b) => b.type === 'quote' && overlaps(normalize(b.text), key))) continue;
      for (const piece of splitParagraph(text)) {
        blocks.push(piece);
        if (piece.type === 'p') words += wordCount(piece.text);
        if (piece.type === 'deal') seenText.add(normalize(piece.name));
      }
    }
  }

  /* Bons plans : noms de marchands balisés en intertitres. */
  if (blocks.some((b) => b.type === 'deal')) {
    blocks = blocks.filter((b) => b.type !== 'h' || b.text.includes(' '));
  }

  blocks = hoistHeadings(blocks);
  while (blocks.length > 0 && blocks[blocks.length - 1].type === 'h') blocks.pop();

  /* L'article s'ouvre toujours sur du texte : une photo de
     couverture passe sous le premier paragraphe. */
  let lead = 0;
  while (blocks[lead] && (blocks[lead].type === 'img' || blocks[lead].type === 'caption')) lead++;
  if (lead > 0 && blocks[lead]?.type === 'p') blocks.unshift(blocks.splice(lead, 1)[0]);

  /* « 4 000 € » ne se coupe pas en fin de ligne. */
  for (const block of blocks) {
    if (block.text) block.text = block.text.replace(/(\d) (?=\d{3}(?!\d)|[€%])/g, '$1\u00a0');
  }

  return { blocks, minutes: Math.max(1, Math.round(words / 230)) };
}

export function youTubeID(url) {
  const m = String(url).match(
    /(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:embed\/|shorts\/|live\/|v\/|watch\?(?:.*&)?v=))([\w-]{11})(?![\w-])/
  );
  return m && m[1] !== 'videoseries' ? m[1] : null;
}
