/*
 * =========================================================
 * PROFIL — SYNCHRONISATION MULTI-APPAREILS
 *
 * L'appareil retient l'état de la DERNIÈRE synchro. À chaque
 * ouverture, retour dans l'app et mise en arrière-plan, il
 * compare : ce qui a changé ici est envoyé, ce qui a changé
 * ailleurs est récupéré. Avant, un appareil rouvert puis
 * refermé renvoyait son vieil état et effaçait les épisodes
 * vus entre-temps sur un autre.
 *
 * Même règle dans l'app iOS (`ProfileService.swift`).
 *
 * L'identifiant est choisi librement par l'utilisateur
 * (pseudo, "pierre-ipad", etc.) plutôt qu'un code imposé
 * à retenir. Il est normalisé en un format simple pour
 * servir de clé de stockage.
 *
 * Ce qui est synchronisé : favoris, historique, reprise
 * de lecture, épisodes vus, progression par saison.
 * Ce qui NE l'est PAS : les caches (fiches, épisodes,
 * planning, AniList, TMDB) — re-générables à volonté,
 * aucune raison de voyager entre appareils.
 * =========================================================
 */

const PROFILE_CODE_KEY = 'anime_profile_code';

const EXACT_KEYS = ['anime_favorites', 'anime_history'];

const PREFIXES = [
  'anime_continue_',
  'anime_watched_',
  'anime_progress_',
];

function isSyncedKey(key: string) {
  return (
    EXACT_KEYS.includes(key) ||
    PREFIXES.some((prefix) => key.startsWith(prefix))
  );
}

/* =========================================================
   IDENTIFIANT DE PROFIL
   ========================================================= */

/*
 * Transforme un texte libre en identifiant sûr pour servir
 * de clé de stockage : minuscules, sans accents, espaces
 * et ponctuation remplacés par des tirets.
 */
export function normalizeProfileCode(input: string) {
  return input
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
}

export function getProfileCode(): string | null {
  try {
    return localStorage.getItem(PROFILE_CODE_KEY);
  } catch {
    return null;
  }
}

/*
 * Enregistre l'identifiant tel quel, sans le renormaliser :
 * un identifiant déjà lié (créé avant ce changement, par
 * exemple) continue de fonctionner sans migration.
 */
export function setProfileCode(code: string) {
  try {
    localStorage.setItem(PROFILE_CODE_KEY, code.trim());
  } catch {
    // Rien
  }
}

export function clearProfileCode() {
  try {
    localStorage.removeItem(PROFILE_CODE_KEY);
  } catch {
    // Rien
  }
}

/*
 * Suggestion pour qui ne veut pas choisir : lettres et
 * chiffres sans ambiguïté visuelle (pas de 0/o, 1/i/l).
 */
const SUGGESTION_CHARS =
  'abcdefghjkmnpqrstuvwxyz23456789';

export function generateProfileCode() {
  let code = '';

  for (let i = 0; i < 8; i++) {
    code +=
      SUGGESTION_CHARS[
        Math.floor(
          Math.random() * SUGGESTION_CHARS.length
        )
      ];
  }

  return code;
}

/* =========================================================
   EXISTENCE D'UN PROFIL
   ========================================================= */

/*
 * true si le profil existe déjà sur le serveur, false s'il
 * est libre, null si la vérification a échoué (réseau).
 */
export async function checkProfileExists(
  code: string
): Promise<boolean | null> {
  try {
    const response = await fetch(
      `/api/profile?code=${encodeURIComponent(code)}`
    );

    if (!response.ok) return null;

    const json = await response.json();

    return json.data !== null && json.data !== undefined;
  } catch {
    return null;
  }
}

/* =========================================================
   COLLECTE ET APPLICATION DES DONNÉES
   ========================================================= */

function collectSyncedData(): Record<string, string> {
  const data: Record<string, string> = {};

  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);

      if (!key || !isSyncedKey(key)) continue;

      const value = localStorage.getItem(key);

      if (value !== null) data[key] = value;
    }
  } catch {
    // localStorage indisponible
  }

  return data;
}

/*
 * Remplace l'état local par l'état reçu : les clés
 * absentes du serveur sont supprimées localement, pas
 * seulement les clés présentes qui sont écrasées. C'est
 * ce qui permet à une suppression (favori retiré,
 * historique effacé) de bien se propager.
 */
/* Faux si l'appareil n'a pas pu tout enregistrer. Ne jamais
   retenir cet état : les données manquantes passeraient pour des
   suppressions et disparaîtraient de tous les appareils. */
function applySyncedData(data: Record<string, string>): boolean {
  if (writeSyncedData(data)) return true;
  /* Plus de place : les articles se retéléchargent, pas ça. */
  try {
    localStorage.removeItem('techfeed-article-cache-v2');
  } catch {
    return false;
  }
  return writeSyncedData(data);
}

