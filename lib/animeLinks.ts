/*
 * =========================================================
 * LES LIENS D'UNE PARTIE, DEPUIS LA PAGE
 *
 * Le 12 novembre 2026, Anime-Sama a supprimé 'episodes.js'.
 * Il répond 404, et toutes les séries tombaient sur « Saison
 * indisponible ».
 *
 * Les adresses des vidéos ne sont plus servies d'avance. La
 * page d'une partie porte désormais :
 *
 *   var eps1 = ["lien:178712", …];                un par lecteur
 *   var epsMeta = {"178712":["ansembed.net"], …}; id → hébergeur
 *   var epsJeton = "4994.1796047200.33292df…";    valable 24 h
 *   var lecteursInfos = {"voe.sx":{"nom":"VOE"…}} noms + morts
 *
 * et l'adresse réelle se demande à '/api/lien.php' au moment
 * de lancer l'épisode.
 *
 * Ce fichier lit tout ça. 'lib/anime.ts' n'est pas touché :
 * ses fonctions d'avant (titres, saisons, fiche) marchent
 * toujours, c'est seulement la liste des lecteurs qui a changé
 * de forme.
 * =========================================================
 */

export interface PartPlayer {
  name: string;
  urls: string[];
}

export interface PartLinks {
  players: PartPlayer[];
  /* Jeton de la page. Chaque identifiant doit repartir avec
     lui pour être résolu, et il ne vaut que 24 h. */
  jeton: string;
}

/*
 * Un objet JavaScript littéral posé dans la page, du genre
 * 'var epsMeta = {…};'. Le '};' final est exigé : sans lui, un
 * '}' d'objet imbriqué — 'lecteursInfos' en a un par
 * hébergeur — couperait la lecture au premier venu.
 */

function parseLiteral(
  text: string,
  name: string
): Record<string, unknown> | null {
  const match = text.match(
    new RegExp(
      '(?:var|let|const)\\s+' + name + '\\s*=\\s*(\\{[\\s\\S]*?\\})\\s*;'
    )
  );

  if (!match) return null;

  try {
    return JSON.parse(match[1]);
  } catch {
    return null;
  }
}

function fallbackName(host: string, index: number) {
  const known: Array<[string, string]> = [
    ['ansembed', 'Vidmoly'],
    ['vidmoly', 'Vidmoly'],
    ['uqload', 'Uqload'],
    ['voe', 'VOE'],
    ['movearnpre', 'Earnvids'],
    ['smoothpre', 'Earnvids'],
    ['minochinos', 'Earnvids'],
    ['earnvids', 'Earnvids'],
  ];

  for (const [needle, name] of known) {
    if (host.includes(needle)) return name;
  }

  return 'Lecteur ' + (index + 1);
}

/*
 * Les URL rendues ne sont pas celles des hébergeurs : ce sont
 * des adresses de CHEZ NOUS, '/api/anime/lien?j=…&l=…', qui
 * redirigent vers le lecteur au moment où on les ouvre.
 *
 * C'est ce qui permet à la PWA de ne pas changer d'une ligne :
 * un '<iframe src>' suit une redirection tout seul. Et comme
 * la résolution n'a lieu qu'à l'ouverture, on ne demande pas à
 * Anime-Sama les quarante-huit adresses d'une saison pour n'en
 * regarder qu'une.
 */

export interface PartContext {
  slug: string;
  part: string;
  lang: string;
}

export function parsePartLinks(
  text: string,
  context?: PartContext
): PartLinks {
  const jeton =
    text.match(
      /(?:var|let|const)\s+epsJeton\s*=\s*"([^"]+)"/
    )?.[1] || '';

  const meta = (parseLiteral(text, 'epsMeta') ||
    {}) as Record<string, unknown>;

  const infos = (parseLiteral(text, 'lecteursInfos') ||
    {}) as Record<string, { nom?: string; mort?: boolean }>;

  const hostOf = (entry: string) => {
    if (!entry.startsWith('lien:')) {
      return entry.match(/^https?:\/\/([^/]+)/)?.[1]?.toLowerCase() || '';
    }

    const value = meta[entry.slice(5)];
    const host = Array.isArray(value) ? value[0] : value;

    return typeof host === 'string' ? host.toLowerCase() : '';
  };

  const arrays: Array<[number, string[]]> = [];

  const regex =
    /(?:var|let|const)\s+eps(\d+)\s*=\s*\[([\s\S]*?)\]\s*;/gi;

  for (const match of text.matchAll(regex)) {
    const entries = Array.from(
      match[2].matchAll(/"([^"]+)"/g)
    ).map((entry) => entry[1]);

    if (entries.length) arrays.push([Number(match[1]), entries]);
  }

  /* La page classe déjà les lecteurs du meilleur au pire
     ('epsOrdreFinal'), à condition de respecter la
     numérotation des tableaux. */
  arrays.sort((a, b) => a[0] - b[0]);

  const players: PartPlayer[] = [];
  const used = new Set<string>();

  for (const [, entries] of arrays) {
    const host = hostOf(entries[0] || '');

    /* Le site marque lui-même les hébergeurs fermés : Sibnet
       et Sendvid le sont depuis novembre. Les proposer, c'est
       proposer un écran noir. */
    if (host && infos[host]?.mort) continue;

    const urls = entries
      .map((entry) => {
        if (!entry.startsWith('lien:')) {
          return entry.startsWith('http') ? entry : '';
        }

        if (!jeton) return '';

        /* La page de la partie voyage avec le lien. Sans
           elle, la route /api/anime/lien devrait se contenter
           du jeton ci-dessous — et un jeton frappe pour une
           requete n'est pas accepte depuis une autre : 401.
           Elle en refabrique donc un au moment de resoudre. */
        const page = context
          ? '&s=' + encodeURIComponent(context.slug) +
            '&p=' + encodeURIComponent(context.part) +
            '&g=' + encodeURIComponent(context.lang)
          : '';

        return (
          '/api/anime/lien' +
          '?j=' + encodeURIComponent(jeton) +
          '&l=' + encodeURIComponent(entry.slice(5)) +
          page
        );
      })
      .filter(Boolean);

    if (!urls.length) continue;

    /* Deux lecteurs du même hébergeur arrivent : on numérote,
       sinon ils portent le même nom dans le sélecteur. */
    const base =
      (host && infos[host]?.nom) || fallbackName(host, players.length);

    let name = base;
    let suffix = 2;

    while (used.has(name)) {
      name = base + ' ' + suffix;
      suffix += 1;
    }

    used.add(name);
    players.push({ name, urls });
  }

  return { players, jeton };
}

/*
 * Vidmoly d'abord : c'est le seul hébergeur en 1080p, et le
 * seul que l'app native sache lire sans vue web — l'Apple TV
 * n'en a pas. Avant, ce choix revenait à Sibnet, qui a fermé.
 */

export function preferredPlayerIndex(players: PartPlayer[]) {
  const preferred = ['vidmoly', 'uqload', 'earnvids'];

  for (const wanted of preferred) {
    const index = players.findIndex((player) =>
      player.name.toLowerCase().includes(wanted)
    );

    if (index >= 0) return index;
  }

  return 0;
}
