/** 🧭 مراجعة الاختبار: الطالبة ترتّب مراجعتها بنفسها (المقرر · حجم المقطع · مقدار كل يوم)،
    والبرنامج يقترح ويحسب بما راجعته فعلاً — لا بما التزمت به من أيام.
    - المقرر مسار من موضع إلى موضع: صاعد (من الفاتحة) أو نازل بالسور (من الناس).
    - ما رُوجع يُخزَّن «فترات» بالمواضع (من آية إلى آية) مع تقييمها وتاريخها، مستقلّةً عن
      التقسيم؛ فتغيير حجم المقطع أو الأيام لا يُضيع شيئاً.
    - لا يمسّ سجلات التسميع ولا الخطة ولا النقاط. */

import { advanceByFaces, facesText, rangeFaces, type Pos } from "./faces";
import { advanceByUnit } from "./units";
import { refLabel, surahName } from "./mushaf";
import { SURAH_AYAHS } from "./surahs";

export type RMode = "asc" | "surahDesc";
export type Rating = "g" | "y" | "r";
export type SizeKey = "f1" | "f2" | "rub" | "half" | "hizb" | "juz";

export const SIZES: { key: SizeKey; label: string; unit: "face" | "rub"; qty: number }[] = [
  { key: "f1", label: "وجه", unit: "face", qty: 1 },
  { key: "f2", label: "وجهان", unit: "face", qty: 2 },
  { key: "rub", label: "ربع حزب", unit: "rub", qty: 1 },
  { key: "half", label: "نصف حزب", unit: "rub", qty: 2 },
  { key: "hizb", label: "حزب", unit: "rub", qty: 4 },
  { key: "juz", label: "جزء", unit: "rub", qty: 8 },
];
/** أكثر من هذا العدد من المقاطع يُربك — الحجم الذي يتجاوزه لا يُعرض */
export const MAX_SEGMENTS = 120;

export interface ReviewScope {
  from: Pos;
  to: Pos;
}
/** فترة رُوجعت: من a إلى b على مسار المقرر، بتقييمها وتاريخها */
export interface Interval {
  a: Pos;
  b: Pos;
  r: Rating;
  d: string;
}
export interface ReviewState {
  v: 1;
  exam: string; // تاريخ الاختبار الذي بُنيت عليه (يتغيّر = فصل جديد = بداية جديدة)
  u: number; // آخر تعديل (ms) — لاختيار الأحدث بين الجهاز والخادم
  started?: boolean;
  scope?: ReviewScope; // غير محدَّد = المقترح تلقائياً
  size?: SizeKey; // غير محدَّد = المقترح
  days?: number[]; // (قديم) مقاطع كل يوم من الأسبوع بترتيب getDay() — يُرجع إليه إن لم يُحدَّد التاريخ
  dates?: Record<string, number>; // مقاطع كل يوم بتاريخه (yyyy-mm-dd) — ما تختاره الطالبة
  m?: RMode; // اتجاه المسار الذي خُزّنت به الفترات
  done: Interval[];
  log: Record<string, { f: number; n: number }>; // ما رُوجع في كل يوم: أوجه ومقاطع
  cel?: boolean; // 🌟 احتُفل بإتمام المقرر (فلا يتكرر)
}

export const emptyReview = (exam: string): ReviewState => ({ v: 1, exam, u: 0, done: [], log: {} });

/* ===== المسار: فهرس متّصل لكل آية (٠..٦٢٣٥) في كل اتجاه ===== */
const TOTAL_AYAHS = SURAH_AYAHS.reduce((a, b) => a + b, 0);
const ASC_OFF: number[] = [];
const DESC_OFF: number[] = [];
{
  let n = 0;
  for (let s = 1; s <= 114; s++) {
    ASC_OFF[s] = n;
    n += SURAH_AYAHS[s - 1];
  }
  n = 0;
  for (let s = 114; s >= 1; s--) {
    DESC_OFF[s] = n;
    n += SURAH_AYAHS[s - 1];
  }
}
const lastAyah = (s: number) => SURAH_AYAHS[s - 1] ?? 1;
const ar = (n: number) => n.toLocaleString("ar-EG", { maximumFractionDigits: 2 });
const okPos = (p?: Pos | null): p is Pos =>
  !!p && Number.isInteger(p.surah) && p.surah >= 1 && p.surah <= 114 && Number.isInteger(p.ayah) && p.ayah >= 1 && p.ayah <= lastAyah(p.surah);

