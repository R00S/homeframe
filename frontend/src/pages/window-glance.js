/**
 * The window's glance (pages/window.js): the clock, the day's lines (weather,
 * calendar, what is playing, family notes), the next hours on a big screen, and
 * the quiet row of the lock pill, the faces and the house menu's button.
 */

import { replaceKeyed } from '../core/list-change.js';
import { alertLine, alertsOf } from '../core/weather-alerts.js';
import { airLines } from './window-air.js';
import { energyLines } from './window-energy.js';
import { previewPins } from '../runtime/preview-pins.js';
import { settleRepaint } from '../core/motion.js';
import { el, setText } from '../core/dom.js';
import { formatTime, friendlyName, isolate } from '../core/format.js';
import { t, formatLocale } from '../core/i18n.js';
import { getNotes } from '../core/notes.js';
import { getPackages } from '../core/packages.js';
import { gameLines, getGames } from '../core/games.js';
import { haAway, needsHouse } from '../core/health.js';
import { pictureFor } from '../widgets/people.js';
import { extras, glyph, idOf, idsOf } from './window-common.js';
import {
  briefLeaveLine, briefNames, dayWeatherLine, hourStrip, isMorningFor, joinNames, leaveByLine, nextEventLines,
  countdownLines, packagesLine, personBriefLines, placeMarker, roomBriefLines, splitClock, todayLines, trashLine, tripLine, weatherLine, withBriefEvents,
} from './window-day.js';
import { faceCircle, lineWords } from './window-parts.js';
import { faceLeave, leaveLines, saidByLeave } from './window-leave.js';
import { contactName } from './window-sheet-values.js';
import { setDialTime } from './window-viz.js';

/**
 * The house's weather when the board names none: Home Assistant's default
 * Met.no entity (`weather.forecast_home`) when it has one, else its first
 * weather entity. It used to be that name or nothing, which is a new house's
 * name and not every house's.
 */
export function houseWeather(states = {}) {
  const ids = Object.keys(states ?? {}).filter((id) => id.startsWith('weather.')).sort();
  return ids.includes('weather.forecast_home') ? 'weather.forecast_home' : ids[0] ?? null;
}


