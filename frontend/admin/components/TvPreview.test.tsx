/**
 * The TV preview's sample in the admin's language and the house's clock,
 * date and temperature unit (#332): it used to draw "Monday, December 29",
 * "54° Cloudy" and "Dinner with Sam" on every house.
 */
import { render } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import type { TvConfig } from '../tvhub';
import { registerCatalog, setLocale } from '../../src/core/i18n.js';
import { _resetClockFormat } from '../../src/core/format.js';
import { _resetLocale, applyHouseLanguage } from '../../src/core/locale.js';
import adminWords from '../../src/i18n/en/admin';
import { translatedAdmin } from '../../src/i18n/translated-admin';
import { TvPreview, previewSample } from './TvPreview';

const AT = new Date(2026, 11, 28, 14, 5);
const cfg = (layout: string): TvConfig => ({ layout, theme: 'night', accent: '#ff8800' } as TvConfig);

beforeAll(() => {
  registerCatalog('en', adminWords);
  registerCatalog('de', translatedAdmin('de'));
  registerCatalog('ar', translatedAdmin('ar'));
});

afterEach(async () => {
  _resetLocale();
  _resetClockFormat();
  await setLocale('en-US');
});

describe('the TV preview sample', () => {
  it('says a US house its 12-hour clock, its date and Fahrenheit', () => {
    const sample = previewSample(AT);
    expect(sample.time).toBe('2:05');
    expect(sample.date).toBe('Monday, December 28');
    expect(sample.temperature).toBe('54°');
    expect(sample.highLow).toBe('H 57 · L 48');
    expect(sample.sky).toBe('Cloudy');
    expect(sample.events[0]).toBe('8 AM Alex working');
    expect(sample.events[2]).toBe('6:30 PM Dinner with Sam');
  });

  it('says a German house its 24-hour clock, its date, Celsius and its words', async () => {
    await applyHouseLanguage({ locale: 'de-DE', hour12: null });
    const sample = previewSample(AT);
    expect(sample.time).toBe('14:05');
    expect(sample.date).toBe('Montag, 28. Dezember');
    expect(sample.temperature).toBe('12°');
    expect(sample.highLow).toBe('H 14 · T 9');
    expect(sample.events[0]).toBe('08:00 Alex arbeitet');
    expect(sample.events[2]).toBe('18:30 Abendessen mit Sam');
  });

  it('keeps the house\'s own clock and unit over the language\'s', async () => {
    await applyHouseLanguage({ locale: 'de-DE', hour12: true, temperature_unit: 'F' });
    const sample = previewSample(AT);
    expect(sample.time).toMatch(/^2:05$/);
    expect(sample.temperature).toBe('54°');
  });

  it('draws no English on a German or an Arabic house, in every layout', async () => {
    for (const locale of ['de-DE', 'ar']) {
      await applyHouseLanguage({ locale });
      for (const layout of ['frame', 'panel', 'minimal']) {
        const view = render(<TvPreview cfg={cfg(layout)} labels={new Map()} />);
        expect(view.container.textContent).not.toMatch(/Cloudy|working|Trash|Dinner|Front door|Dogs fed|Lights|Movie mode|Office|Monday|Tuesday|December|January| [AP]M\b/);
        view.unmount();
      }
    }
  });

  it('hides the sample events the TV hides, in the language they are said in', async () => {
    await applyHouseLanguage({ locale: 'de-DE' });
    const view = render(<TvPreview cfg={{ ...cfg('frame'), calendar_hide: ['müll'] }} labels={new Map()} />);
    const events = view.container.querySelector('.hda-tvs-preview__events')!;
    expect(events.textContent).toContain('Alex arbeitet');
    expect(events.textContent).not.toContain('Müll');
  });
});
