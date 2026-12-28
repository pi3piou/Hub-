import { HOME } from '@/lib/home';

/*
 * RECHARGE SOLAIRE — le prochain créneau où le surplus des
 * panneaux suffit pour charger la voiture. Même calcul que
 * l'app iOS (`EnergyInsights.swift`) : la plus belle des trois
 * dernières journées donne la forme de la courbe, la prévision
 * météo sa hauteur.
 */

type Point = { minute: number; production: number | null; consumption: number | null };

export type ChargingWindow = { day: 'Aujourd’hui' | 'Demain'; start: number; end: number; kwh: number; peak: number };

/* 6 A en monophasé : en dessous, la borne ne suit pas. */
const MIN_CHARGE_W = 1400;

function parisDay(offset: number) {
  return new Date(Date.now() + offset * 86400000).toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' });
}

function parisMinute() {
  const [h, m] = new Date().toLocaleTimeString('en-GB', { timeZone: 'Europe/Paris' }).split(':');
  return Number(h) * 60 + Number(m);
}

/* Wh à partir de mesures (minute, watts). */
function energy(samples: [number, number][]) {
  let total = 0;
  for (let i = 1; i < samples.length; i++) {
    const minutes = samples[i][0] - samples[i - 1][0];
    if (minutes > 0 && minutes <= 30) total += (Math.max(0, samples[i - 1][1]) * minutes) / 60;
  }
  return total;
}

export function findWindow(
  day: ChargingWindow['day'],
  points: Point[],
  forecastKwh: number,
  notBefore: number
): ChargingWindow | null {
  const produced = energy(points.map((p) => [p.minute, p.production ?? 0]));
  if (produced < 1000) return null;

  /* Consommation de fond : 30e centile, pour ignorer une recharge
     faite ce jour-là. */
  const loads = points.map((p) => p.consumption ?? 0).filter((w) => w > 0).sort((a, b) => a - b);
  const base = loads.length ? loads[Math.floor((loads.length - 1) * 0.3)] : 400;
  const scale = (forecastKwh * 1000) / produced;

  let best: [number, number][] = [];
  let run: [number, number][] = [];
  for (const p of points) {
    if (p.minute < notBefore) continue;
    const surplus = (p.production ?? 0) * scale - base;
    if (surplus >= MIN_CHARGE_W) run.push([p.minute, surplus]);
    else run = [];
    if (run.length > best.length) best = run;
  }

  /* Moins de 30 minutes : pas un vrai créneau. */
  if (best.length < 2 || best[best.length - 1][0] - best[0][0] < 30) return null;
  return {
    day,
    start: best[0][0],
    end: best[best.length - 1][0],
    kwh: energy(best) / 1000,
    peak: Math.max(...best.map(([, watts]) => watts)),
  };
}

/* `null` : pas de créneau. Une panne lève une erreur, pour ne
   pas la faire passer pour un manque de soleil. */
export async function loadChargingWindow(): Promise<ChargingWindow | null> {
  const read = async (url: string) => {
    const res = await fetch(url);
    if (!res.ok) throw new Error('indisponible');
    return res.json();
  };
  const [weather, ...days] = await Promise.all([
    read(`/api/weather?lat=${HOME.lat}&lon=${HOME.lon}`),
    ...[-1, -2, -3].map((n) =>
      read(`/api/solar/history?scope=day&date=${parisDay(n)}`).catch(() => null)
    ),
  ]);

  let reference: Point[] = [];
  for (const day of days) {
    const points: Point[] = Array.isArray(day?.points) ? day.points : [];
    const sum = (list: Point[]) => energy(list.map((p) => [p.minute, p.production ?? 0]));
    if (points.length > 12 && sum(points) > sum(reference)) reference = points;
  }
  const { today, tomorrow } = weather.production || {};
  if (reference.length === 0 || (!today && !tomorrow)) throw new Error('données manquantes');

  return (
    (today && findWindow('Aujourd’hui', reference, today.kwh, parisMinute())) ||
    (tomorrow && findWindow('Demain', reference, tomorrow.kwh, 0)) ||
    null
  );
}