export const pidx = (p: Pos, mode: RMode): number => (mode === "asc" ? ASC_OFF[p.surah] : DESC_OFF[p.surah]) + p.ayah - 1;

export function posAt(i: number, mode: RMode): Pos {
  const k = Math.min(Math.max(0, i), TOTAL_AYAHS - 1);
  if (mode === "asc") {
    let s = 1;
    while (s < 114 && ASC_OFF[s + 1] <= k) s++;
    return { surah: s, ayah: k - ASC_OFF[s] + 1 };
  }
  let s = 114;
  while (s > 1 && DESC_OFF[s - 1] <= k) s--;
  return { surah: s, ayah: k - DESC_OFF[s] + 1 };
}

/** اتجاه المقرر من طرفيه: «من» سورة أعلى رقماً من «إلى» = نازل بالسور (من الناس) */
export const scopeMode = (sc: ReviewScope): RMode => (sc.from.surah > sc.to.surah ? "surahDesc" : "asc");

export function validScope(sc?: ReviewScope | null): sc is ReviewScope {
  if (!sc || !okPos(sc.from) || !okPos(sc.to)) return false;
  const m = scopeMode(sc);
  return pidx(sc.to, m) >= pidx(sc.from, m);
}

/** المقرر المقترح: من بداية الطالبة (الفاتحة صاعدةً، الناس نازلةً) إلى آخر ما سمّعته */
export function autoScope(desc: boolean, nextHifzFrom: Pos | null, hasData: boolean): ReviewScope | null {
  if (!hasData) return null;
  const mode: RMode = desc ? "surahDesc" : "asc";
  const from: Pos = desc ? { surah: 114, ayah: 1 } : { surah: 1, ayah: 1 };
  let to: Pos;
  if (okPos(nextHifzFrom)) {
    const i = pidx(nextHifzFrom, mode) - 1;
    if (i < 0) return null;
    to = posAt(i, mode);
  } else {
    to = posAt(TOTAL_AYAHS - 1, mode); // أتمّت المصحف
  }
  const sc = { from, to };
  return validScope(sc) ? sc : null;
}

export const scopeFaces = (sc: ReviewScope): number => rangeFaces(sc.from, sc.to, scopeMode(sc));

/** الحجم المقترح بحسب حجم المقرر — يبقي عدد المقاطع بين ٨ و٣٠ تقريباً */
export function autoSize(faces: number): SizeKey {
  if (faces <= 40) return "rub";
  if (faces <= 100) return "half";
  if (faces <= 200) return "hizb";
  return "juz";
}

/* ===== المقاطع ===== */
export interface Segment {
  i: number;
  from: Pos;
  to: Pos;
  lo: number; // فهرس البداية على المسار
  hi: number;
  faces: number;
}

export function buildSegments(sc: ReviewScope, size: SizeKey): Segment[] {
  if (!validScope(sc)) return [];
  const mode = scopeMode(sc);
  const sz = SIZES.find((x) => x.key === size) ?? SIZES[3];
  const end = pidx(sc.to, mode);
  const out: Segment[] = [];
  let cur: Pos | null = sc.from;
  let guard = 0;
  while (cur && pidx(cur, mode) <= end && guard++ < 800) {
    const r = advanceByUnit(cur, sz.qty, sz.unit, mode);
    let hi = pidx(r.end, mode);
    const lo = pidx(cur, mode);
    if (hi < lo) hi = lo;
    if (hi >= end) hi = end;
    out.push({ i: out.length, from: cur, to: posAt(hi, mode), lo, hi, faces: 0 });
    cur = hi >= end ? null : posAt(hi + 1, mode);
  }
  for (const s of out) s.faces = Math.max(0.25, rangeFaces(s.from, s.to, mode));
  // ذيل صغير جداً (أقل من ربع المقطع المعتاد) يُضمّ إلى ما قبله
  if (out.length > 1) {
    const last = out[out.length - 1];
    const prev = out[out.length - 2];
    if (last.faces < prev.faces * 0.25) {
      prev.to = last.to;
      prev.hi = last.hi;
      prev.faces = Math.max(0.25, rangeFaces(prev.from, prev.to, mode));
      out.pop();
    }
  }
  return out;
}

