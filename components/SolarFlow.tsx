'use client';

/*
 * =========================================================
 * FLUX D'ÉNERGIE — même lecture que l'app iOS
 *
 * Trois pastilles (soleil, maison, réseau) reliées deux à
 * deux, et des billes qui avancent dans le sens du courant :
 *   soleil → maison : autoconsommation (orange)
 *   soleil → réseau : revente (vert)
 *   réseau → maison : achat (gris)
 * Les billes vont d'autant plus vite que la puissance est
 * forte, mais restent lentes : on doit pouvoir les suivre de
 * l'œil, pas avoir l'impression d'un clignotement.
 *
 * La borne de recharge n'apparaît pas ici : elle ne parle
 * qu'en local (Wi-Fi de la maison), le site ne peut pas la
 * joindre. C'est l'app iOS qui l'affiche.
 *
 * `grid` suit la convention Fronius : positif = soutirage.
 * =========================================================
 */

type Props = {
  production: number | null;
  consumption: number | null;
  grid: number | null;
};

const MIN_WATTS = 20;

const COLORS = {
  production: '#FFC72E',
  selfConsumed: '#FF8533',
  home: '#619EFF',
  gridImport: '#9EA3B3',
  gridExport: '#4DD185',
};

// Positions des pastilles dans le dessin (320 × 250). Les
// valeurs du haut sont AU-DESSUS des pastilles : en dessous,
// les traits vers le réseau passaient dessus.
const SUN = { x: 64, y: 78 };
const HOUSE = { x: 256, y: 78 };
const GRID = { x: 160, y: 182 };
const R = 30;

function formatWatts(value: number | null) {
  if (value === null || !Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  if (abs >= 1000) {
    return `${(abs / 1000).toLocaleString('fr-FR', { maximumFractionDigits: abs >= 10000 ? 1 : 2, minimumFractionDigits: abs >= 10000 ? 1 : 2 })} kW`;
  }
  return `${Math.round(abs)} W`;
}

/** Segment entre deux pastilles, raccourci pour partir du bord. */
function edge(from: { x: number; y: number }, to: { x: number; y: number }) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy);
  const ux = dx / len;
  const uy = dy / len;
  const start = { x: from.x + ux * (R + 6), y: from.y + uy * (R + 6) };
  const end = { x: to.x - ux * (R + 6), y: to.y - uy * (R + 6) };
  return { d: `M${start.x.toFixed(1)} ${start.y.toFixed(1)} L${end.x.toFixed(1)} ${end.y.toFixed(1)}`, length: len - 2 * (R + 6) };
}

function Flow({ id, from, to, watts, color }: { id: string; from: { x: number; y: number }; to: { x: number; y: number }; watts: number; color: string }) {
  const { d, length } = edge(from, to);
  const active = watts >= MIN_WATTS;

  // 16 à 46 px/s selon la puissance (8 kW = vitesse maxi).
  const speed = 16 + Math.min(watts / 8000, 1) * 30;
  const duration = length / speed;
  const beads = 3;

  return (
    <g>
      <path id={id} d={d} className="flow2-track" />
      {active && (
        <>
          <path d={d} className="flow2-glow" style={{ stroke: color }} />
          {Array.from({ length: beads }, (_, i) => (
            <circle key={i} r="3.6" fill={color} className="flow2-bead">
              <animateMotion dur={`${duration.toFixed(2)}s`} begin={`${(-(duration / beads) * i).toFixed(2)}s`} repeatCount="indefinite" rotate="auto">
                <mpath href={`#${id}`} />
              </animateMotion>
            </circle>
          ))}
        </>
      )}
    </g>
  );
}

function Node({ at, color, on, children }: { at: { x: number; y: number }; color: string; on: boolean; children: React.ReactNode }) {
  return (
    <g className={on ? 'flow2-node' : 'flow2-node is-dim'} transform={`translate(${at.x} ${at.y})`}>
      <circle r={R} fill={color} fillOpacity={on ? 0.16 : 0.06} stroke={color} strokeOpacity={on ? 0.9 : 0.3} strokeWidth="1.6" />
      <g fill={color} stroke={color} opacity={on ? 1 : 0.45}>
        {children}
      </g>
    </g>
  );
}

