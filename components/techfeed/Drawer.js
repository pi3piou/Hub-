'use client';

import { useState, useEffect } from 'react';
import { loadSources, saveSources, applySourceColors, makeSource } from '@/lib/techfeed/prefs';

/*
 * GÉRER LES SOURCES — ajouter ou supprimer un site. S'ouvre
 * depuis le menu des sources d'Actus (événement
 * `techfeed:open-drawer`) et depuis Réglages (/tech?sources=1). Choisir quelles sources
 * AFFICHER se fait dans le menu déroulant, pas ici.
 */

const SWATCHES = [
  '#2f7bf6', '#0ea5e9', '#14b8a6', '#22c55e',
  '#eab308', '#f08b2c', '#ef4444', '#ec4899',
  '#8b5cf6', '#6366f1', '#64748b', '#111827',
];

export default function Drawer({ onSourcesChange }) {
  const [open, setOpen] = useState(false);
  const [sources, setSources] = useState([]);
  const [newUrl, setNewUrl] = useState('');
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState('');
  const [expanded, setExpanded] = useState(null);

  useEffect(() => {
    setSources(loadSources());

    const onExternalOpen = () => setOpen(true);

    /* Venu de Réglages : /tech?sources=1. */
    if (new URLSearchParams(window.location.search).has('sources')) {
      setOpen(true);
      window.history.replaceState(null, '', '/tech');
    }

    window.addEventListener('techfeed:open-drawer', onExternalOpen);
    return () => window.removeEventListener('techfeed:open-drawer', onExternalOpen);
  }, []);

  function commitSources(list) {
    setSources(list);
    saveSources(list);
    applySourceColors(list);
    if (onSourcesChange) onSourcesChange(list);
  }

  function setColor(id, color) {
    commitSources(sources.map((s) => (s.id === id ? { ...s, color } : s)));
  }
  
  function removeSource(id) {
    commitSources(sources.filter((s) => s.id !== id));
  }

  async function addSource() {
    const value = newUrl.trim();
    if (!value) return;
    setAdding(true);
    setAddError('');
    try {
      const res = await fetch('/api/discover?url=' + encodeURIComponent(value));
      const data = await res.json();
      if (!res.ok || !data.feedUrl) {
        setAddError(data.error || 'Flux introuvable');
      } else if (sources.some((s) => s.url === data.feedUrl)) {
        setAddError('Cette source est déjà ajoutée');
      } else {
        const used = new Set(sources.map((s) => s.color));
        const color = SWATCHES.find((c) => !used.has(c)) || '#64748b';
        commitSources([...sources, makeSource({ name: data.name, url: data.feedUrl, color })]);
        setNewUrl('');
      }
    } catch (e) {
      setAddError('Impossible de contacter le site');
    }
    setAdding(false);
  }

  function close() {
    setOpen(false);
    setTimeout(() => setExpanded(null), 250);
  }

  return (
    <>
      <div className={'drawer-backdrop' + (open ? ' visible' : '')} onClick={close} />

      <aside className={'drawer' + (open ? ' open' : '')} aria-hidden={!open} inert={open ? undefined : ''}>
        <div className="drawer-inner">
          <div className="drawer-header">
            <span className="drawer-title">Sources</span>
            <button className="drawer-close" onClick={close} aria-label="Fermer">×</button>
          </div>

          <div className="add-source">
            <input
              type="url"
              inputMode="url"
              autoCapitalize="none"
              autoCorrect="off"
              placeholder="exemple.com"
              aria-label="Adresse du site à ajouter"
              value={newUrl}
              onChange={(e) => setNewUrl(e.target.value)}
            />
            <button onClick={addSource} disabled={adding} aria-label="Ajouter la source">
              {adding ? '…' : '+'}
            </button>
          </div>
          {addError && <p className="add-error">{addError}</p>}
          <p className="add-hint">Colle l&apos;adresse d&apos;un site, le flux est trouvé automatiquement.</p>

          {sources.map((s) => (
            <div className="source-row" key={s.id}>
              <button
                className="source-head source-toggle"
                aria-expanded={expanded === s.id}
                onClick={() => setExpanded(expanded === s.id ? null : s.id)}
              >
                <span className="source-dot" style={{ background: s.color }} />
                <span className="source-name">{s.name}</span>
                <span className="source-more" aria-hidden="true">{expanded === s.id ? '▴' : '▾'}</span>
              </button>

            {expanded === s.id && (
              <div className="source-detail">
                <div className="swatches">
                  {SWATCHES.map((hex) => (
                    <button
                      key={hex}
                      className={'swatch' + (s.color === hex ? ' active' : '')}
                      style={{ background: hex }}
                      onClick={() => setColor(s.id, hex)}
                      aria-label={hex}
                    />
                  ))}
                </div>
                <label className="color-free-row">
                  <span>Couleur libre</span>
                  <span className="color-free" style={{ background: s.color }}>
                    <input type="color" value={s.color} onChange={(e) => setColor(s.id, e.target.value)} />
                  </span>
                </label>
                <button className="danger-btn" onClick={() => removeSource(s.id)}>
                  Supprimer cette source
                </button>
              </div>
            )}
            </div>
          ))}
        </div>
      </aside>
    </>
  );
}