/** «سورة القلم» · «من سورة الملك إلى سورة المرسلات» · «من البقرة ١ إلى البقرة ٧٤» */
export function rangeLabel(from: Pos, to: Pos): string {
  const whole = from.ayah === 1 && to.ayah >= lastAyah(to.surah);
  if (whole) {
    return from.surah === to.surah
      ? `سورة ${surahName(from.surah)}`
      : `من سورة ${surahName(from.surah)} إلى سورة ${surahName(to.surah)}`;
  }
  if (from.surah === to.surah) return `${surahName(from.surah)} من آية ${ar(from.ayah)} إلى ${ar(to.ayah)}`;
  const a = from.ayah === 1 ? `سورة ${surahName(from.surah)}` : refLabel(from.surah, from.ayah);
  const b = to.ayah >= lastAyah(to.surah) ? `آخر سورة ${surahName(to.surah)}` : refLabel(to.surah, to.ayah);
  return `من ${a} إلى ${b}`;
}

/* ===== الفترات المراجَعة ===== */
const WORSE: Record<Rating, number> = { r: 0, y: 1, g: 2 };

/** يضيف فترة ويقصّ ما يتقاطع معها من القديم (فلا تتراكب الفترات أبداً) */
export function addInterval(done: Interval[], iv: Interval, mode: RMode): Interval[] {
  const lo = pidx(iv.a, mode);
  const hi = pidx(iv.b, mode);
  const out: Interval[] = [];
  for (const e of done) {
    if (!okPos(e.a) || !okPos(e.b)) continue;
    const a = pidx(e.a, mode);
    const b = pidx(e.b, mode);
    if (b < a) continue;
    if (b < lo || a > hi) {
      out.push(e);
      continue;
    }
    if (a < lo) out.push({ ...e, b: posAt(lo - 1, mode) });
    if (b > hi) out.push({ ...e, a: posAt(hi + 1, mode) });
  }
  out.push(iv);
  return out.sort((x, y) => pidx(x.a, mode) - pidx(y.a, mode));
}

export interface SegStatus {
  seg: Segment;
  covered: number; // آيات رُوجعت من المقطع
  total: number;
  state: "new" | "part" | "done";
  rating?: Rating; // أضعف تقييم فيه
  last?: string; // أحدث تاريخ مراجعة
  firstGap: number; // فهرس أول آية لم تُراجَع (= hi+1 إن اكتمل)
  doneFaces: number;
}

export function segStatus(seg: Segment, done: Interval[], mode: RMode): SegStatus {
  const total = seg.hi - seg.lo + 1;
  let covered = 0;
  let rating: Rating | undefined;
  let last: string | undefined;
  let doneFaces = 0;
  const cov: [number, number][] = [];
  for (const e of done) {
    if (!okPos(e.a) || !okPos(e.b)) continue;
    const a = Math.max(seg.lo, pidx(e.a, mode));
    const b = Math.min(seg.hi, pidx(e.b, mode));
    if (b < a) continue;
    covered += b - a + 1;
    cov.push([a, b]);
    doneFaces += rangeFaces(posAt(a, mode), posAt(b, mode), mode);
    if (!rating || WORSE[e.r] < WORSE[rating]) rating = e.r;
    if (!last || e.d > last) last = e.d;
  }
  cov.sort((x, y) => x[0] - y[0]);
  let gap = seg.lo;
  for (const [a, b] of cov) {
    if (a > gap) break;
    gap = Math.max(gap, b + 1);
  }
  const state = covered <= 0 ? "new" : covered >= total ? "done" : "part";
  return { seg, covered, total, state, rating, last, firstGap: gap, doneFaces: Math.min(seg.faces, doneFaces) };
}

/** دور المراجعة: المقطع الناقص أولاً، ثم ما لم يُراجَع، ثم الأحمر فالأصفر فالأخضر (الأقدم أولاً).
    ما رُوجع اليوم كاملاً لا يعود اليوم. */