function Label({ at, value, caption, above = false }: { at: { x: number; y: number }; value: string; caption: string; above?: boolean }) {
  // Au-dessus : la légende d'abord, la valeur juste sur la pastille.
  return above ? (
    <g transform={`translate(${at.x} ${at.y - R - 26})`} className="flow2-label">
      <text className="flow2-caption" textAnchor="middle">{caption}</text>
      <text className="flow2-value" textAnchor="middle" y="17">{value}</text>
    </g>
  ) : (
    <g transform={`translate(${at.x} ${at.y + R + 20})`} className="flow2-label">
      <text className="flow2-value" textAnchor="middle">{value}</text>
      <text className="flow2-caption" textAnchor="middle" y="15">{caption}</text>
    </g>
  );
}

export default function SolarFlow({ production, consumption, grid }: Props) {
  const pv = Math.max(0, production ?? 0);
  const load = Math.max(0, consumption ?? 0);
  const net = grid ?? 0;

  const imported = Math.max(0, net);
  const exported = Math.max(0, -net);
  const selfConsumed = Math.max(0, Math.min(pv - exported, load));

  const sunOn = pv >= MIN_WATTS;
  const houseOn = load >= MIN_WATTS;
  const gridOn = Math.abs(net) >= MIN_WATTS;

  const label = sunOn
    ? imported >= MIN_WATTS
      ? 'Le soleil et le réseau alimentent la maison'
      : 'Le soleil alimente la maison et revend le surplus'
    : 'Le réseau alimente la maison, le soleil ne produit pas';

  return (
    <div className="flow2">
      <svg viewBox="0 0 320 254" role="img" aria-label={label}>
        <Flow id="f-sun-house" from={SUN} to={HOUSE} watts={selfConsumed} color={COLORS.selfConsumed} />
        <Flow id="f-sun-grid" from={SUN} to={GRID} watts={exported} color={COLORS.gridExport} />
        <Flow id="f-grid-house" from={GRID} to={HOUSE} watts={imported} color={COLORS.gridImport} />

        <Node at={SUN} color={COLORS.production} on={sunOn}>
          <circle r="7" stroke="none" />
          {Array.from({ length: 8 }, (_, i) => {
            const a = (i * Math.PI) / 4;
            return <line key={i} x1={Math.cos(a) * 11} y1={Math.sin(a) * 11} x2={Math.cos(a) * 15} y2={Math.sin(a) * 15} strokeWidth="2.4" strokeLinecap="round" />;
          })}
        </Node>

        <Node at={HOUSE} color={COLORS.home} on={houseOn}>
          <path d="M-12 -1 0 -12 12 -1 M-8.5 -3.5 V11 H8.5 V-3.5" fill="none" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          <rect x="-3" y="3" width="6" height="8" rx="1" stroke="none" />
        </Node>

        <Node at={GRID} color={imported >= exported ? COLORS.gridImport : COLORS.gridExport} on={gridOn}>
          <path d="M-7 13 -3 -12 H3 L7 13 M-11 -6 H11 M-9 1 H9 M-5 -12 L0 -16 5 -12" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </Node>

        <Label at={SUN} value={formatWatts(production)} caption="Production" above />
        <Label at={HOUSE} value={formatWatts(consumption)} caption="Maison" above />
        <Label
          at={GRID}
          value={formatWatts(grid === null ? null : Math.abs(net))}
          caption={grid === null || !gridOn ? 'Réseau' : imported > 0 ? 'Acheté' : 'Revendu'}
        />
      </svg>

      <div className="flow2-legend">
        {selfConsumed >= MIN_WATTS && (
          <span><i style={{ background: COLORS.selfConsumed }} />Autoconsommé {formatWatts(selfConsumed)}</span>
        )}
        {exported >= MIN_WATTS && (
          <span><i style={{ background: COLORS.gridExport }} />Revendu {formatWatts(exported)}</span>
        )}
        {imported >= MIN_WATTS && (
          <span><i style={{ background: COLORS.gridImport }} />Acheté {formatWatts(imported)}</span>
        )}
      </div>
    </div>
  );
}