function writeSyncedData(data: Record<string, string>): boolean {
  try {
    const toRemove: string[] = [];

    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);

      if (!key || !isSyncedKey(key)) continue;

      if (!(key in data)) toRemove.push(key);
    }

    toRemove.forEach((key) =>
      localStorage.removeItem(key)
    );

    for (const [key, value] of Object.entries(data)) {
      localStorage.setItem(key, value);
    }
    return true;
  } catch {
    return false;
  }
}

/* =========================================================
   RÉSEAU
   ========================================================= */

const BASE_KEY = 'hub_profile_base';

type Synced = Record<string, string>;

/* État de la dernière synchro réussie, pour CE profil. */
function readBase(code: string): Synced | null {
  try {
    const base = JSON.parse(localStorage.getItem(BASE_KEY) || 'null');
    return base?.code === code && base.data ? base.data : null;
  } catch {
    return null;
  }
}

function saveBase(code: string, data: Synced) {
  try {
    localStorage.setItem(BASE_KEY, JSON.stringify({ code, data }));
  } catch {
    // Sans repère, la prochaine synchro reprend l'état du serveur
  }
}

/* undefined : le serveur n'a pas répondu. null : profil vide. */
async function download(code: string): Promise<Synced | null | undefined> {
  try {
    const response = await fetch(
      `/api/profile?code=${encodeURIComponent(code)}`,
      { cache: 'no-store' }
    );
    const json = await response.json();
    if (!response.ok || json.error) return undefined;
    return json.data || null;
  } catch {
    return undefined;
  }
}

async function upload(code: string, data: Synced): Promise<boolean> {
  try {
    const body = JSON.stringify({ code, data });
    const response = await fetch('/api/profile', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body,
      /* Laisse l'envoi finir si l'app se ferme (64 Ko maximum). */
      keepalive: body.length < 60000,
    });
    const json = await response.json();
    return response.ok && !json.error;
  } catch {
    return false;
  }
}

function sameData(a: Synced, b: Synced) {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
}

/* Historique modifié des deux côtés : on réunit les séries, la
   lecture la plus récente l'emporte. */
function mergeHistory(base = '[]', local = '[]', remote = '[]') {
  type Item = { slug: string; updatedAt: number };
  try {
    const read = (raw: string) =>
      new Map<string, Item>((JSON.parse(raw) as Item[]).map((item) => [item.slug, item]));
    const [before, here, there] = [read(base), read(local), read(remote)];
    const merged: Item[] = [];
    for (const slug of Array.from(new Set([...Array.from(here.keys()), ...Array.from(there.keys())]))) {
      const a = here.get(slug);
      const b = there.get(slug);
      if (a && b) {
        merged.push(a.updatedAt >= b.updatedAt ? a : b);
        continue;
      }
      /* D'un seul côté : ajoutée là, ou retirée de l'autre ? */
      const item = (a || b) as Item;
      if (before.get(slug)?.updatedAt !== item.updatedAt) merged.push(item);
    }
    return JSON.stringify(merged.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 20));
  } catch {
    return local;
  }
}

export function mergeProfiles(base: Synced, local: Synced, remote: Synced): Synced {
  const merged: Synced = { ...remote };
  const keys = Array.from(new Set([...Object.keys(base), ...Object.keys(local)]));
  for (const key of keys) {
    if (local[key] === base[key]) continue;
    if (key === 'anime_history' && remote[key] !== base[key]) {
      merged[key] = mergeHistory(base[key], local[key], remote[key]);
    } else if (key in local) {
      merged[key] = local[key];
    } else {
      delete merged[key];
    }
  }
  return merged;
}

let syncing: Promise<boolean> | null = null;

/* Vrai si des données de cet appareil ont changé : la page
   affichée doit les relire. */
export function syncProfile(code: string): Promise<boolean> {
  syncing ??= runSync(code).finally(() => {
    syncing = null;
  });
  return syncing;
}

async function runSync(code: string): Promise<boolean> {
  const remote = await download(code);
  if (remote === undefined) return false;

  const local = collectSyncedData();
  const base = readBase(code);

  /* Première synchro de cet appareil : le serveur a raison. */
  const merged = !remote ? local : base ? mergeProfiles(base, local, remote) : remote;

  const changed = !sameData(merged, local);
  if (changed && !applySyncedData(merged)) return true;
  if (remote) saveBase(code, remote);
  if (!remote || !sameData(merged, remote)) {
    if (await upload(code, merged)) saveBase(code, merged);
  }
  return changed;
}

/* « Récupérer » : l'état du serveur remplace celui d'ici. */
export async function pullProfile(
  code: string
): Promise<boolean> {
  const data = await download(code);
  if (data === undefined) return false;
  if (data) {
    if (!applySyncedData(data)) return false;
    saveBase(code, data);
  }
  return true;
}

/* « Envoyer » : l'état d'ici remplace celui du serveur. */
export async function pushProfile(
  code: string
): Promise<boolean> {
  const data = collectSyncedData();
  const ok = await upload(code, data);
  if (ok) saveBase(code, data);
  return ok;
}