export function queue(sts: SegStatus[], today: string): SegStatus[] {
  const part = sts.filter((s) => s.state === "part");
  const fresh = sts.filter((s) => s.state === "new");
  const again = sts
    .filter((s) => s.state === "done" && (s.last ?? "") < today)
    .sort((a, b) => WORSE[a.rating ?? "g"] - WORSE[b.rating ?? "g"] || (a.last ?? "").localeCompare(b.last ?? "") || a.seg.i - b.seg.i);
  return [...part, ...fresh, ...again];
}

/* ===== الأيام ===== */
export const isoOf = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const dateOf = (iso: string): Date => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
};
export const addDays = (iso: string, n: number): string => {
  const d = dateOf(iso);
  d.setDate(d.getDate() + n);
  return isoOf(d);
};
/** الأيام من a إلى b (b − a) */
export const daysBetween = (a: string, b: string): number => Math.round((dateOf(b).getTime() - dateOf(a).getTime()) / 86400000);
export const weekdayOf = (iso: string): number => dateOf(iso).getDay();

/** المقدار المقترح لكل يوم */
export function autoDays(segCount: number, today: string, exam: string): number[] {
  const n = Math.max(1, daysBetween(today, exam)); // أيام المراجعة: اليوم … قبل الاختبار بيوم
  // أقلّ مقدار يومي يُتمّ المقرر ويُبقي يوماً قبل الاختبار للتثبيت
  const per = Math.max(1, Math.ceil(segCount / Math.max(1, n - 1)));
  return [per, per, per, per, per, per, per];
}

export interface Forecast {
  capacity: number; // مقاطع يتّسع لها ترتيبها حتى الاختبار
  remaining: number;
  finish: string | null; // اليوم الذي تُتمّ فيه ما بقي
  spare: number; // أيام تبقى بعد الإتمام وقبل الاختبار
  daysLeft: number;
}

/** هل يكفي ترتيبها؟ remaining = مقاطع لم تكتمل، doneToday = ما أتمّته اليوم من مقاطع */
export function forecast(goalOf: (iso: string) => number, remaining: number, today: string, exam: string, doneToday = 0): Forecast {
  const daysLeft = Math.max(0, daysBetween(today, exam));
  let cap = 0;
  let finish: string | null = remaining <= 0 ? today : null;
  for (let k = 0; k < daysLeft; k++) {
    const iso = addDays(today, k);
    let c = Math.max(0, goalOf(iso) || 0);
    if (k === 0) c = Math.max(0, c - doneToday);
    cap += c;
    if (!finish && cap >= remaining - 1e-6) finish = iso;
  }
  const spare = finish ? Math.max(0, daysBetween(finish, exam) - 1) : 0;
  return { capacity: cap, remaining, finish, spare, daysLeft };
}

/** أيام متتالية راجعت فيها (تنتهي اليوم أو أمس) */
export function streak(log: ReviewState["log"], today: string): number {
  const has = (iso: string) => (log[iso]?.f ?? 0) > 0;
  let d = has(today) ? today : addDays(today, -1);
  let n = 0;
  while (has(d) && n < 400) {
    n++;
    d = addDays(d, -1);
  }
  return n;
}

/* ===== الصياغة ===== */
export function segText(n: number): string {
  if (n === 1) return "مقطع واحد";
  if (n === 2) return "مقطعان";
  if (n >= 3 && n <= 10) return `${ar(n)} مقاطع`;
  return `${ar(n)} مقطعاً`;
}
export function dayText(n: number): string {
  if (n === 1) return "يوم واحد";
  if (n === 2) return "يومان";
  if (n >= 3 && n <= 10) return `${ar(n)} أيام`;
  return `${ar(n)} يوماً`;
}
export const facesOf = (n: number): string => facesText(n);

/** موضع نهاية k وجهاً من بداية ما لم يُراجَع في المقطع (لـ«وقفتُ قبل نهايته») */
export function partialEnd(st: SegStatus, k: number, mode: RMode): Pos {
  const start = posAt(Math.min(st.firstGap, st.seg.hi), mode);
  const r = advanceByFaces(start, k, mode);
  const hi = Math.min(st.seg.hi, Math.max(pidx(start, mode), pidx(r.end, mode)));
  return posAt(hi, mode);
}

