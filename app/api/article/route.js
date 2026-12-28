export const dynamic = 'force-dynamic';

export const runtime = 'nodejs';

/* `fromCharCode` coupait les émojis en deux. */
function codePoint(code) {
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
}

function decodeEntities(str) {
  const entities = {
    '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"',
    '&#8217;': '’', '&#8216;': '‘', '&#8220;': '“', '&#8221;': '”',
    '&#8211;': '–', '&#8212;': '—', '&#039;': "'", '&apos;': "'",
    '&nbsp;': ' ', '&hellip;': '…',
  };
  return str
    .replace(/&#(\d+);/g, (_, code) => codePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => codePoint(parseInt(code, 16)))
    .replace(/&\w+;/g, (m) => entities[m] || m);
}

function stripTags(str) {
  return decodeEntities(str.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim());
}

function resolveUrl(src, baseUrl) {
  if (!src) return null;
  if (/^data:/i.test(src)) return null;
  try {
    return new URL(src, baseUrl).toString();
  } catch (e) {
    return null;
  }
}

const STOP_MARKERS = [
  'signaler une erreur', 'signaler cette erreur', 'cliquez ici pour annuler',
  'laisser un commentaire', 'votre adresse e-mail', 'quelques règles à respecter',
  'partager cet article', 'articles similaires', 'à lire aussi', 'articles liés',
];

function isStopText(text) {
  const lower = text.toLowerCase();
  return STOP_MARKERS.some((m) => lower.includes(m));
}

function cutBeforeComments(html) {
  const markers = [
    /<div[^>]+id=["']comments?["']/i,
    /<div[^>]+class=["'][^"']*comment/i,
    /<section[^>]+id=["']comments?["']/i,
    /<div[^>]+id=["']respond["']/i,
    /<ol[^>]+class=["'][^"']*comment-list/i,
    /<div[^>]+class=["'][^"']*relatives/i,
    /<section[^>]+class=["'][^"']*sidebarPost/i,
    /<div[^>]+class=["'][^"']*(related|similar|suggest)/i,
  ];
  let cutIndex = html.length;
  for (const re of markers) {
    const m = html.match(re);
    if (m && m.index < cutIndex) cutIndex = m.index;
  }
  return html.slice(0, cutIndex);
}

function isJunkImage(fullTag, src) {
  const s = src.toLowerCase();
  const tag = fullTag.toLowerCase();

  if (/\/(blank|spacer|transparent)\.(gif|png)/.test(s)) return true;

  // Encarts du site : suggestions de produits, promo de l'app, vignettes d'autres articles.
  if (/kgps__|article-thumbnail-/.test(tag) || /\/premium\//.test(s)) return true;

  /*
   * `wp-image-123` : image insérée à la main par le rédacteur,
   * donc toujours du contenu. Sans cette exception, une photo
   * nommée « Ikea-Magasin-Logo » passait pour un logo du site
   * et disparaissait de l'article.
   */
  const editorial = /wp-image-\d+/.test(tag) && !/\.svg(\?|$)/.test(s);
  const minSize = editorial ? 60 : 150;
  if (/\/appstore\//.test(s)) return true;

  const nameJunk = [
    'avatar', 'gravatar', 'sprite', 'pixel.gif', '1x1',
    'favicon', 'cropped-', 'placeholder', 'default-', 'share-', 'social-',
    'badge', 'banner-ad', '-ad-', 'author-', 'profile-', 'redacteurs',
  ];
  if (!editorial && nameJunk.some((j) => s.includes(j))) return true;

  const fileName = s.split('/').pop() || s;
  const wordJunk = [/(^|[\/_.-])icons?([._-]|$)/, /(^|[\/_.-])logos?([._-]|$)/];
  if (!editorial && wordJunk.some((re) => re.test(fileName))) return true;

  const widthMatch = tag.match(/\swidth=["']?(\d+)/);
  const heightMatch = tag.match(/\sheight=["']?(\d+)/);
  if (widthMatch && parseInt(widthMatch[1]) < minSize) return true;
  if (heightMatch && parseInt(heightMatch[1]) < minSize) return true;
  // Vignettes « à lire aussi » : 192, 310 ou 350 px de large.
  if (!editorial && widthMatch && parseInt(widthMatch[1]) <= 350) return true;

  return false;
}

const NAV_JUNK = [
  'identifiant ou e-mail', 'mot de passe', 'créer un compte', 'se connecter',
  'confirmer le mot de passe', 'combien font', 'sauvegarder mon pseudo',
  'télécharger iaddict', 'auto connexion',
];

function isNavJunk(text) {
  const lower = text.toLowerCase();
  return NAV_JUNK.some((m) => lower.includes(m));
}

function isConsentBlock(text) {
  const lower = text.toLowerCase();
  const exact = [
    'ce contenu est bloqué car vous',
    'pour pouvoir le visualiser, vous devez accepter',
    "en cliquant sur « j'accepte tout »",
    'vous gardez la possibilité de retirer votre consentement',
    'nous vous invitons à prendre connaissance de notre politique cookies',
  ];
  return exact.some((phrase) => lower.includes(phrase));
}

/* Lecteurs vidéo reconnus dans les <iframe>. */
const VIDEO_HOSTS = /(^|\.)(youtube\.com|youtube-nocookie\.com|youtu\.be|vimeo\.com|dailymotion\.com|dai\.ly|twitch\.tv|tiktok\.com|streamable\.com)$/i;

/*
 * Adresse d'un <iframe> ou d'un <video>. Beaucoup de sites
 * mettent « about:blank » dans `src` et la vraie adresse dans
 * un attribut `data-…` (chargement différé, bandeau cookies).
 */
function mediaSrc(tag, baseUrl) {
  const attrRe = /\s(?:data-[\w-]*src|src)=(?:"([^"]+)"|'([^']+)')/gi;
  let m;
  while ((m = attrRe.exec(tag))) {
    const raw = decodeEntities(m[1] || m[2]).trim();
    if (!raw || /^(about|data|javascript):/i.test(raw)) continue;
    const abs = resolveUrl(raw, baseUrl);
    if (abs && /^https?:/.test(abs)) return abs;
  }
  return null;
}

function attr(value) {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

/* Listes qui servent à naviguer sur le site, pas à lire. */
const NAV_LIST = /menu|nav|breadcrumb|share|social|tags?\b|related|toc|sommaire|summary__|pagination|author|comment|meta|footer|slider|carousel/i;

/*
 * Listes à puces de l'article. Chaque puce devient un paragraphe
 * « • texte » : l'app et le site l'affichent sans rien changer.
 * Une liste faite surtout de liens est un menu ou un « à lire
 * aussi » : on la laisse de côté.
 */
function findLists(html) {
  const lists = [];
  const listRe = /<(ul|ol)\b([^>]*)>([\s\S]*?)<\/\1>/gi;
  let m;
  while ((m = listRe.exec(html))) {
    if (NAV_LIST.test(m[2])) continue;
    const inner = m[3];
    const bodyAt = m.index + m[0].indexOf('>') + 1;
    const items = [];
    for (const li of inner.matchAll(/<li\b[^>]*>([\s\S]*?)(?=<\/li>|<li\b|<ul\b|<ol\b|$)/gi)) {
      let text = stripTags(li[1].replace(/<br\s*\/?>/gi, ' '));
      if (text.length < 3 || isStopText(text) || isNavJunk(text) || isConsentBlock(text)) continue;
      // Encart de prix d'un comparateur.
      if (/voir l['’]offre|meilleur prix/i.test(text)) continue;
      // Les apps d'avant la 2.2 écartent les textes courts sans point
      // final : `data-dot` signale aux suivantes un point à retirer.
      const dot = text.length <= 30 && !text.endsWith('.');
      if (dot) text += '.';
      items.push({ idx: bodyAt + li.index, text: `• ${text}`, dot });
    }
    if (items.length === 0) continue;

    const total = stripTags(inner).length;
    let linked = 0;
    for (const a of inner.matchAll(/<(a|button)\b[^>]*>([\s\S]*?)<\/\1>/gi)) linked += stripTags(a[2]).length;
    if (linked > total * 0.6) continue;

    lists.push({ idx: m.index, end: m.index + m[0].length, items });
  }
  return lists;
}

function buildContent(html, baseUrl) {
  let m;

  /*
   * Citations et tweets d'abord : leurs <p> internes ne
   * doivent pas ressortir une seconde fois comme paragraphes.
   */
  const quotes = [];
  const bqRe = /<blockquote([^>]*)>([\s\S]*?)<\/blockquote>/gi;
  while ((m = bqRe.exec(html))) {
    const text = stripTags(m[2].replace(/<\/p>|<br\s*\/?>/gi, ' '));
    const status = /twitter-tweet/i.test(m[1])
      && m[2].match(/https?:\/\/(?:www\.)?(?:x|twitter)\.com\/(\w+)\/status\/(\d+)/i);
    quotes.push({
      idx: m.index,
      end: m.index + m[0].length,
      text,
      tweet: status ? `https://x.com/${status[1]}/status/${status[2]}` : null,
      kept: text.length > 10 && !isStopText(text) && !isConsentBlock(text),
    });
  }
  const insideQuote = (idx) => quotes.some((q) => q.kept && idx > q.idx && idx < q.end);

  const lists = findLists(html);
  const insideList = (idx) => lists.some((l) => idx > l.idx && idx < l.end);

  const paragraphs = [];
  let cutAt = html.length;
  // `(?=[\s>])` : sans lui, <picture> passait pour un <p> et avalait
  // la légende, l'intertitre et le paragraphe qui suivent la photo.
  const pRe = /<p(?=[\s>])[^>]*>([\s\S]*?)<\/p>/gi;
  while ((m = pRe.exec(html))) {
    const text = stripTags(m[1]);
    if (isStopText(text)) { if (m.index < cutAt) cutAt = m.index; continue; }
    if (isNavJunk(text) || isConsentBlock(text)) continue;
    if (text.length > 40 && !insideQuote(m.index) && !insideList(m.index)) paragraphs.push({ idx: m.index, text });
  }

  // Chapô de Numerama : un <div>, pas un <p>.
  const chapo = html.match(/<div[^>]+class=["'][^"']*\barticle-excerpt\b[^"']*["'][^>]*>\s*<div[^>]*>([\s\S]*?)<\/div>/i);
  if (chapo && !/<p[\s>]/i.test(chapo[1])) {
    const text = stripTags(chapo[1]);
    if (text.length > 40) paragraphs.unshift({ idx: chapo.index, text });
  }

  if (paragraphs.length === 0) return '';

  const h1Match = html.match(/<h1[^>]*>[\s\S]*?<\/h1>/i);
  const bodyStart = h1Match ? h1Match.index : Math.max(0, paragraphs[0].idx - 500);

  const items = [];
  const push = (idx, type, value) => {
    if (idx < bodyStart || idx >= cutAt) return;
    items.push({ idx, type, value });
  };

  for (const p of paragraphs) push(p.idx, 'p', p.text);

  // Avant le premier paragraphe, ce sont les menus du site.
  for (const list of lists) {
    if (list.idx < paragraphs[0].idx) continue;
    for (const li of list.items) if (!insideQuote(li.idx)) push(li.idx, li.dot ? 'li' : 'p', li.text);
  }

  const hRe = /<h([2-4])[^>]*>([\s\S]*?)<\/h\1>/gi;
  while ((m = hRe.exec(html))) {
    const text = stripTags(m[2]);
    if (isStopText(text)) { if (m.index < cutAt) cutAt = m.index; continue; }
    if (text.length > 3) push(m.index, 'h', text);
  }

  const imgTagRe = /<img\b[^>]*>/gi;
  let lastImage = '';
  while ((m = imgTagRe.exec(html))) {
    const fullTag = m[0];
    const attrOrder = ['data-src', 'data-lazy-src', 'data-original', 'data-lazy', 'src'];
    let src = null;
    for (const attr of attrOrder) {
      const attrRe = new RegExp(`${attr}=["']([^"']+)["']`, 'i');
      const attrMatch = fullTag.match(attrRe);
      if (attrMatch && !/\/(blank|spacer)\.(gif|png)/i.test(attrMatch[1])) {
        src = attrMatch[1];
        break;
      }
    }
    if (!src) continue;
    const absolute = resolveUrl(src, baseUrl);
    if (!absolute) continue;
    if (!isJunkImage(fullTag, absolute) && absolute !== lastImage) {
      push(m.index, 'img', absolute);
      lastImage = absolute;
    }
  }

  // Légendes de photos.
  const capRe = /<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/gi;
  while ((m = capRe.exec(html))) {
    const text = stripTags(m[1]);
    if (text.length > 2 && !insideQuote(m.index)) push(m.index, 'caption', text);
  }

  const iframeRe = /<iframe\b[^>]*>/gi;
  while ((m = iframeRe.exec(html))) {
    const abs = mediaSrc(m[0], baseUrl);
    if (abs && VIDEO_HOSTS.test(new URL(abs).hostname)) push(m.index, 'video', abs);
  }

  // Vidéos hébergées par le site lui-même.
  const videoRe = /<video\b[^>]*>[\s\S]*?<\/video>/gi;
  while ((m = videoRe.exec(html))) {
    const abs = mediaSrc(m[0], baseUrl);
    if (abs && /\.(mp4|m4v|mov|m3u8)(\?|$)/i.test(abs)) push(m.index, 'file', abs);
  }

  for (const q of quotes) {
    if (q.kept) push(q.idx, q.tweet ? 'tweet' : 'quote', q);
  }

  items.sort((a, b) => a.idx - b.idx);

  let out = '';
  let previous = '';
  for (const item of items) {
    // Une légende n'a de sens que juste sous sa photo ou sa vidéo.
    const underMedia = ['img', 'video', 'file'].includes(previous);
    previous = item.type;
    if (item.type === 'h') out += `<h3>${item.value}</h3>`;
    else if (item.type === 'p') out += `<p>${item.value}</p>`;
    else if (item.type === 'li') out += `<p data-dot>${item.value}</p>`;
    else if (item.type === 'img') out += `<img src="${item.value}" loading="lazy" alt="" />`;
    else if (item.type === 'caption') { if (underMedia) out += `<figcaption>${item.value}</figcaption>`; }
    else if (item.type === 'video') out += `<div class="video-embed"><iframe src="${attr(item.value)}" allowfullscreen loading="lazy"></iframe></div>`;
    else if (item.type === 'file') out += `<video src="${attr(item.value)}" controls playsinline preload="metadata"></video>`;
    else if (item.type === 'tweet') out += `<blockquote class="tweet" data-tweet="${attr(item.value.tweet)}">${item.value.text} <a href="${attr(item.value.tweet)}" target="_blank" rel="noopener">Voir sur X</a></blockquote>`;
    else if (item.type === 'quote') out += `<blockquote>${item.value.text}</blockquote>`;
  }
  return out;
}

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const url = searchParams.get('url');

  if (!url) {
    return Response.json({ error: 'URL manquante' }, { status: 400 });
  }

  try {
    const res = await fetch(url, {
      cache: 'no-store',
      signal: AbortSignal.timeout(9000),
      headers: {
        'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
        'Accept-Language': 'fr-FR,fr;q=0.9',
      },
    });
    const html = await res.text();
    const baseUrl = res.url || url;

    let cleaned = html
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<footer[\s\S]*?<\/footer>/gi, '')
      // Du texte désactivé par le site traîne parfois en commentaire.
      .replace(/<!--[\s\S]*?-->/g, '');

    cleaned = cutBeforeComments(cleaned);

    const content = buildContent(cleaned, baseUrl);

    const imageMatch = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i);
    const ogImage = imageMatch ? resolveUrl(imageMatch[1], baseUrl) : null;
    // Bannière générique du site (partage Facebook/X), pas une photo de l'article.
    const image = ogImage && !/banner_fb|twittercard/i.test(ogImage) ? ogImage : null;

    if (!content) {
      return Response.json({ content: null, image });
    }
    return Response.json({ content, image });
  } catch (e) {
    return Response.json({ content: null, image: null });
  }
}
