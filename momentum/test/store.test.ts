import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, sanitizeSettings } from '../src/storage/store';

describe('sanitizeSettings', () => {
  it('fills defaults and clamps bad values', () => {
    expect(sanitizeSettings(null)).toEqual(DEFAULT_SETTINGS);
    const s = sanitizeSettings({ theme: 'nope', speed: 99, volume: -1, rests: { maxLegMin: 'x' } });
    expect(s.theme).toBe(DEFAULT_SETTINGS.theme);
    expect(s.speed).toBe(2.5);
    expect(s.volume).toBe(0);
    expect(s.rests.maxLegMin).toBe(50);
  });
  it('lets Bestie look inside pages by default, unless turned off', () => {
    expect(sanitizeSettings({}).peek).toBe(true);
    expect(sanitizeSettings({ peek: false }).peek).toBe(false);
  });
  it('keeps Bestie on by default and respects an explicit off', () => {
    expect(sanitizeSettings({}).bestie).toBe(true);
    expect(sanitizeSettings({ bestie: false }).bestie).toBe(false);
    expect(sanitizeSettings({ bestie: 'no' }).bestie).toBe(true);
  });
});