/* ===== الحالة الفعلية (ما اختارته أو المقترح) ===== */
export interface Resolved {
  scope: ReviewScope | null;
  mode: RMode;
  size: SizeKey;
  segs: Segment[];
  sts: SegStatus[];
  days: number[];
  goalOf: (iso: string) => number; // هدف يوم بعينه: ما حدّدته لتاريخه، وإلا المقترح
  totalFaces: number;
  doneFaces: number;
  pct: number;
  remaining: number; // مقاطع لم تكتمل
  firstPassDone: boolean;
}

export function resolve(st: ReviewState, auto: ReviewScope | null, today: string): Resolved {
  const scope = validScope(st.scope) ? st.scope : auto;
  const mode: RMode = scope ? scopeMode(scope) : "asc";
  const totalFaces = scope ? scopeFaces(scope) : 0;
  let size = st.size && SIZES.some((x) => x.key === st.size) ? st.size : autoSize(totalFaces);
  let segs = scope ? buildSegments(scope, size) : [];
  if (segs.length > MAX_SEGMENTS) {
    size = autoSize(totalFaces);
    segs = scope ? buildSegments(scope, size) : [];
  }
  // فترات خُزّنت باتجاه آخر لا تُقرأ بهذا الاتجاه
  const done = st.m && st.m !== mode ? [] : st.done;
  const sts = segs.map((s) => segStatus(s, done, mode));
  const days =
    Array.isArray(st.days) && st.days.length === 7 && st.days.some((x) => x > 0)
      ? st.days.map((x) => Math.max(0, Math.min(99, Math.round(Number(x) || 0))))
      : autoDays(segs.length, today, st.exam);
  const dates = st.dates && typeof st.dates === "object" ? st.dates : {};
  const goalOf = (iso: string): number => {
    const v = dates[iso];
    return typeof v === "number" && v >= 0 ? Math.min(99, Math.round(v)) : (days[weekdayOf(iso)] ?? 0);
  };
  const doneFaces = sts.reduce((a, s) => a + s.doneFaces, 0);
  const sumFaces = segs.reduce((a, s) => a + s.faces, 0);
  const remaining = sts.filter((s) => s.state !== "done").length;
  return {
    scope,
    mode,
    size,
    segs,
    sts,
    days,
    goalOf,
    totalFaces,
    doneFaces,
    pct: sumFaces > 0 ? Math.min(100, Math.round((doneFaces / sumFaces) * 100)) : 0,
    remaining,
    firstPassDone: segs.length > 0 && remaining === 0,
  };
}

/** تسجيل مراجعة: فترة جديدة + سجلّ اليوم */
/** count=false: تغيير تقييم فقط (لا يُحسب مراجعةً جديدة في سجلّ اليوم) */
export function markReviewed(st: ReviewState, mode: RMode, seg: Segment, a: Pos, b: Pos, r: Rating, today: string, count = true): ReviewState {
  const base = st.m && st.m !== mode ? [] : st.done;
  const faces = rangeFaces(a, b, mode);
  const share = (pidx(b, mode) - pidx(a, mode) + 1) / Math.max(1, seg.hi - seg.lo + 1);
  const prev = st.log[today] ?? { f: 0, n: 0 };
  return {
    ...st,
    m: mode,
    u: Date.now(),
    done: addInterval(base, { a, b, r, d: today }, mode),
    log: count ? { ...st.log, [today]: { f: prev.f + faces, n: prev.n + share } } : st.log,
  };
}

/* ===== 📝 مقطع من اختيار الطالبة ===== */
/** مقارنة بترتيب المصحف */
const mushafBefore = (a: Pos, b: Pos) => a.surah < b.surah || (a.surah === b.surah && a.ayah <= b.ayah);

/** ما اختارته (من آية إلى آية بترتيب المصحف) كفترات على مسار المقرر، مقصوصةً على حدوده.
    المسار النازل بالسور لا يجعل المدى المصحفي متّصلاً دائماً، فيُقسَّم بالسور ثم يُدمج المتجاور */
