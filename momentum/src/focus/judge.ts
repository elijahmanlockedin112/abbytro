/**
 * Decides whether what is in front of the user counts as work toward their goal, from what Bestie
 * (the desktop companion) reports about the focused window and tab. Pure functions only, so the
 * rules are easy to test and tune. Everything here is free; the one paid step (asking an AI about
 * a page the rules cannot place) lives in taskJudge.ts and is rare by design.
 */

/** What Bestie's /focus endpoint says. `cat` is Bestie's own bucket for the thing in front of you. */
export interface BestieState {
  /** Bestie's browser extension is connected, so `site` is known for browser tabs. */
  browser: boolean;
  /** False when you are away from the computer (or Bestie has no fresh look yet). */
  fresh: boolean;
  /** Seconds since your last keyboard or mouse input. */
  idle: number;
  app: string | null;
  site: string | null;
  title: string | null;
  cat: string | null;
}

export type Kind = 'here' | 'focus' | 'neutral' | 'checking' | 'offtask' | 'distracted' | 'zoned' | 'away';

export interface Verdict {
  kind: Kind;
  /** Short, human wording for the status line, e.g. "YouTube". */
  thing: string;
  /** Set when the rules could not place this page and the goal is set: ask the AI about `key`. */
  ask?: boolean;
  key?: string;
}

/** What has already been decided about pages for this goal (remembered, so each page costs at most one question). */
export interface Memo {
  get(key: string): 'on' | 'off' | undefined;
  /** True while the AI cannot be asked (Bestie has no key, hit a limit, or is over budget): fall back to the free rules. */
  readonly unavailable: boolean;
  /** Bestie may look inside the page or window (its text and a screenshot) when it is asked. */
  readonly peek: boolean;
  /** What the last answer for this page said and what it was based on, if it came from a question. */
  detail?(key: string): { why: string; looked: string } | undefined;
}

/** Buckets that are work by default when there is no goal to compare against. */
const WORK = new Set(['coding', 'school', 'ai', 'files']);
/** Buckets that pull you out of the trip. */
const DRIFT = new Set(['video', 'social', 'games']);
/** Buckets the free rules can decide without asking: never work unless the goal says so. */
const NOT_WORK = new Set(['chat']);
/** Buckets worth asking about when a goal is set. */
const ASKABLE = new Set(['coding', 'school', 'ai', 'files', 'browsing', 'other']);

/** A video that is study material, not entertainment. Deliberately narrow: a wrong "study" is worse than a wrong "video". */
const STUDY_TITLE = /\b(lecture|tutorial|course|lesson|crash course|khan academy|study|homework|worksheet|unit \d+|chapter \d+|ap (gov|bio|chem|calc|world|us|psych|stats|lang|lit|macro|micro|physics|cs)\w*)\b/i;

/** Browser window with no known site (extension not connected): the tab title is all we have. */
const TITLE_DRIFT = /(^|\s[-–—|]\s)(youtube|netflix|twitch|reddit|tiktok|instagram|facebook|twitter|x|snapchat|pinterest)(\s|$)|\b(reddit|tiktok|instagram|netflix|twitch)\b/i;

const BROWSERS = new Set(['chrome', 'msedge', 'brave', 'firefox', 'opera', 'vivaldi', 'arc']);

const STOP = new Set(
  'the and for with from that this into over about your you are was were will have has had not but all any can our out use get got make made need want write wrote finish finishing finished work working study studying read reading do doing done my on of to in at it is be an a up some more most just then than them they their what when where which who how why'.split(' '),
);

