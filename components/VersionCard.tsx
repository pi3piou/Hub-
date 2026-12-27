'use client';

import { useEffect, useState } from 'react';

import { HUB_VERSION } from '@/lib/version';

/*
 * Version affichée, comparée à la dernière publiée. Si la page
 * ouverte est ancienne, un bouton la recharge.
 */

type State = 'checking' | 'current' | 'outdated' | 'unknown';

const LABELS: Record<Exclude<State, 'outdated'>, string> = {
  checking: 'Vérification…',
  current: 'À jour',
  unknown: 'Vérification impossible',
};

export default function VersionCard() {
  const [state, setState] = useState<State>('checking');
  const [latest, setLatest] = useState('');

  useEffect(() => {
    let active = true;

    const check = async () => {
      try {
        const res = await fetch('/api/version', { cache: 'no-store' });
        const data = await res.json();
        if (!res.ok || typeof data.version !== 'string') throw new Error();
        if (!active) return;
        setLatest(data.version);
        setState(data.version === HUB_VERSION ? 'current' : 'outdated');
      } catch {
        if (active) setState('unknown');
      }
    };

    check();

    /* Le Hub reste ouvert des jours sur un téléphone : on
       revérifie à chaque retour dessus. */
    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  return (
    <section className="ios-group">
      <h2 className="ios-group-title">Version</h2>
      <div className="ios-card">
        <div className="ios-row">
          <span>Hub {HUB_VERSION}</span>
          {state !== 'outdated' && (
            <span className={'version-state is-' + state}>{LABELS[state]}</span>
          )}
        </div>
        {state === 'outdated' && (
          <button
            type="button"
            className="ios-row is-button"
            onClick={() => window.location.reload()}
          >
            <span className="version-update">Passer à la version {latest}</span>
          </button>
        )}
      </div>
    </section>
  );
}