export function customRanges(sc: ReviewScope, x: Pos, y: Pos): { ranges: [number, number][]; picked: number; inside: number } {
  if (!validScope(sc) || !okPos(x) || !okPos(y)) return { ranges: [], picked: 0, inside: 0 };
  const mode = scopeMode(sc);
  const [a, b] = mushafBefore(x, y) ? [x, y] : [y, x];
  const S = pidx(sc.from, mode);
  const E = pidx(sc.to, mode);
  const raw: [number, number][] = [];
  let picked = 0;
  for (let s = a.surah; s <= b.surah; s++) {
    const lo = s === a.surah ? a.ayah : 1;
    const hi = s === b.surah ? b.ayah : lastAyah(s);
    if (hi < lo) continue;
    picked += hi - lo + 1;
    raw.push([pidx({ surah: s, ayah: lo }, mode), pidx({ surah: s, ayah: hi }, mode)]);
  }
  raw.sort((p, q) => p[0] - q[0]);
  const ranges: [number, number][] = [];
  let inside = 0;
  for (const [l0, h0] of raw) {
    const l = Math.max(l0, S);
    const h = Math.min(h0, E);
    if (h < l) continue;
    inside += h - l + 1;
    const last = ranges[ranges.length - 1];
    if (last && last[1] + 1 === l) last[1] = h;
    else ranges.push([l, h]);
  }
  return { ranges, picked, inside };
}

export function customFaces(sc: ReviewScope, ranges: [number, number][]): number {
  const mode = scopeMode(sc);
  return Math.round(ranges.reduce((t, [l, h]) => t + rangeFaces(posAt(l, mode), posAt(h, mode), mode), 0) * 4) / 4;
}

/** تسجيل مراجعة مقطع من اختيارها */
export function markCustom(st: ReviewState, R: Resolved, x: Pos, y: Pos, r: Rating, today: string): ReviewState | null {
  if (!R.scope) return null;
  const mode = R.mode;
  const { ranges } = customRanges(R.scope, x, y);
  if (!ranges.length) return null;
  let done = st.m && st.m !== mode ? [] : st.done;
  let faces = 0;
  let n = 0;
  for (const [l, h] of ranges) {
    const a = posAt(l, mode);
    const b = posAt(h, mode);
    done = addInterval(done, { a, b, r, d: today }, mode);
    faces += rangeFaces(a, b, mode);
    for (const s of R.segs) {
      const ov = Math.min(h, s.hi) - Math.max(l, s.lo) + 1;
      if (ov > 0) n += ov / (s.hi - s.lo + 1);
    }
  }
  const prev = st.log[today] ?? { f: 0, n: 0 };
  return { ...st, m: mode, u: Date.now(), done, log: { ...st.log, [today]: { f: prev.f + faces, n: prev.n + n } } };
}

/** أيام المراجعة بتواريخها: من اليوم إلى ما قبل الاختبار بيوم */
export function reviewDates(today: string, exam: string): string[] {
  const n = Math.max(0, daysBetween(today, exam));
  return Array.from({ length: Math.min(n, 60) }, (_, k) => addDays(today, k));
}
/** «الإثنين ٣٠ نوفمبر» */
export function dateLabel(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1).toLocaleDateString("ar-EG", { weekday: "long", day: "numeric", month: "long" });
}

/** تظهر مراجعة الاختبار قبله بهذه المدة على الأكثر، وتختفي بعده */
export const SHOW_DAYS_BEFORE = 45;
/** هل وقت مراجعة الاختبار الآن؟ (من قبله بـ٤٥ يوماً إلى يومه) */
export function examReviewActive(exam: string | undefined, today: string): boolean {
  if (!exam || !today) return false;
  const left = daysBetween(today, exam);
  return left >= 0 && left <= SHOW_DAYS_BEFORE;
}

/* ===== 🎧 فتح المقطع في «مسمّعي» ===== */
/** مدى بترتيب المصحف يغطّي المقطع (النازل بالسور قد يتجاوز أطرافه قليلاً إلى تمام السورة) */
export function mushafSpan(a: Pos, b: Pos, mode: RMode): { from: Pos; to: Pos } {
  if (mode === "asc" || a.surah === b.surah) {
    return mushafBefore(a, b) ? { from: a, to: b } : { from: b, to: a };
  }
  // نازل: a في سورة أعلى رقماً، b في سورة أدنى
  return { from: { surah: b.surah, ayah: 1 }, to: { surah: a.surah, ayah: lastAyah(a.surah) } };
}

