import { describe, expect, it } from 'vitest';
import { parseState } from '../src/focus/bestie';
import { AwayMeter, judge, type BestieState } from '../src/focus/judge';

const SELF = ['localhost:5173', 'localhost'];
const st = (o: Partial<BestieState>): BestieState => ({ browser: true, fresh: true, idle: 0, app: 'chrome', site: null, title: '', cat: 'browsing', ...o });

describe('judge', () => {
  it('treats work elsewhere as focus', () => {
    expect(judge(st({ app: 'code', cat: 'coding' }), SELF).kind).toBe('focus');
    expect(judge(st({ site: 'docs.google.com', cat: 'school' }), SELF).kind).toBe('focus');
    expect(judge(st({ site: 'claude.ai', cat: 'ai' }), SELF).kind).toBe('focus');
  });
  it('treats video, social and games as distractions', () => {
    expect(judge(st({ site: 'youtube.com', title: 'cat compilation', cat: 'video' }), SELF).kind).toBe('distracted');
    expect(judge(st({ site: 'reddit.com', cat: 'social' }), SELF).kind).toBe('distracted');
    expect(judge(st({ app: 'steam', cat: 'games' }), SELF).kind).toBe('distracted');
  });
  it('lets study videos through', () => {
    expect(judge(st({ site: 'youtube.com', title: 'AP Gov Unit 2 review', cat: 'video' }), SELF).kind).toBe('focus');
    expect(judge(st({ site: 'youtube.com', title: 'Calculus lecture 4', cat: 'video' }), SELF).kind).toBe('focus');
  });
  it('is neutral for chat, music and unknown pages', () => {
    expect(judge(st({ site: 'discord.com', cat: 'chat' }), SELF).kind).toBe('neutral');
    expect(judge(st({ site: 'open.spotify.com', cat: 'music' }), SELF).kind).toBe('neutral');
    expect(judge(st({ cat: 'other', app: 'notepad' }), SELF).kind).toBe('neutral');
    expect(judge(st({ cat: null }), SELF).kind).toBe('neutral');
  });
  it('is here on its own page, away when Bestie has no fresh look', () => {
    expect(judge(st({ site: 'localhost:5173', cat: 'coding' }), SELF).kind).toBe('here');
    expect(judge(st({ fresh: false }), SELF).kind).toBe('away');
  });
  it('reads the title when the extension has not given a site', () => {
    expect(judge(st({ site: null, title: 'Funny cats - YouTube', cat: 'browsing' }), SELF).kind).toBe('distracted');
    expect(judge(st({ site: null, title: 'Report draft', cat: 'browsing' }), SELF).kind).toBe('neutral');
  });
});

describe('AwayMeter', () => {
  const run = (m: AwayMeter, kind: Parameters<AwayMeter['step']>[1], from: number, secs: number): boolean => {
    let over = false;
    for (let s = 0; s <= secs; s++) over = m.step(from + s * 1000, kind);
    return over;
  };
  it('never runs out while working elsewhere', () => {
    expect(run(new AwayMeter(), 'focus', 1_000, 3 * 3600)).toBe(false);
  });
  it('runs out within a few seconds on a distraction', () => {
    const m = new AwayMeter();
    expect(run(m, 'distracted', 1_000, 1)).toBe(false);
    expect(run(m, 'distracted', 3_000, 3)).toBe(true);
  });
  it('gives places it cannot place about five minutes', () => {
    const m = new AwayMeter();
    expect(run(m, 'neutral', 1_000, 280)).toBe(false);
    expect(run(m, 'neutral', 282_000, 40)).toBe(true);
  });
  it('forgives a short glance that is followed by real work', () => {
    const m = new AwayMeter();
    expect(run(m, 'distracted', 1_000, 1)).toBe(false); // 1 s of video
    run(m, 'focus', 3_000, 5); // back to work pays it off
    expect(run(m, 'distracted', 9_000, 1)).toBe(false); // another glance is a fresh start
  });
  it('keeps the old rule without Bestie', () => {
    const m = new AwayMeter();
    expect(run(m, 'unknown', 1_000, 1)).toBe(false);
    expect(run(m, 'unknown', 3_000, 2)).toBe(true);
  });
  it('does not invent minutes when a background timer was frozen', () => {
    const m = new AwayMeter();
    m.step(1_000, 'neutral');
    expect(m.step(3_600_000, 'neutral')).toBe(false); // one step counts at most 65 s
    expect(m.step(7_200_000, 'neutral')).toBe(false);
  });
});

describe('parseState', () => {
  const body = { ok: true, app: 'bestie', browser: true, fresh: true, idle: 3, front: 'chrome', site: 'youtube.com', title: 'x', cat: 'video' };
  it('reads a good answer', () => {
    expect(parseState(body)).toEqual({ browser: true, fresh: true, idle: 3, app: 'chrome', site: 'youtube.com', title: 'x', cat: 'video' });
  });
  it('rejects anything that is not Bestie', () => {
    expect(parseState(null)).toBeNull();
    expect(parseState({ ...body, app: 'other' })).toBeNull();
    expect(parseState({ ...body, ok: false })).toBeNull();
  });
});
