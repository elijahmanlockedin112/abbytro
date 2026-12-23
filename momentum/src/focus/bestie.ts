import type { BestieState } from './judge';

/** Bestie's browser bridge listens here. /focus answers only to pages on its short allow-list (this app's origins). */
export const BESTIE_URL = 'http://127.0.0.1:47823/focus';

const OK_MS = 1500;
const BACKOFF_MS = 15_000;
const TIMEOUT_MS = 1500;
/** Bestie restarting, or a slow answer, must not read as "no Bestie": keep the last answer this long. */
const OUTAGE_MS = 90_000;

const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

/** Parse the /focus body defensively; anything unexpected means "no usable answer". */
export function parseState(raw: unknown): BestieState | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (o.ok !== true || o.app !== 'bestie') return null;
  return {
    browser: o.browser === true,
    fresh: o.fresh === true,
    idle: typeof o.idle === 'number' && Number.isFinite(o.idle) ? o.idle : 0,
    app: str(o.front),
    site: str(o.site),
    title: str(o.title),
    cat: str(o.cat),
  };
}

/**
 * Polls Bestie for what is in front of the user. `state` is null whenever Bestie is not running,
 * is not answering, or refuses this page, so callers fall back to plain tab focus.
 */
export class BestieLink {
  state: BestieState | null = null;
  private timer = 0;
  private fails = 0;
  private okAt = 0;
  private running = false;

  constructor(
    private readonly enabled: () => boolean,
    private readonly url = BESTIE_URL,
  ) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    void this.poll();
  }

  /** Settings changed: poll right away instead of waiting out a back-off. */
  nudge(): void {
    window.clearTimeout(this.timer);
    this.fails = 0;
    if (this.running) void this.poll();
  }

  private async poll(): Promise<void> {
    if (!this.enabled()) {
      this.state = null;
    } else {
      const ctrl = new AbortController();
      const kill = window.setTimeout(() => ctrl.abort(), TIMEOUT_MS);
      try {
        const res = await fetch(this.url, { cache: 'no-store', signal: ctrl.signal });
        const parsed = res.ok ? parseState(await res.json()) : null;
        if (!parsed) throw new Error(`bad answer ${res.status}`);
        this.state = parsed;
        this.okAt = Date.now();
        this.fails = 0;
      } catch {
        this.fails++;
        // A hiccup keeps the last answer; only a real outage drops back to plain tab focus.
        if (Date.now() - this.okAt > OUTAGE_MS) this.state = null;
      } finally {
        window.clearTimeout(kill);
      }
    }
    this.timer = window.setTimeout(() => void this.poll(), this.fails >= 8 || !this.enabled() ? BACKOFF_MS : OK_MS);
  }
}