/* ===== 🎲 اختبري نفسكِ ===== */
export interface QuizPick {
  seg: number; // فهرس المقطع
  pos: Pos; // الآية المعروضة
  until: number; // آخر آية تُكشف في التكملة (في السورة نفسها)
}
/** آخر آية من السورة داخل المقرر */
function lastInScope(sc: ReviewScope, surah: number): number {
  return surah === sc.to.surah ? Math.min(sc.to.ayah, lastAyah(surah)) : lastAyah(surah);
}
/** سؤال عشوائي من المقرر: الأضعف (🔴 ثم 🟡) وما لم يُراجَع أكثر ظهوراً. rnd: دالّة ٠..١ */
export function pickQuestion(R: Resolved, rnd: () => number = Math.random, more = 5): QuizPick | null {
  if (!R.scope || !R.sts.length) return null;
  const w = (s: SegStatus) => (s.state === "done" ? (s.rating === "r" ? 4 : s.rating === "y" ? 2.5 : 1) : s.state === "part" ? 2 : 1.5) * (s.seg.hi - s.seg.lo + 1);
  const total = R.sts.reduce((t, s) => t + w(s), 0);
  for (let tries = 0; tries < 12; tries++) {
    let x = rnd() * total;
    let st = R.sts[R.sts.length - 1];
    for (const s of R.sts) {
      x -= w(s);
      if (x <= 0) {
        st = s;
        break;
      }
    }
    const i = st.seg.lo + Math.floor(rnd() * (st.seg.hi - st.seg.lo + 1));
    const pos = posAt(Math.min(i, st.seg.hi), R.mode);
    const end = lastInScope(R.scope, pos.surah);
    // لا بدّ من آية بعدها لتكملها
    if (pos.ayah >= end) {
      if (end <= 1) continue;
      pos.ayah = end - 1;
    }
    if (pos.surah === R.scope.from.surah && R.mode === "asc" && pos.ayah < R.scope.from.ayah) continue;
    return { seg: st.seg.i, pos, until: Math.min(end, pos.ayah + more) };
  }
  return null;
}

/** نتيجة سؤال تُنزل تقييم ما رُوجع من المقطع (ولا ترفعه أبداً): to="r" يحتاج إعادة، "y" متوسط */
export function downgrade(st: ReviewState, mode: RMode, seg: Segment, to: "r" | "y"): ReviewState {
  if (st.m && st.m !== mode) return st;
  let changed = false;
  const done = st.done.map((e) => {
    if (!okPos(e.a) || !okPos(e.b)) return e;
    const a = pidx(e.a, mode);
    const b = pidx(e.b, mode);
    if (b < seg.lo || a > seg.hi) return e;
    if (WORSE[to] >= WORSE[e.r]) return e;
    changed = true;
    return { ...e, r: to };
  });
  return changed ? { ...st, u: Date.now(), done } : st;
}

/* ===== ↩️ التراجع ===== */
/** يُرجع المقطع «لم يُراجَع»: يحذف ما رُوجع منه، ويخصم من سجلّ اليوم ما سُجّل اليوم */
export function unmark(st: ReviewState, mode: RMode, seg: Segment, today: string): ReviewState {
  if (st.m && st.m !== mode) return st;
  const out: Interval[] = [];
  let faces = 0;
  let share = 0;
  let changed = false;
  for (const e of st.done) {
    if (!okPos(e.a) || !okPos(e.b)) continue;
    const a = pidx(e.a, mode);
    const b = pidx(e.b, mode);
    if (b < seg.lo || a > seg.hi) {
      out.push(e);
      continue;
    }
    changed = true;
    const lo = Math.max(a, seg.lo);
    const hi = Math.min(b, seg.hi);
    if (e.d === today) {
      faces += rangeFaces(posAt(lo, mode), posAt(hi, mode), mode);
      share += (hi - lo + 1) / Math.max(1, seg.hi - seg.lo + 1);
    }
    if (a < seg.lo) out.push({ ...e, b: posAt(seg.lo - 1, mode) });
    if (b > seg.hi) out.push({ ...e, a: posAt(seg.hi + 1, mode) });
  }
  if (!changed) return st;
  const prev = st.log[today];
  const log = prev ? { ...st.log, [today]: { f: Math.max(0, prev.f - faces), n: Math.max(0, prev.n - share) } } : st.log;
  return { ...st, u: Date.now(), done: out, log, cel: false };
}
