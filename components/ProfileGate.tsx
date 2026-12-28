'use client';

import type { ReactNode } from 'react';
import { Fragment, useEffect, useState } from 'react';

import { getProfileCode, syncProfile } from '@/lib/profile';

/*
 * =========================================================
 * SYNCHRONISATION AUTOMATIQUE
 *
 * À l'ouverture : l'état du serveur est récupéré avant
 * d'afficher quoi que ce soit, pour que chaque page lise déjà
 * les bonnes données.
 *
 * Ensuite, à chaque retour dans l'app et à chaque mise en
 * arrière-plan. Le Hub reste ouvert des jours sur un iPad : sans
 * la synchro au retour, il montrerait de vieilles données.
 * =========================================================
 */

const PULL_TIMEOUT = 3000;

export default function ProfileGate({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let settled = false;
    const finish = () => {
      settled = true;
      setReady(true);
    };

    const sync = async () => {
      const code = getProfileCode();
      if (!code || !(await syncProfile(code)) || !settled) return;

      /* Des données sont arrivées d'un autre appareil : la page se
         recharge pour les lire. Jamais pendant un épisode, une
         saisie ou la lecture d'un article. */
      const busy =
        window.location.pathname === '/tech' ||
        document.querySelector('.season-player') ||
        document.activeElement?.matches('input, textarea');
      if (!busy) setVersion((n) => n + 1);
    };

    /* Ne bloque jamais l'app plus de 3 secondes */
    const timeout = window.setTimeout(finish, PULL_TIMEOUT);
    sync().finally(() => {
      window.clearTimeout(timeout);
      finish();
    });

    document.addEventListener('visibilitychange', sync);
    window.addEventListener('pagehide', sync);
    return () => {
      window.clearTimeout(timeout);
      document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('pagehide', sync);
    };
  }, []);

  if (!ready) {
    return (
      <div className="profile-gate-loading">
        <span className="loader large" />
      </div>
    );
  }

  return <Fragment key={version}>{children}</Fragment>;
}
