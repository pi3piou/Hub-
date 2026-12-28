'use client';

import { useEffect, useState } from 'react';

import SolarFlow from '@/components/SolarFlow';
import { ChargingWindow, loadChargingWindow } from '@/lib/chargingPlan';

/*
 * SOLAIRE EN DIRECT — le schéma d'énergie et le prochain créneau
 * de recharge, en haut de l'onglet Solaire comme dans l'app.
 * Le relevé est relu toutes les 30 secondes, page visible.
 */

type Reading = {
  production: number | null;
  consumption: number | null;
  grid: number | null;
  energyToday: number | null;
};

function freshness(seconds: number) {
  if (seconds < 90) return 'à l’instant';
  if (seconds < 3600) return `il y a ${Math.floor(seconds / 60)} min`;
  return `il y a ${Math.floor(seconds / 3600)} h`;
}

function clock(minute: number) {
  return `${String(Math.floor(minute / 60)).padStart(2, '0')}h${String(minute % 60).padStart(2, '0')}`;
}

function kilo(value: number) {
  return value.toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

export default function SolarNow() {
  const [reading, setReading] = useState<Reading | null>(null);
  const [age, setAge] = useState<number | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  /* undefined : pas encore calculé, ou calcul impossible. */
  const [charge, setCharge] = useState<ChargingWindow | null | undefined>(undefined);

  useEffect(() => {
    let active = true;

    const load = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const res = await fetch('/api/solar', { cache: 'no-store' });
        const data = await res.json();
        if (!res.ok) throw new Error();
        if (!active) return;
        setReading(data.reading || null);
        setAge(typeof data.ageSeconds === 'number' ? data.ageSeconds : null);
        setState('ready');
      } catch {
        /* Un raté passager garde le dernier relevé affiché. */
        if (active) setState((now) => (now === 'loading' ? 'failed' : now));
      }
    };

    const plan = () => {
      loadChargingWindow()
        .then((found) => active && setCharge(found))
        .catch(() => {});
    };

    load();
    plan();
    const timer = window.setInterval(load, 30000);
    const planTimer = window.setInterval(plan, 15 * 60000);
    document.addEventListener('visibilitychange', load);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.clearInterval(planTimer);
      document.removeEventListener('visibilitychange', load);
    };
  }, []);

  const isStale = age !== null && age > 600;

  return (
    <>
      <section className="hub-tile">
        <div className="hub-tile-head">
          <span className="hub-tile-label">EN DIRECT</span>
          {reading && age !== null && (
            <span className={'live-age' + (isStale ? ' is-stale' : '')}>{freshness(age)}</span>
          )}
        </div>
        {reading ? (
          <>
            <SolarFlow production={reading.production} consumption={reading.consumption} grid={reading.grid} />
            {reading.energyToday !== null && (
              <p className="live-today">
                <strong>{kilo(reading.energyToday / 1000)} kWh</strong> produits depuis minuit
              </p>
            )}
          </>
        ) : state === 'loading' ? (
          <div className="live-loading">
            <span className="loader" />
          </div>
        ) : (
          <p className="live-today">
            {state === 'failed' ? 'Relevé indisponible pour le moment.' : 'Aucun relevé reçu de l’onduleur.'}
          </p>
        )}
      </section>

      {charge !== undefined && (
        <section className="hub-tile charge-tile">
          <span className={'charge-icon' + (charge ? '' : ' is-off')} aria-hidden="true">
            <svg viewBox="0 0 24 24">
              <path d="M13.2 2.6 5 13.3c-.4.5 0 1.2.6 1.2h5.2l-1.1 6.7c-.1.8.8 1.2 1.3.6l8-10.9c.4-.5 0-1.2-.6-1.2h-5.1l1.2-6.5c.1-.8-.8-1.2-1.3-.6Z" />
            </svg>
          </span>
          <div>
            <span className="hub-tile-label">RECHARGE SOLAIRE</span>
            <strong>
              {charge ? `${charge.day}, ${clock(charge.start)}–${clock(charge.end)}` : 'Pas de créneau solaire'}
            </strong>
            <small>
              {charge
                ? `≈ ${kilo(charge.kwh)} kWh de surplus · jusqu’à ${kilo(charge.peak / 1000)} kW`
                : 'Trop peu de soleil prévu aujourd’hui et demain : charge en heures creuses.'}
            </small>
          </div>
        </section>
      )}
    </>
  );
}
