const READ_KEY = 'techfeed-read';
const SOURCES_KEY = 'techfeed-sources';
const HIDDEN_KEY = 'techfeed-hidden-sources';
const FONT_KEY = 'techfeed-font-size';
const MAX_READ = 600;

export const BUILTIN_SOURCES = [
  { id: 'iPhoneAddict', name: 'iPhoneAddict', label: 'iAddict', url: 'https://iphoneaddict.fr/feed', color: '#2f7bf6', favorite: true, builtin: true },
  { id: 'KultureGeek', name: 'KultureGeek', label: 'KultureGeek', url: 'https://kulturegeek.fr/feed', color: '#f08b2c', favorite: true, builtin: true },
  { id: 'Numerama', name: 'Numerama', label: 'Numerama', url: 'https://www.numerama.com/feed', color: '#8b5cf6', favorite: true, builtin: true },
];

export function slug(name) {
  return String(name).toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function loadSources() {
  if (typeof window === 'undefined') return BUILTIN_SOURCES.map((s) => ({ ...s }));
  try {
    const raw = localStorage.getItem(SOURCES_KEY);
    if (!raw) return BUILTIN_SOURCES.map((s) => ({ ...s }));
    const stored = JSON.parse(raw);
    if (!Array.isArray(stored) || stored.length === 0) {
      return BUILTIN_SOURCES.map((s) => ({ ...s }));
    }
    return stored;
  } catch (e) {
    return BUILTIN_SOURCES.map((s) => ({ ...s }));
  }
}

export function saveSources(list) {
  try {
    localStorage.setItem(SOURCES_KEY, JSON.stringify(list));
  } catch (e) {}
  return list;
}

export function applySourceColors(list) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  for (const source of list) {
    root.style.setProperty('--tint-' + slug(source.name), source.color);
  }
}

export function makeSource({ name, url, color }) {
  return {
    id: 'src' + Date.now().toString(36),
    name,
    label: name.length > 13 ? name.slice(0, 12) + '…' : name,
    url,
    color: color || '#64748b',
    favorite: true,
    builtin: false,
  };
}

/*
 * Sources décochées dans le menu d'Actus. On retient celles
 * qu'on CACHE, pas celles qu'on montre : une source ajoutée
 * plus tard est ainsi visible d'office. Même clé que l'app iOS.
 */
export function loadHiddenSources() {
  if (typeof window === 'undefined') return [];
  try {
    const stored = JSON.parse(localStorage.getItem(HIDDEN_KEY) || '[]');
    return Array.isArray(stored) ? stored : [];
  } catch (e) {
    return [];
  }
}

export function saveHiddenSources(ids) {
  try {
    localStorage.setItem(HIDDEN_KEY, JSON.stringify(ids));
  } catch (e) {}
  return ids;
}

/* Taille du texte dans le lecteur, réglée dans Réglages. */
export const FONT_SIZES = [
  { id: 'small', label: 'Petit', px: 16 },
  { id: 'medium', label: 'Moyen', px: 18 },
  { id: 'large', label: 'Grand', px: 20 },
  { id: 'xlarge', label: 'Énorme', px: 23 },
];

export function loadFontSize() {
  try {
    return localStorage.getItem(FONT_KEY) || 'medium';
  } catch (e) {
    return 'medium';
  }
}

export function applyFontSize(id) {
  const found = FONT_SIZES.find((s) => s.id === id) || FONT_SIZES[1];
  document.documentElement.style.setProperty('--reader-font-size', found.px + 'px');
}

export function saveFontSize(id) {
  try {
    localStorage.setItem(FONT_KEY, id);
  } catch (e) {}
  applyFontSize(id);
}

export function loadRead() {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(READ_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    return [];
  }
}

export function saveRead(list) {
  const trimmed = list.slice(-MAX_READ);
  try {
    localStorage.setItem(READ_KEY, JSON.stringify(trimmed));
  } catch (e) {}
  return trimmed;
}