/** The glance part of a window face: `w` is the face's shared state (pages/window.js). */
export function installGlance(w) {
  const { config, root, timeNode, ampmNode, dateNode, linesNode, hoursNode, quietNode } = w;

  function paintClock() {
    const now = new Date();
    const [time, ampm, before] = splitClock(formatTime(now));
    const turned = timeNode.textContent !== time;
    setText(timeNode, time);
    setText(ampmNode, ampm);
    placeMarker(ampmNode, timeNode, before);
    // The new minute into every buffer of the wall's swapchain (core/motion.js
    // settleRepaint): painted into one, the Pi 5 presented old and new digits
    // in turn, "11:00 11:01 11:00 11:01", until something else repainted the
    // corner (the kitchen, 2026-11-28 23:00). The saver's and ambient clocks
    // always did this; the window face's never had.
    if (turned) settleRepaint(timeNode.parentElement ?? timeNode);
    // The dial's hands (window-viz.js), drawn only where a theme shows the dial.
    if (turned) setDialTime(root, now);
    const morning = config.morning ?? { from: '05:00', until: '10:00' };
    const hhmm = now.toTimeString().slice(0, 5);
    // The brief's people by name: everyone in this room, or the one in front of it, or the phone's own.
    const name = joinNames(briefNames(w.brief));
    // The greeting is English (no catalog holds it yet): beside an Arabic
    // date it is isolated, so its words keep their order (format.js isolate;
    // a left-to-right page's line is unchanged).
    const greeting = previewPins().morning || (hhmm >= morning.from && hhmm < morning.until) ? ` · ${isolate(`Good morning${name ? `, ${name}` : ''}`)}` : '';
    setText(dateNode, now.toLocaleDateString(formatLocale(), { weekday: 'long', month: 'long', day: 'numeric' }) + greeting);
  }

  function line(iconName, text, mark = '') {
    return el('div', { class: ['hd-win__line', mark].filter(Boolean), children: [glyph(iconName), el('span', { text })] });
  }

  let machine = null;
  /* The weather line off this board (`weather.line: false`, or `weather: false`):
     its weather entity still feeds alerts and forecasts. */
  const hideWeather = config.weather === false || config.weather?.line === false;
  function paintLines(states) {
    const weatherId = idOf(config.weather) ?? w.live.dashboard?.chrome?.weather_entity ?? houseWeather(w.live.states);
    const out = [];
    const morning = isMorningFor(config, states);
    root.classList.toggle('is-morning', morning);
    if (morning && w.brief?.people?.length) {
      // Everyone in this room's brief together (both in bed in the bedroom),
      // named, in no more lines than one person's brief takes: six past the
      // weather on a big screen, four on the desk's.
      out.push(...roomBriefLines(w.brief, {
        dayWeather: dayWeatherLine(w.daily, w.hourly), budget: w.roomy() ? 6 : 4, events: w.events, states,
      }));
    } else if (morning && w.brief?.person) {
      // One person's morning brief (backend brief/): the server sends it only
      // to a screen in their room, one that recognized them, or their phone.
      out.push(...personBriefLines(w.brief, { dayWeather: dayWeatherLine(w.daily, w.hourly), count: w.roomy() ? 3 : 2, states }));
    } else if (morning) {
      // The morning brief: the day, not the hour. The house's brief adds the
      // events and leave-by of the people who share theirs on every screen.
      const day = dayWeatherLine(w.daily, w.hourly);
      if (day) out.push(['weather', day]);
      for (const text of todayLines(withBriefEvents(w.events, w.brief))) out.push(['calendar', text]);
      for (const id of idsOf(config.morning?.leave_by) ?? []) {
        const text = leaveByLine(id, states?.[id], new Date(), states);
        if (text) out.push(['car', text]);
      }
      for (const leave of w.brief?.leave_by ?? []) {
        // Said already, and counted down, by the event's own leave-by (below).
        if (saidByLeave(leave, w.leave)) continue;
        const text = briefLeaveLine(leave, new Date(), states);
        if (text) out.push(['car', text]);
      }
    } else {
      const weather = weatherLine(states?.[weatherId], w.hourly);
      if (weather && !hideWeather) out.push(['weather', weather]);
      // A big screen (the kitchen's and bedroom's 15") has room for more of
      // the day; the desk's 7" keeps one line of each.
      for (const next of nextEventLines(w.events, new Date(), w.roomy() ? 2 : 1)) out.push(['calendar', next]);
    }
    // A person's own brief already says when to leave for its first event: not twice.
    if (morning) {
      const theirs = [w.brief, ...(w.brief?.people ?? [])].flatMap((b) => b?.leave_by ?? []);
      const dupes = new Set(out.filter(([icon, text]) => icon === 'car'
        && theirs.some((leave) => saidByLeave(leave, w.leave) && text === briefLeaveLine(leave, new Date(), states))));
      for (let i = out.length - 1; i >= 0; i -= 1) if (dupes.has(out[i])) out.splice(i, 1);
    }
    // Leave-by for the next events with a place (window-leave.js, #349): a quiet
    // line after the weather an hour ahead, the first line from 15 minutes before.
    const leaving = leaveLines(w.leave, new Date(), {
      count: w.roomy() ? 2 : 1, only: w.brief?.person?.entity_id ?? '',
    });
    const afterWeather = out.findIndex(([icon]) => icon === 'weather') + 1;
    out.splice(afterWeather, 0, ...leaving.filter((l) => !l.lead).map((l) => l.entry));
    if (hideWeather) {
      for (let i = out.length - 1; i >= 0; i -= 1) if (out[i][0] === 'weather') out.splice(i, 1);
    }
    // An official weather alert (core/weather-alerts.js), under the weather.
    const alerts = alertsOf(states?.[weatherId]);
    const alertEntry = alerts.length ? ['alert', alertLine(alerts)] : null;
    if (alertEntry) out.splice(out.findIndex(([icon]) => icon === 'weather') + 1, 0, alertEntry);
    // The air, pollen and UV when they matter (window-air.js, #350), under the
    // weather and its alert; in the morning with the brief's for the day.
    const air = airLines(w.air, morning ? w.brief?.air : null, w.roomy() ? 2 : 1);
    if (air.length) {
      const after = Math.max(out.findIndex(([icon]) => icon === 'alert'), out.findIndex(([icon]) => icon === 'weather'));
      out.splice(after + 1, 0, ...air);
    }
    // A washer or dryer running, with how long it has left (#307): "Dryer 14 min",
    // from the same machines the done tile watches; timely, so ahead of the countdowns.
    // Its code is on demand: asked for once the board has a machine, then the lines again.
    const left = extras.loaded;
    machine ??= JSON.stringify(config).includes('"appliance"');
    if (left) for (const said of left.windowCountdowns(w, config, states)) out.push(['autorenew', said.text]);
    else if (machine) extras.load().then(() => paintLines(w.live.states), () => {});
    // The house's next trip, morning and evening: "Vietnam in 4 days".
    const trip = tripLine(w.trip, w.brief);
    if (trip) out.push(['airplane', trip]);
    // Birthdays and big days the household typed in (Household → Countdowns).
    for (const text of countdownLines(w.countdowns, w.roomy() ? 2 : 1)) out.push(['calendar', text]);
    // Trash day (Household → Countdowns → Trash day): the evening before and on the day.
    const trash = trashLine(w.trash);
    const trashEntry = trash ? [w.trash.recycling ? 'autorenew' : 'calendar', trash] : null;
    if (trashEntry) out.push(trashEntry);
    // Packages (#348, Household → Packages): one at the door, else today's.
    const packages = packagesLine(getPackages());
    const packagesEntry = packages ? ['package', packages.text] : null;
    if (packagesEntry) out.push(packagesEntry);
    // Playing now on the consoles (#342): "Robin is playing Astro Bot on the PS5".
    for (const text of gameLines(getGames(), w.roomy() ? 2 : 1)) out.push(['gamepad', text]);
    // Energy on the screens (#347): the car done charging and a good time to run
    // the dishwasher or laundry while they hold; in the morning, yesterday's use.
    for (const entry of energyLines(w.energyNow, morning ? w.brief?.energy : null).slice(0, w.roomy() ? 2 : 1)) out.push(entry);
    // Tonight's dinner from the meal plan (window-meals.js), morning and evening.
    for (const text of w.mealLines?.(morning) ?? []) out.push(['food', text]);
    // What this room is playing leads the lines, at rest too.
    const np = w.nowPlaying(states);
    if (np) out.unshift(['music', [np.title, np.artist].filter(Boolean).map(isolate).join(' · ')]);
    // Time to leave leads even that.
    out.unshift(...leaving.filter((l) => l.lead).map((l) => l.entry));
    // A short glass (800 x 480) holds one line at rest, and the rest were not drawn
    // (#262): a Severe or worse alert leads, else a package at the door (#348),
    // else trash day, else the usual lead.
    const urgent = (root.clientHeight || globalThis.innerHeight) < 560
      && (['extreme', 'severe'].includes(alerts[0]?.severity) ? alertEntry
        : packages?.porch ? packagesEntry : trashEntry);
    if (urgent) out.unshift(...out.splice(out.indexOf(urgent), 1));
    // Family notes, the same ones the TVs show (backend tv/notes.py): quiet
    // lines, newest first, two on a big screen and one on the desk's.
    // A note the brief already gave its person ("Alex: call the plumber") is not said twice.
    const briefNotes = !morning ? []
      : w.brief?.people?.length ? w.brief.people.flatMap((person) => person.notes ?? [])
      : w.brief?.person ? w.brief.notes ?? [] : [];
    const notes = getNotes().filter((item) => !briefNotes.some((text) => String(item.text).endsWith(text)));
    for (const item of notes.slice(0, w.roomy() ? 2 : 1)) out.push(['textBox', isolate(item.text)]);
    for (const extra of config.lines ?? []) {
      const s = states?.[extra.entity];
      const said = lineWords(s);
      if (said) out.push([extra.icon ?? 'clockOutline', `${isolate(extra.label ?? friendlyName(s, {}, extra.entity))} ${said}`]);
    }
    const hours = w.roomy() ? hourStrip(w.hourly) : [];
    if (w.changed('hours', JSON.stringify(hours))) {
      hoursNode.hidden = !hours.length;
      hoursNode.replaceChildren(...hours.map((h) => el('div', {
        class: 'hd-win__hour',
        children: [el('span', { text: h.at }), el('b', { text: h.temp }), ...(h.wet ? [el('small', { text: h.wet })] : [])],
      })));
    }
    if (!w.changed('lines', JSON.stringify(out))) return;
    linesNode.replaceChildren(...out.map(([icon, text, mark]) => line(icon, text, mark)));
  }

  function paintQuiet(states) {
    const peopleIds = idsOf(config.people) ?? Object.keys(states ?? {}).filter((id) => id.startsWith('person.'));
    const lockIds = idsOf(config.locks) ?? Object.keys(states ?? {}).filter((id) => id.startsWith('lock.'));
    const signature = JSON.stringify([
      w.alerts.filter((a) => !a.popup).map((a) => a.name || a.text),
      lockIds.map((id) => states?.[id]?.state),
      peopleIds.map((id) => [states?.[id]?.state, pictureFor(id, states?.[id]), faceLeave(w.leave, id)?.text]),
      haAway(),
    ]);
    if (!w.changed('quiet', signature)) return;
    const locks = idsOf(config.locks) ?? Object.keys(states ?? {}).filter((id) => id.startsWith('lock.'));
    // A lock is open when unlocked; a garage door (a cover) when it is not shut; a
    // door or gate contact when it reads on. The contacts were the old boards'
    // "Doors & gates": the window left them out and an open gate said "All
    // secure" (2026-10-28).
    const isOpen = (id) => (id.startsWith('cover.')
      ? !['closed', 'closing', 'unavailable', 'unknown'].includes(states?.[id]?.state)
      : id.startsWith('binary_sensor.') ? states?.[id]?.state === 'on'
      : states?.[id]?.state === 'unlocked');
    const open = locks.filter(isOpen);
    const openText = (id) => (id.startsWith('cover.')
      ? t('glance.open', { name: friendlyName(states[id], {}, id).replace(/^garage door garage door$/i, 'Garage door') })
      : id.startsWith('binary_sensor.') ? t('glance.open', { name: contactName(states[id], id) })
      : t('glance.unlocked', { name: friendlyName(states[id], {}, id).replace(/ lock$/i, '') }));
    const known = locks.filter((id) => states?.[id] && states[id].state !== 'unavailable');
    const needs = w.alerts.filter((a) => !a.popup);
    const pill = needs.length
      ? el('button', {
          class: ['hd-win__pill', 'is-attention'],
          attrs: { type: 'button', 'data-control': '' },
          children: [glyph('alert'), el('span', {
            text: t('glance.attention', { name: needs[0].name || needs[0].text, more: needs.length - 1 }),
          })],
          on: { click: w.openAttention },
        })
      /* Home Assistant away (#180): the doors' states are the last it sent,
       * and "All secure" from before is a claim nobody can make now. Unknown,
       * said calmly: its own words and glyph and a dashed edge (not color
       * alone), the reason as its description; a press opens the doors' sheet,
       * which says why. Back to the truth when Home Assistant is. */
      : known.length && haAway() && needsHouse(locks)
      ? el('button', {
          class: ['hd-win__pill', 'is-unknown'],
          attrs: { type: 'button', 'data-control': '', 'aria-description': t('house.away') },
          children: [glyph('helpCircle'), el('span', { text: t('glance.unknown') })],
          on: { click: w.openLocks },
        })
      : known.length
      ? el('button', {
          class: ['hd-win__pill', open.length ? 'is-attention' : 'is-ok'],
          attrs: { type: 'button', 'data-control': '' },
          children: [glyph(open.length ? 'lockOpen' : 'shieldHome'),
            el('span', { text: open.length ? openText(open[0]) : t('glance.allSecure') })],
          on: { click: w.openLocks },
        })
      : null;
    const everyone = idsOf(config.people) ?? Object.keys(states ?? {}).filter((id) => id.startsWith('person.'));
    // As many faces as the corner holds, whoever is home first, the rest a "+N"
    // that opens People: eight faces ran the row over the clock on the bedside
    // and squeezed the pill and ⋮ to slivers on a phone (UI sign-off, edge house).
    // And by the glass's width: faces are a finger wide (66 px on a 5-inch panel), and six
    // of them with the pill and the menu ran the row off an 800 px glass (#208).
    const narrow = (w.root?.clientWidth || globalThis.innerWidth || 1280) < 900;
    const room = w.phone || narrow ? 2 : w.roomy() && config.face !== 'bedside' ? 6 : 3;
    const ordered = everyone.length > room
      ? [...everyone].sort((a, b) => (states?.[b]?.state === 'home') - (states?.[a]?.state === 'home'))
      : everyone;
    const people = ordered.slice(0, room);
    const more = everyone.length - people.length;
    const faces = people.map((id) => {
      const s = states?.[id];
      const name = w.personName(id, s);
      const img = w.faceImage(id, s);
      // Time to leave for their next event (window-leave.js): "12 min", then "Go".
      const leave = faceLeave(w.leave, id);
      const badge = leave ? el('span', { class: ['hd-win__face-leave', `is-${leave.stage}`], text: leave.text, attrs: { 'aria-hidden': 'true' } }) : null;
      return el('button', {
        class: ['hd-win__face', s?.state === 'home' ? 'is-home' : 'is-away', leave ? 'is-leaving' : ''].filter(Boolean),
        attrs: {
          type: 'button', 'data-control': '', 'data-key': `face:${id}`,
          title: `${isolate(name)} · ${s?.state === 'home' ? 'home' : 'away'}${leave ? ` · ${leave.label}` : ''}`,
          ...(leave ? { 'aria-description': leave.label } : {}),
        },
        children: [faceCircle([img]), badge].filter(Boolean),
        on: { click: () => w.openPeople() },
      });
    });
    if (more > 0) {
      faces.push(el('button', {
        class: ['hd-win__face', 'is-more'],
        attrs: { type: 'button', 'data-control': '', 'aria-label': `${more} more people`, 'data-key': 'face:more' },
        children: [faceCircle([el('span', { text: `+${more}` })])],
        on: { click: () => w.openPeople() },
      }));
    }
    // Who's home, as a fan: somebody coming home fans out from beside the
    // face before them and the rest make room, rather than the row redrawing
    // round them (#373). The same faces in the same order move nothing.
    if (pill) pill.dataset.key = 'pill';
    if (w.moreButton) w.moreButton.dataset.key = 'menu';
    replaceKeyed(quietNode, [pill, ...faces, w.moreButton], { enter: 'fan' });
  }

  async function refreshForecast() {
    const weatherId = idOf(config.weather) ?? w.live.dashboard?.chrome?.weather_entity ?? houseWeather(w.live.states);
    // Both at once: one after the other, the day's high and low came a round
    // trip after the hours, and the weather line was drawn twice.
    const read = async (type) => {
      try {
        return await w.live.api?.getForecast?.(weatherId, type) ?? [];
      } catch {
        return [];
      }
    };
    [w.hourly, w.daily] = await Promise.all([read('hourly'), read('daily')]);
    paintLines(w.live.states);
  }

  async function refreshEvents() {
    const now = new Date();
    try {
      w.events = await w.live.api?.getCalendarEvents?.(
        config.calendars ?? [], now, new Date(now.getTime() + 2 * 86400_000),
      ) ?? [];
    } catch {
      w.events = [];
    }
    paintLines(w.live.states);
  }

  /* The brief for this screen (backend brief/): whose it is is the server's
   * call, from who is in the room or in front of the screen. Read with the
   * calendar, on wake, and when a face is recognized. */
  async function refreshBrief() {
    if (typeof w.live.api?.brief !== 'function') return;
    w.brief = await w.live.api.brief();
    paintClock();
    paintLines(w.live.states);
  }

  /* The trip countdown (backend trips/): the same line every screen says. Read
   * with the calendar and on wake; the server keeps its own read, so this is cheap. */
  async function refreshTrip() {
    const api = w.live.api;
    if (typeof api?.trip !== 'function') return;
    // Asked together, so they go out as one request with the board's other
    // reads (runtime/api.js readsTogether): one after another they were three
    // more requests on a kitchen wall's start, each a round trip behind the last.
    const ask = (name, kept) => (typeof api[name] === 'function' ? api[name]() : kept);
    [w.trip, w.countdowns, w.trash, w.air] = await Promise.all([
      api.trip(), ask('countdowns', w.countdowns), ask('trashDay', w.trash), ask('air', w.air),
    ]);
    paintLines(w.live.states);
  }

  /* Leave-by for calendar events (backend leave/): read every couple of minutes
   * and on wake; the server works it out on its own clock, so asking is cheap.
   * The lines and the faces count down from it between reads. */
  async function refreshLeave() {
    const api = w.live.api;
    if (typeof api?.leaveBy !== 'function') return;
    // Together, as the trip's are (refreshTrip).
    const [got, , , energy] = await Promise.all([
      api.leaveBy(), w.refreshPackages?.(), w.refreshGames?.(),
      typeof api.energyNow === 'function' ? api.energyNow() : w.energyNow,
    ]);
    w.leave = Array.isArray(got) ? got : [];
    w.energyNow = energy;
    paintLines(w.live.states);
    paintQuiet(w.live.states);
  }

  Object.assign(w, { paintClock, paintLines, paintQuiet, refreshForecast, refreshEvents, refreshBrief, refreshTrip, refreshLeave });
}
