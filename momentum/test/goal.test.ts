import { describe, expect, it } from 'vitest';
import { goalWords, judge, mentionsGoal, normalizeGoal, taskKey, zoneLimit, type BestieState, type Memo } from '../src/focus/judge';
import { ANSWER_TTL_MS, COOLDOWN_MS, DWELL_MS, MIN_GAP_MS, TaskJudge, type JudgeReply } from '../src/focus/taskJudge';

const SELF = ['localhost:5173'];
const st = (o: Partial<BestieState>): BestieState => ({ browser: true, fresh: true, idle: 0, app: 'chrome', site: null, title: '', cat: 'browsing', ...o });
const memo = (m: Record<string, 'on' | 'off'> = {}, unavailable = false, peek = true): Memo => ({ get: (k) => m[k], unavailable, peek });

describe('goal words', () => {
  it('keeps the meaningful words', () => {
    expect(goalWords('Finish my AP Gov essay')).toEqual(expect.arrayContaining(['ap', 'gov', 'essay']));
    expect(goalWords('Finish my AP Gov essay')).not.toContain('finish');
    expect(normalizeGoal('essay AP gov')).toBe(normalizeGoal('AP Gov essay'));
  });
  it('matches what is open against the goal', () => {
    expect(mentionsGoal(st({ site: 'mail.google.com', title: 'Inbox - email' }), 'clear my email')).toBe(true);
    expect(mentionsGoal(st({ site: 'mail.google.com', title: 'Inbox' }), 'AP Gov essay')).toBe(false);
    expect(mentionsGoal(st({ title: 'Mapping the world' }), 'AP Gov essay')).toBe(false); // "ap" is a whole word, not a substring
  });
});

describe('judge with a goal', () => {
  it('email is not work unless the goal is email', () => {
    const mail = st({ site: 'mail.google.com', title: 'Inbox (3)', cat: 'chat' });
    const key = taskKey(mail);
    expect(judge(mail, SELF, 'AP Gov essay', memo({ [key]: 'off' })).kind).toBe('offtask');
    expect(judge(mail, SELF, 'AP Gov essay', memo({}, false, false)).kind).toBe('offtask'); // not allowed to look: the free rule
    expect(judge(mail, SELF, 'clear my email inbox', memo()).kind).toBe('focus');
    expect(judge(mail, SELF, '', memo()).kind).toBe('neutral'); // no goal: the old rule
  });
  it('what is on the page decides, not the site: a video is checked before it counts as a distraction', () => {
    const v = st({ site: 'youtube.com', title: 'how the electoral college works', cat: 'video' });
    expect(judge(v, SELF, 'electoral college essay', memo()).kind).toBe('focus'); // the title already says so
    const cats = st({ site: 'youtube.com', title: 'cat compilation', cat: 'video' });
    const first = judge(cats, SELF, 'chemistry homework', memo());
    expect(first.kind).toBe('checking');
    expect(first.ask).toBe(true);
    const key = taskKey(cats);
    expect(judge(cats, SELF, 'chemistry homework', memo({ [key]: 'off' })).kind).toBe('distracted');
    expect(judge(cats, SELF, 'chemistry homework', memo({ [key]: 'on' })).kind).toBe('focus'); // a chemistry lesson with a silly title
    expect(judge(cats, SELF, 'chemistry homework', memo({}, false, false)).kind).toBe('distracted'); // may not look: the free rule
  });
  it('ChatGPT is checked against the goal rather than ruled out by its name', () => {
    const chat = st({ site: 'chatgpt.com', title: 'ChatGPT', cat: 'ai' });
    expect(judge(chat, SELF, 'AP Gov essay', memo()).kind).toBe('checking');
    expect(judge(chat, SELF, 'AP Gov essay', memo({ [taskKey(chat)]: 'on' })).kind).toBe('focus');
  });
  it('asks about a page the free rules cannot place, once, then remembers', () => {
    const doc = st({ site: 'docs.google.com', title: 'Untitled document', cat: 'school' });
    const first = judge(doc, SELF, 'AP Gov essay', memo());
    expect(first.ask).toBe(true);
    expect(first.kind).toBe('checking');
    const key = taskKey(doc);
    expect(judge(doc, SELF, 'AP Gov essay', memo({ [key]: 'on' })).kind).toBe('focus');
    expect(judge(doc, SELF, 'AP Gov essay', memo({ [key]: 'off' })).kind).toBe('offtask');
  });
  it('falls back to the free rule when the AI cannot be asked', () => {
    const code = st({ app: 'code', title: 'app.ts', cat: 'coding' });
    expect(judge(code, SELF, 'AP Gov essay', memo({}, true)).kind).toBe('focus');
    const other = st({ app: 'notepad', cat: 'other' });
    expect(judge(other, SELF, 'AP Gov essay', memo({}, true)).kind).toBe('neutral');
    const reddit = st({ site: 'reddit.com', title: 'r/all', cat: 'social' });
    expect(judge(reddit, SELF, 'AP Gov essay', memo({}, true)).kind).toBe('distracted');
  });
  it('never asks without a goal', () => {
    expect(judge(st({ site: 'github.com', cat: 'coding' }), SELF, '', memo()).ask).toBeUndefined();
  });
});

