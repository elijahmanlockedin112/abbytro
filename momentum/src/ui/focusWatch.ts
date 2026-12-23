import { AwayMeter, type Kind } from '../focus/judge';

export interface FocusWatchOptions {
  /** strict: tab hidden or window blurred. lenient: tab hidden only. */
  mode(): 'strict' | 'lenient';
  /**
   * What Bestie says is in front of you right now, or null when it cannot tell
   * (Bestie not running, not answering, or switched off). Null means the old rule:
   * leaving the page for any reason counts.
   */
  verdict(): Kind | null;
  /** Attention left the page: start slowing down. */
  onLeave(at: number): void;
  /** Away long enough, or somewhere that counts as a distraction: it is a pull-over. */
  onPullOver(at: number): void;
  /** Came back within the grace period: carry on as if nothing happened. */
  onQuickReturn(): void;
  /** Came back after a pull-over. */
  onReturn(): void;
  /** Bestie says you are working elsewhere: no reason to slow down. */
  onKeepGoing(): void;
  graceMs: number;
}

const TICK_MS = 1000;

/**
 * Watches tab visibility and window focus. Leaving starts a coast-down. While away it asks
 * Bestie where you went: working in another window never pulls the trip over, a distraction
 * does after a moment, and idle browsing or chat gets a couple of minutes. Without Bestie,
 * being away for the grace period counts as one pull-over.
 */
export class FocusWatch {
  private away = false;
  private pulled = false;
  private kept = false;
  private sawBestie = false;
  private leftAt = 0;
  private timer = 0;
  private meter = new AwayMeter();

  constructor(private readonly o: FocusWatchOptions) {
    document.addEventListener('visibilitychange', this.check);
    window.addEventListener('blur', this.check);
    window.addEventListener('focus', this.check);
  }

  /** Re-evaluate, e.g. after the mode setting changed. */
  readonly check = (): void => {
    const isAway = document.hidden || (this.o.mode() === 'strict' && !document.hasFocus());
    if (isAway === this.away) return;
    this.away = isAway;
    if (isAway) this.leave();
    else this.back();
  };

  private leave(): void {
    this.leftAt = Date.now();
    this.pulled = false;
    this.kept = false;
    this.sawBestie = false;
    this.meter = new AwayMeter();
    this.o.onLeave(this.leftAt);
    this.timer = window.setInterval(() => this.tick(), TICK_MS);
  }

  private tick(): void {
    if (this.pulled) return;
    const now = Date.now();
    const kind = this.o.verdict();
    if (kind) this.sawBestie = true;
    const over = this.meter.step(now, kind ?? 'unknown');
    if (over) {
      this.pull();
    } else if (kind === 'focus' || kind === 'here') {
      if (!this.kept) {
        this.kept = true;
        this.o.onKeepGoing();
      }
    } else if (this.kept) {
      this.kept = false;
      this.o.onLeave(now);
    }
  }

  private pull(): void {
    this.pulled = true;
    window.clearInterval(this.timer);
    this.o.onPullOver(this.leftAt);
  }

  private back(): void {
    window.clearInterval(this.timer);
    if (!this.pulled) {
      // Background timers can be throttled or frozen. Count what we did see, and
      // without Bestie fall back to the plain time away.
      const late = !this.sawBestie && Date.now() - this.leftAt >= this.o.graceMs;
      if (this.meter.over() || late) this.pull();
    }
    if (this.pulled) this.o.onReturn();
    else this.o.onQuickReturn();
    this.pulled = false;
    this.kept = false;
  }

  get isAway(): boolean {
    return this.away;
  }

  dispose(): void {
    window.clearInterval(this.timer);
    document.removeEventListener('visibilitychange', this.check);
    window.removeEventListener('blur', this.check);
    window.removeEventListener('focus', this.check);
  }
}
