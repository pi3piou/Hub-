'use client';

import { useEffect, useRef } from 'react';

/*
 * MÉTÉO — le détail, ouvert depuis la ligne de la date.
 */

type ProductionForecast = { kwh: number };

export type Weather = {
  temperature: number;
  feltAs: number;
  label: string;
  icon: string;
  max: number;
  min: number;

  /* Facultatif : une réponse mise en cache par une version
     précédente de la route ne porte pas tout ceci. */
  sunrise?: string | null;
  sunset?: string | null;
  hours?: { label: string; icon: string; temp: number; rain: number }[];
  hoursDay?: 'today' | 'tomorrow';
  days?: { label: string; icon: string; max: number; min: number; rain: number }[];
  production?: {
    today: ProductionForecast | null;
    tomorrow: ProductionForecast | null;
  } | null;
};

/* Le fond suit le ciel, comme l'app Météo. */
function sky(icon: string) {
  if (/☀/.test(icon)) return ['#2978db', '#e08a3c'];
  if (/🌙|☾/u.test(icon)) return ['#121740', '#402e73'];
  if (/⛅|🌤|🌥/u.test(icon)) return ['#3d73b8', '#6b84a3'];
  if (/🌧|☔|🌦|⛈/u.test(icon)) return ['#293d61', '#47668c'];
  if (/❄|🌨/u.test(icon)) return ['#5c80ad', '#7d97b5'];
  return ['#45546b', '#66768a'];
}

export default function WeatherSheet({ weather, onClose }: { weather: Weather; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCloseRef.current();
    };

    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    closeRef.current?.focus();

    return () => {
      document.body.style.overflow = overflow;
      window.removeEventListener('keydown', onKeyDown);
      before?.focus();
    };
  }, []);

  const [from, to] = sky(weather.icon);
  const hours = weather.hours || [];
  const days = weather.days || [];
  const showsRain = hours.some((h) => h.rain > 0);
  const floor = Math.min(...days.map((d) => d.min));
  const span = Math.max(1, Math.max(...days.map((d) => d.max)) - floor);
  const { today, tomorrow } = weather.production || {};

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div
        className="sheet weather-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Météo"
        style={{ background: `linear-gradient(135deg, ${from}, ${to})` }}
        onClick={(event) => event.stopPropagation()}
      >
        <button ref={closeRef} type="button" className="sheet-close" onClick={onClose} aria-label="Fermer">
          ×
        </button>

        <div className="weather-now">
          <div>
            <span className="weather-temp">{weather.temperature}°</span>
            <strong>{weather.label}</strong>
            <span>
              Ressenti {weather.feltAs}° · ↑{weather.max}° ↓{weather.min}°
            </span>
          </div>

          <div className="weather-side">
            <span className="weather-icon">{weather.icon}</span>
            {weather.sunrise && weather.sunset && (
              <span>
                Lever {weather.sunrise}
                <br />
                Coucher {weather.sunset}
              </span>
            )}
          </div>
        </div>

        {(today || tomorrow) && (
          <p className="weather-solar">
            Production estimée :{' '}
            {[today && `${Math.round(today.kwh)} kWh aujourd’hui`, tomorrow && `${Math.round(tomorrow.kwh)} kWh demain`]
              .filter(Boolean)
              .join(', ')}
          </p>
        )}

        {hours.length > 0 && (
          <>
            {weather.hoursDay === 'tomorrow' && <span className="weather-when">Demain</span>}
            <div className="weather-hours">
              {hours.map((h) => (
                <div key={h.label}>
                  <small>{h.label}</small>
                  <span>{h.icon}</span>
                  <strong>{h.temp}°</strong>
                  {showsRain && <em>{h.rain > 0 ? `${h.rain} %` : ' '}</em>}
                </div>
              ))}
            </div>
          </>
        )}

        {days.map((d, i) => (
          <div className="weather-day" key={`${d.label}-${i}`}>
            <strong>{d.label}</strong>
            <span>{d.icon}</span>
            <em>{d.rain > 0 ? `${d.rain} %` : ''}</em>
            <span>{d.min}°</span>
            <i>
              <b
                style={{
                  left: `${((d.min - floor) / span) * 100}%`,
                  width: `${Math.max(4, ((d.max - d.min) / span) * 100)}%`,
                }}
              />
            </i>
            <strong>{d.max}°</strong>
          </div>
        ))}
      </div>
    </div>
  );
}