/** Words in the goal worth matching against what is open (e.g. "AP Gov essay" -> ap, gov, essay). */
export function goalWords(goal: string): string[] {
  const words = goal
    .toLowerCase()
    .split(/[^a-z0-9+#]+/)
    .filter((w) => w.length >= 3 && !STOP.has(w));
  if (/\bap\b/i.test(goal)) words.push('ap');
  return [...new Set(words)];
}

/** The same goal written two ways should find the same remembered answers. */
export const normalizeGoal = (goal: string): string => goalWords(goal).sort().join(' ');

/** Does anything open mention a word from the goal? A strong, free sign it is on task. */
export function mentionsGoal(s: BestieState, goal: string): boolean {
  const words = goalWords(goal);
  if (!words.length) return false;
  const hay = `${s.site ?? ''} ${s.title ?? ''} ${s.app ?? ''}`.toLowerCase();
  return words.some((w) => (w === 'ap' ? /\bap\b/.test(hay) : hay.includes(w)));
}

/** One page's identity for remembering answers: where it is and what it is called, without counters like "(7)". */
export function taskKey(s: BestieState): string {
  const where = (s.site || s.app || '?').toLowerCase().replace(/^www\./, '');
  const title = (s.title || '').toLowerCase().replace(/^\(\d+\+?\)\s*/, '').replace(/\s+/g, ' ').slice(0, 70);
  return `${where}|${title}`;
}

/** Seconds without input before it counts as zoning out. Reading and watching a study video get longer. */
export function zoneLimit(s: BestieState): number {
  const cat = s.cat || 'other';
  if (cat === 'video' && STUDY_TITLE.test(s.title || '')) return Infinity;
  if (cat === 'school' || cat === 'ai' || cat === 'files') return 480;
  return 240;
}

export function judge(s: BestieState, selfHosts: readonly string[], goal = '', memo?: Memo): Verdict {
  const thing = (s.site || s.app || 'something else').replace(/^www\./, '');
  if (!s.fresh) return { kind: 'away', thing: 'away' };
  // Zoning out is about you, not the page: it counts even while you sit on Momentum.
  if (s.idle >= zoneLimit(s)) return { kind: 'zoned', thing };
  if (s.site && selfHosts.includes(s.site.toLowerCase())) return { kind: 'here', thing: 'Momentum' };
  if (s.app === 'bestie') return { kind: 'neutral', thing: 'Bestie' };

  const hasGoal = goalWords(goal).length > 0;
  let cat = s.cat || 'other';
  const title = s.title || '';
  if (cat === 'browsing' && !s.site && s.app && BROWSERS.has(s.app) && TITLE_DRIFT.test(title)) cat = 'video';

  // The goal wins: if what you have open mentions it, that is work (so "email" as a goal makes email work).
  if (hasGoal && mentionsGoal(s, goal)) return { kind: 'focus', thing };
  if (cat === 'video' && STUDY_TITLE.test(title)) return { kind: 'focus', thing: `${thing} (studying)` };
  if (cat === 'music') return { kind: 'neutral', thing };

  // With a goal and a way to ask, what is actually on the page decides, not the site's name: the same
  // YouTube or ChatGPT can be work or a distraction. Until Bestie has looked, the verdict is "checking".
  const lookable = DRIFT.has(cat) || NOT_WORK.has(cat) || ASKABLE.has(cat);
  if (hasGoal && memo && !memo.unavailable && lookable && (memo.peek || ASKABLE.has(cat))) {
    const key = taskKey(s);
    const known = memo.get(key);
    if (known === 'on') return { kind: 'focus', thing, key };
    if (known === 'off') return { kind: DRIFT.has(cat) ? 'distracted' : 'offtask', thing, key };
    return { kind: 'checking', thing, ask: true, key };
  }

  // No goal, or no way to ask: the free rules of thumb.
  if (DRIFT.has(cat)) return { kind: 'distracted', thing };
  if (hasGoal && NOT_WORK.has(cat)) return { kind: 'offtask', thing };
  return { kind: WORK.has(cat) ? 'focus' : 'neutral', thing };
}

/**
 * How long you can be away from the page, per kind of place, before it counts as a pull-over.
 * Working elsewhere never does; a distraction does after a moment; things that are not your goal
 * get a short while; unplaced pages and idle browsing get a couple of minutes; `unknown`
 * (no Bestie) is the old rule: any leaving counts.
 */
export const BUDGET_MS: Record<Kind | 'unknown', number> = {
  here: Infinity,
  focus: Infinity,
  neutral: 300_000,
  /** Bestie is looking at the page; long enough for the question to come back, short enough that real drifting still counts. */
  checking: 75_000,
  offtask: 20_000,
  distracted: 2_500,
  zoned: 2_500,
  away: 10_000,
  unknown: 2_500,
};

/**
 * Adds up time spent in each kind of place while away. Time in any other kind pays the
 * balance down, so a two-second glance at a video does not add up over a long trip.
 * A step is capped so a throttled background timer cannot invent minutes.
 */
export class AwayMeter {
  private last = 0;
  private readonly spent: Record<string, number> = {};

  constructor(private readonly cap = 65_000) {}

  /** Record that `kind` was in front since the last call. Returns true once its budget is used up. */
  step(now: number, kind: Kind | 'unknown'): boolean {
    const dt = this.last ? Math.min(Math.max(0, now - this.last), this.cap) : 0;
    this.last = now;
    for (const k of Object.keys(this.spent)) if (k !== kind) this.spent[k] = Math.max(0, this.spent[k] - dt);
    this.spent[kind] = (this.spent[kind] ?? 0) + dt;
    return this.over();
  }

  over(): boolean {
    return Object.entries(this.spent).some(([k, ms]) => ms >= BUDGET_MS[k as Kind | 'unknown']);
  }
}