describe('zoning out', () => {
  it('counts even on the Momentum page, and ignores study videos', () => {
    expect(judge(st({ site: 'localhost:5173', idle: 260, cat: 'coding' }), SELF).kind).toBe('zoned');
    expect(judge(st({ site: 'localhost:5173', idle: 60, cat: 'coding' }), SELF).kind).toBe('here');
    expect(zoneLimit(st({ site: 'youtube.com', title: 'Calculus lecture', cat: 'video' }))).toBe(Infinity);
  });
  it('gives reading more time than other things', () => {
    expect(judge(st({ cat: 'school', site: 'docs.google.com', idle: 400 }), SELF).kind).not.toBe('zoned');
    expect(judge(st({ cat: 'school', site: 'docs.google.com', idle: 500 }), SELF).kind).toBe('zoned');
    expect(judge(st({ cat: 'coding', app: 'code', idle: 260 }), SELF).kind).toBe('zoned');
    expect(judge(st({ cat: 'coding', app: 'code', idle: 200 }), SELF).kind).toBe('focus');
  });
});

describe('TaskJudge: asks rarely', () => {
  const doc = st({ site: 'docs.google.com', title: 'Untitled document', cat: 'school' });
  const setup = (reply: JudgeReply | 'throw' = { ok: true, onTask: true, why: 'essay draft' }) => {
    let t = 1_000_000;
    const asked: Record<string, string | boolean>[] = [];
    const j = new TaskJudge(async (b) => {
      asked.push(b);
      if (reply === 'throw') throw new Error('down');
      return reply;
    }, () => t);
    j.setGoal('AP Gov essay');
    const v = () => judge(doc, SELF, 'AP Gov essay', j);
    return { j, asked, v, advance: (ms: number) => (t += ms) };
  };

  it('waits for the page to stay in front before asking', async () => {
    const { j, asked, v, advance } = setup();
    expect(j.observe(doc, v())).toBeNull();
    advance(DWELL_MS - 1000);
    expect(j.observe(doc, v())).toBeNull();
    advance(1500);
    await j.observe(doc, v());
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({ goal: 'AP Gov essay', site: 'docs.google.com' });
    expect(v().kind).toBe('focus'); // remembered
    expect(j.detail(taskKey(doc))).toEqual({ why: 'essay draft', looked: '' }); // so the trip screen can say what it saw
  });
  it('never asks twice about the same page, and never more than once a minute', async () => {
    const { j, asked, v, advance } = setup({ ok: true, onTask: false });
    j.observe(doc, v());
    advance(DWELL_MS + 1);
    await j.observe(doc, v());
    expect(v().kind).toBe('offtask');
    const other = st({ site: 'wikipedia.org', title: 'Electoral College', cat: 'browsing' });
    const vo = () => judge(other, SELF, 'AP Gov essay', j);
    j.observe(other, vo());
    advance(DWELL_MS + 1);
    expect(j.observe(other, vo())).toBeNull(); // under a minute since the last question
    advance(MIN_GAP_MS);
    await j.observe(other, vo());
    expect(asked).toHaveLength(2);
  });
  it('backs off after a refusal and uses the free rules', async () => {
    const { j, asked, v, advance } = setup({ ok: false, reason: 'no key' });
    j.observe(doc, v());
    advance(DWELL_MS + 1);
    await j.observe(doc, v());
    expect(j.unavailable).toBe(true);
    expect(v().kind).toBe('focus'); // school is work by the free rule
    advance(MIN_GAP_MS + 1);
    expect(j.observe(doc, v())).toBeNull();
    expect(asked).toHaveLength(1);
    advance(COOLDOWN_MS);
    expect(j.unavailable).toBe(false);
  });
  it('sends whether Bestie may look inside, and lets answers expire', async () => {
    const { j, asked, v, advance } = setup();
    j.peek = false;
    j.observe(doc, v());
    advance(DWELL_MS + 1);
    await j.observe(doc, v());
    expect(asked[0]).toMatchObject({ deep: false });
    expect(v().kind).toBe('focus');
    advance(ANSWER_TTL_MS + 1);
    expect(v().ask).toBe(true); // the same page is judged again after a while
  });
  it('treats a network failure like a refusal', async () => {
    const { j, v, advance } = setup('throw');
    j.observe(doc, v());
    advance(DWELL_MS + 1);
    await j.observe(doc, v());
    expect(j.unavailable).toBe(true);
  });
});
