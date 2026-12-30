/**
 * A small 16:9 picture of a TV's home screen as its draft settings would draw
 * it. A picture of the TV app, not admin chrome: it wears the TV's colors and
 * type (tv-preview.css), the way the board editor shows the wall's own runtime.
 */

import { tvHub, type TvConfig } from '../tvhub';
import { formatLocale, formatNumber, hasMessage, t } from '../../src/core/i18n.js';
import { formatTime, shortTime } from '../../src/core/format.js';
import { temperatureUnit } from '../../src/core/locale.js';
import { splitClock } from '../../src/pages/window-day.js';

/** The TV app's themes: id, label, swatch, and the scrim drawn over a photo. */
export const THEMES: [string, string, string, string][] = [
  ['night', 'Night', '#0b0d12', 'rgba(0,0,0,.55)'],
  ['frost', 'Frost', '#e9eef5', 'rgba(255,255,255,.22)'],
  ['warm', 'Warm', '#1d140c', 'rgba(40,20,0,.55)'],
  ['mono', 'Mono', '#000000', 'rgba(0,0,0,.8)'],
];

/** A theme's name in the admin's language (`admin.tv.theme.<id>`); an unknown one says its English. */
export function themeLabel(id: string): string {
  const key = `admin.tv.theme.${id}`;
  return hasMessage(key) ? t(key) : THEMES.find((entry) => entry[0] === id)?.[1] ?? id;
}

/** Today at `hour`:`minute`, for a sample line's time. */
function today(hour: number, minute = 0): Date {
  const at = new Date();
  at.setHours(hour, minute, 0, 0);
  return at;
}

/** A sample temperature (Celsius) in the house's unit, as a number: 54 in a Fahrenheit house, 12 elsewhere. */
function reading(celsius: number): string {
  return formatNumber(temperatureUnit() === 'F' ? Math.round(celsius * 9 / 5 + 32) : celsius);
}

/** The same with its degree sign: "54°". */
function degrees(celsius: number): string {
  return `${reading(celsius)}°`;
}

/**
 * The sample a preview draws, in the admin's language and the house's clock,
 * date and temperature unit (#332): the TV draws the house's own, so a
 * German house's preview says "14:05" and "Montag, 29. Dezember", not
 * "2:05" and "Monday, December 29".
 */
export function previewSample(now = new Date()) {
  // The TV's clock leaves the AM/PM marker off, wherever the language writes it.
  const time = splitClock(formatTime(now))[0];
  const date = now.toLocaleDateString(formatLocale(), { weekday: 'long', month: 'long', day: 'numeric' });
  const at = (hour: number, minute = 0) => shortTime(today(hour, minute));
  return {
    time,
    date,
    temperature: degrees(12),
    sky: t('admin.tv.preview.sample.cloudy'),
    highLow: t('admin.tv.preview.sample.highLow', { high: reading(14), low: reading(9) }),
    events: [
      t('admin.tv.preview.sample.event', { time: at(8), what: t('admin.tv.preview.sample.working', { name: 'Alex' }) }),
      t('admin.tv.preview.sample.event', { time: at(20), what: t('admin.tv.preview.sample.trash') }),
      t('admin.tv.preview.sample.event', { time: at(18, 30), what: t('admin.tv.preview.sample.dinner', { name: 'Sam' }) }),
    ],
    panel: [
      t('admin.tv.preview.sample.where', { name: 'Alex', room: t('admin.tv.preview.sample.office') }),
      t('admin.tv.preview.sample.locked'),
      t('admin.tv.preview.sample.fed', { time: at(7, 10) }),
    ],
    controls: [t('admin.tv.preview.sample.lights'), t('admin.tv.preview.sample.movie')],
  };
}

/** A small 16:9 picture of the home screen as the draft would draw it. */
export function TvPreview({ cfg, wallpaper, labels }: { cfg: TvConfig; wallpaper?: string; labels: Map<string, string> }) {
  const theme = THEMES.find((entry) => entry[0] === cfg.theme) ?? THEMES[0]!;
  const sample = previewSample();
  // Sample events, minus the ones this TV hides.
  const hide = (cfg.calendar_hide ?? []).map((word) => word.toLowerCase());
  const events = sample.events
    .filter((event) => !hide.some((word) => event.toLowerCase().includes(word)))
    .slice(0, 2);
  const style = {
    backgroundImage: wallpaper ? `url(${tvHub.imageUrl(wallpaper)})` : undefined,
    '--scrim': theme[3],
    '--acc': cfg.accent,
  } as React.CSSProperties;
  return (
    <div className={`hda-tvs-preview hda-tvs-preview--${cfg.theme}`} style={style} aria-label={t('admin.tv.preview')} role="img">
      <div className="hda-tvs-preview__scrim" />
      {cfg.layout !== 'minimal' && <div className="hda-tvs-preview__time">{sample.time}<small>{sample.date}</small></div>}
      {cfg.layout === 'minimal' && <div className="hda-tvs-preview__big">{sample.time}<small>{sample.temperature} {sample.sky}</small></div>}
      {cfg.layout !== 'minimal' && <div className="hda-tvs-preview__weather">☁ {sample.temperature}<small>{sample.highLow}</small></div>}
      {cfg.layout === 'frame' && (
        <div className="hda-tvs-preview__events">{events.map((event) => <span key={event}>{event}</span>)}</div>
      )}
      {cfg.layout === 'panel' && (
        <div className="hda-tvs-preview__panel">
          {sample.panel.map((line) => <span key={line}>● {line}</span>)}
          {sample.controls.map((control) => <span key={control} className="hda-tvs-preview__ctrl">{control}</span>)}
        </div>
      )}
      {cfg.layout !== 'minimal' && (
        <div className="hda-tvs-preview__apps">
          {(cfg.favorites ?? []).slice(0, 6).map((favorite, index) => (
            <span key={favorite.package} className={index === 0 ? 'is-focused' : undefined}>
              {labels.get(favorite.package) ?? favorite.package.split('.').slice(-2, -1)[0] ?? favorite.package}
            </span>
          ))}
          <span>{t('admin.tv.preview.allApps')}</span>
        </div>
      )}
    </div>
  );
}
