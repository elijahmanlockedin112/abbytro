import { normalizeGoal, taskKey, type BestieState, type Memo, type Verdict } from './judge';

/** Bestie asks Claude Haiku (through its own capped, logged connection) whether what is open counts as work toward the goal. */
export const JUDGE_URL = 'http://127.0.0.1:47823/judge';

/** A page must have been in front this long before it is worth a question: flicking past costs nothing. */
export const DWELL_MS = 8_000;
/** At most one question per minute, however much you switch. */
export const MIN_GAP_MS = 60_000;
/** After a refusal (no key, a limit, over budget) leave the AI alone for a while and use the free rules. */
export const COOLDOWN_MS = 5 * 60_000;
/**
 * An answer holds this long. The same site can be work one minute and not the next (a chat about the
 * goal, then a chat about something else), so answers are not kept for good.
 */
export const ANSWER_TTL_MS = 20 * 60_000;

const STORE_KEY = 'momentum.tasks.v2';
const MAX_KEYS = 120;
const MAX_GOALS = 20;

/** key -> when it was decided */
interface Saved {
  on: Record<string, number>;
  off: Record<string, number>;
}
type Store = Record<string, Saved>;

function load(): Store {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY) ?? '{}');
    return raw && typeof raw === 'object' ? (raw as Store) : {};
  } catch {
    return {};
  }
}

function save(s: Store): void {
  try {
    const goals = Object.keys(s);
    for (const g of goals.slice(0, Math.max(0, goals.length - MAX_GOALS))) delete s[g];
    localStorage.setItem(STORE_KEY, JSON.stringify(s));
  } catch {
    // Storage blocked: the answers only last for this visit.
  }
}

const recent = (m: Map<string, number>): Record<string, number> => Object.fromEntries([...m].slice(-MAX_KEYS));
const toMap = (r: unknown): Map<string, number> =>
  new Map(Object.entries(r && typeof r === 'object' ? (r as Record<string, unknown>) : {}).filter(([, t]) => typeof t === 'number') as [string, number][]);

export interface JudgeReply {
  ok: boolean;
  onTask?: boolean;
  why?: string;
  /** What Bestie actually looked at: the page text, the screen, or just the title. */
  looked?: string;
  reason?: string;
}

/**
 * Remembers what counts as work for the current goal, and asks Bestie about pages nobody has decided
 * yet. Answers are kept per goal for a while, so a page you stay on costs one question, not many.
 */
export class TaskJudge implements Memo {
  private goal = '';
  private goalKey = '';
  private on = new Map<string, number>();
  private off = new Map<string, number>();
  private cur: string | null = null;
  private since = 0;
  private lastAsk = 0;
  private busy = false;
  private blockedUntil = 0;
  /** Let Bestie look inside the page or window, not just at its name. */
  peek = true;
  /** What the last answer said and what it was based on, for the status line. */
  lastWhy = '';
  lastLooked = '';
  private readonly notes = new Map<string, { why: string; looked: string }>();

  /** What the answer for this page said and what it was based on (in memory only). */
  detail(key: string): { why: string; looked: string } | undefined {
    return this.notes.get(key);
  }

  constructor(
    private readonly ask: (body: Record<string, string | boolean>) => Promise<JudgeReply> = postJudge,
    private readonly now: () => number = Date.now,
  ) {}

  setGoal(goal: string): void {
    const g = goal.trim();
    if (g === this.goal) return;
    this.goal = g;
    this.goalKey = normalizeGoal(g);
    const saved = this.goalKey ? load()[this.goalKey] : undefined;
    this.on = toMap(saved?.on);
    this.off = toMap(saved?.off);
    this.cur = null;
  }

  get unavailable(): boolean {
    return this.now() < this.blockedUntil;
  }

  get(key: string): 'on' | 'off' | undefined {
    const t = this.now();
    const fresh = (at: number | undefined): boolean => at !== undefined && t - at < ANSWER_TTL_MS;
    if (fresh(this.on.get(key))) return 'on';
    if (fresh(this.off.get(key))) return 'off';
    return undefined;
  }

  /**
   * Call about once a second while a trip is driving, with what the rules said about the current page.
   * Decides whether it is time to ask; returns the question when it fires (for tests), else null.
   */
  observe(state: BestieState, verdict: Verdict): Promise<void> | null {
    if (!verdict.ask || !verdict.key || !this.goal) {
      this.cur = null;
      return null;
    }
    const t = this.now();
    if (verdict.key !== this.cur) {
      this.cur = verdict.key;
      this.since = t;
    }
    if (this.busy || this.unavailable) return null;
    if (t - this.since < DWELL_MS || t - this.lastAsk < MIN_GAP_MS) return null;
    this.lastAsk = t;
    this.busy = true;
    const key = taskKey(state);
    return this.ask({ goal: this.goal, app: state.app ?? '', site: state.site ?? '', title: state.title ?? '', deep: this.peek })
      .then((r) => {
        if (r.ok && typeof r.onTask === 'boolean') {
          const at = this.now();
          const [yes, no] = r.onTask ? [this.on, this.off] : [this.off, this.on];
          yes.delete(key);
          yes.set(key, at);
          no.delete(key);
          this.lastWhy = r.why ?? '';
          this.lastLooked = r.looked ?? '';
          this.notes.set(key, { why: this.lastWhy, looked: this.lastLooked });
          this.persist();
        } else {
          this.blockedUntil = this.now() + COOLDOWN_MS;
        }
      })
      .catch(() => {
        this.blockedUntil = this.now() + COOLDOWN_MS;
      })
      .finally(() => {
        this.busy = false;
      });
  }

  private persist(): void {
    if (!this.goalKey) return;
    const s = load();
    delete s[this.goalKey]; // re-insert so the most recent goals are the ones kept
    s[this.goalKey] = { on: recent(this.on), off: recent(this.off) };
    save(s);
  }
}

async function postJudge(body: Record<string, string | boolean>): Promise<JudgeReply> {
  const ctrl = new AbortController();
  // Reading a page or the screen and asking the model can take a few seconds.
  const kill = window.setTimeout(() => ctrl.abort(), 30_000);
  try {
    const res = await fetch(JUDGE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
      signal: ctrl.signal,
    });
    const j = (await res.json()) as JudgeReply;
    return res.ok && j && typeof j === 'object' ? j : { ok: false, reason: `status ${res.status}` };
  } finally {
    window.clearTimeout(kill);
  }
}
