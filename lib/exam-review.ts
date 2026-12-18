/** 🧭 مراجعة الاختبار: الطالبة ترتّب مراجعتها بنفسها (المقرر · حجم المقطع · مقدار كل يوم)،
    والبرنامج يقترح ويحسب بما راجعته فعلاً — لا بما التزمت به من أيام.
    - المقرر مسار من موضع إلى موضع: صاعد (من الفاتحة) أو نازل بالسور (من الناس).
    - ما رُوجع يُخزَّن «فترات» بالمواضع (من آية إلى آية) مع تقييمها وتاريخها، مستقلّةً عن
      التقسيم؛ فتغيير حجم المقطع أو الأيام لا يُضيع شيئاً.
    - لا يمسّ سجلات التسميع ولا الخطة ولا النقاط. */

import { advanceByFaces, facesText, rangeFaces, type Pos } from "./faces";
import { advanceByUnit } from "./units";
import { pageEnd, pageOf, pageStart, refLabel, surahName } from "./mushaf";
import { RUB_STARTS } from "./quran-rub";
import { SURAH_AYAHS } from "./surahs";

export type RMode = "asc" | "surahDesc";
export type Rating = "g" | "y" | "r";
/** "c" = «أحدّد بنفسي»: عدد أوجه تختاره الطالبة (sizeFaces) */
export type SizeKey = "f1" | "f2" | "rub" | "half" | "hizb" | "juz" | "c";
export const CUSTOM_MIN = 0.5;
export const CUSTOM_MAX = 60;
export const clampFaces = (n: unknown): number => {
  const x = Math.round((Number(n) || 5) * 2) / 2;
  return Math.min(CUSTOM_MAX, Math.max(CUSTOM_MIN, x));
};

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
export type MapUnit = "rub" | "hizb" | "juz";
export const MAP_UNITS: { key: MapUnit; label: string }[] = [
  { key: "rub", label: "ربع" },
  { key: "hizb", label: "حزب" },
  { key: "juz", label: "جزء" },
];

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
  exam: string; // تاريخ الاختبار الذي رُتّب عليه الجدول (المراجعة دائمة: اختبار جديد لا يمحو ما رُوجع)
  u: number; // آخر تعديل (ms) — لاختيار الأحدث بين الجهاز والخادم
  started?: boolean;
  scope?: ReviewScope; // غير محدَّد = المقترح تلقائياً
  size?: SizeKey; // غير محدَّد = المقترح
  sizeFaces?: number; // عدد الأوجه حين size = "c"
  days?: number[]; // (قديم) مقاطع كل يوم من الأسبوع بترتيب getDay() — يُرجع إليه إن لم يُحدَّد التاريخ
  dates?: Record<string, number>; // مقاطع كل يوم بتاريخه (yyyy-mm-dd) — ما تختاره الطالبة
  m?: RMode; // اتجاه المسار الذي خُزّنت به الفترات
  done: Interval[];
  log: Record<string, { f: number; n: number }>; // ما رُوجع في كل يوم: أوجه ومقاطع
  cel?: boolean; // 🌟 احتُفل بإتمام المقرر (فلا يتكرر)
  /** 📏 الترتيب بالأوجه: أوجه كل يوم بتاريخه (yyyy-mm-dd) — غير محدَّد = المقترح */
  fdates?: Record<string, number>;
  /** خريطة المقرر: ربع · حزب (الافتراضي) · جزء — طريقة عرض فقط */
  mapUnit?: MapUnit;
  /** ↕️ تبدأ المراجعة من نهاية المقرر (الأقرب حفظاً) بدل بدايته */
  rev?: boolean;
  /** 📅 تاريخ تريد أن تنتهي فيه من مراجعتها (yyyy-mm-dd) — تختاره هي، ويغلب يوم الاختبار ما لم يمضِ */
  end?: string;
  /** اختبار عُرض عليها أن ترتّب مراجعتها عليه فأجّلت (تاريخه) — فلا يُكرَّر العرض */
  examNo?: string;
  /** 👆 «أرتّب بنفسي»: مدَيات على المسار (بفهرسَي البداية والنهاية) بالترتيب الذي اختارته؛
      تُراجَع أولاً بهذا الترتيب، وما عداها بعدها بالترتيب المعتاد */
  prio?: [number, number][];
  /** 📒 مواضع أخطائها: ما كتبته أو أضافه «اختبري نفسكِ» */
  notes?: ReviewNote[];
  /** 🎲 عدّاد «اختبري نفسكِ» (لا يُعرض للطالبة): اختبارات أتمّتها · أسئلة أجابتها · يوم آخر اختبار */
  qz?: { n: number; q: number; d: string };
  /** 📿 ختمات المراجعة التي أتمّتها (الأقدم أولاً) */
  kh?: Khatma[];
  /** يوم بدء الختمة الحالية */
  ks?: string;
  /** حُسبت الختمة الحالية (فلا تُحسب مرتين إن تراجعت عن موضع ثم أعادته) */
  kc?: boolean;
  /** ما رُوجع في الختمات السابقة: يبقى ليُعرف «آخر مراجعة» لكل سورة بعد بدء ختمة جديدة */
  prev?: Interval[];
  /** «سوري»: تقسيم السور الطويلة (الافتراضي حزب) وترتيب العرض (الافتراضي ترتيب المصحف) */
  su?: SurahUnit;
  so?: "m" | "h";
}
/** ختمة مراجعة: يوم إتمامها، ويوم بدئها إن عُرف، وأوجهها */
export interface Khatma {
  d: string;
  s?: string;
  f: number;
}
export type SurahUnit = "s" | "juz" | "hizb" | "rub" | "face";
export const SURAH_UNITS: { key: SurahUnit; label: string }[] = [
  { key: "s", label: "السورة كاملة" },
  { key: "juz", label: "جزء" },
  { key: "hizb", label: "حزب" },
  { key: "rub", label: "ربع" },
  { key: "face", label: "وجه" },
];

export type NoteType = "forget" | "similar" | "tashkeel" | "link";
export const NOTE_TYPES: { key: NoteType; icon: string; label: string }[] = [
  { key: "forget", icon: "💭", label: "نسيان" },
  { key: "similar", icon: "🔀", label: "تشابه" },
  { key: "tashkeel", icon: "✍️", label: "تشكيل" },
  { key: "link", icon: "🔗", label: "ربط" },
];
/** موضع خطأ: من آية إلى آية في سورة واحدة */
export interface ReviewNote {
  id: string;
  s: number; // السورة
  a: number; // من آية
  b: number; // إلى آية
  t?: NoteType;
  x?: string; // ملاحظة قصيرة
  d: string; // يوم الإضافة
  ok?: string; // يوم الإتقان
  q?: boolean; // أضافه «اختبري نفسكِ»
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

export function buildSegments(sc: ReviewScope, size: SizeKey, customFaces = 5): Segment[] {
  if (!validScope(sc)) return [];
  const mode = scopeMode(sc);
  const sz = size === "c" ? { unit: "face" as const, qty: clampFaces(customFaces) } : (SIZES.find((x) => x.key === size) ?? SIZES[3]);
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
  sizeFaces: number;
  segs: Segment[];
  sts: SegStatus[];
  days: number[];
  goalOf: (iso: string) => number; // (قديم) هدف اليوم بالمقاطع
  goalF: (iso: string) => number; // 📏 هدف اليوم بالأوجه: ما حدّدته لتاريخه، وإلا المقترح
  autoF: number; // المقترح لكل يوم بالأوجه
  gaps: [number, number][]; // ما لم يُراجَع بعد (مدَيات على المسار)
  leftFaces: number; // أوجه لم تُراجَع
  intervals: (Interval & { lo: number; hi: number })[]; // ما رُوجع داخل المقرر
  mapUnit: MapUnit;
  rev: boolean; // تبدأ من نهاية المقرر
  prio: [number, number][]; // ترتيبها الخاص (مقصوصاً على المقرر)
  work: WorkPiece[]; // ما لم يُراجَع، بترتيب المراجعة
  totalFaces: number;
  doneFaces: number;
  pct: number;
  remaining: number; // مقاطع لم تكتمل
  firstPassDone: boolean;
}

/** النسبة بالأوجه (كما تُعرض الأرقام بجانبها)، و١٠٠ فقط عند إتمام المقرر */
function pctOf(totalFaces: number, leftFaces: number, gapCount: number): number {
  if (totalFaces <= 0) return 0;
  if (gapCount === 0) return 100;
  return Math.max(0, Math.min(99, Math.round(((totalFaces - leftFaces) / totalFaces) * 100)));
}

export function resolve(st: ReviewState, auto: ReviewScope | null, today: string): Resolved {
  const scope = validScope(st.scope) ? st.scope : auto;
  const mode: RMode = scope ? scopeMode(scope) : "asc";
  const totalFaces = scope ? scopeFaces(scope) : 0;
  // 🗺️ مربعات الخريطة: حزب افتراضياً (والمقرر الصغير جداً بالأرباع)، وما زاد على الحدّ يُكبَّر
  const chosenUnit = st.mapUnit === "rub" || st.mapUnit === "hizb" || st.mapUnit === "juz" ? st.mapUnit : null;
  let size: SizeKey = chosenUnit ?? "hizb";
  const sizeFaces = clampFaces(st.sizeFaces);
  let segs = scope ? buildSegments(scope, size) : [];
  if (!chosenUnit && segs.length < 3) {
    size = "rub";
    segs = scope ? buildSegments(scope, size) : [];
  }
  if (segs.length > MAX_SEGMENTS) {
    size = size === "rub" ? "hizb" : "juz";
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
  const gaps = scope ? gapsOf(scope, done) : [];
  const leftFaces = Math.round(gaps.reduce((t, [l, h]) => t + rangeFaces(posAt(l, mode), posAt(h, mode), mode), 0) * 4) / 4;
  const fd = st.fdates && typeof st.fdates === "object" ? st.fdates : {};
  const autoF = autoFaces(leftFaces, today, st.exam);
  const goalF = (iso: string): number => {
    const v = fd[iso];
    return typeof v === "number" && v >= 0 ? Math.min(200, v) : autoF;
  };
  const intervals = scope ? clipDone(scope, done) : [];
  const prio = scope && (!st.m || st.m === mode) ? cleanPrio(st.prio, pidx(scope.from, mode), pidx(scope.to, mode)) : [];
  const sumFaces = segs.reduce((a, s) => a + s.faces, 0);
  const remaining = sts.filter((s) => s.state !== "done").length;
  return {
    scope,
    mode,
    size,
    sizeFaces,
    segs,
    sts,
    days,
    goalOf,
    goalF,
    autoF,
    gaps,
    leftFaces,
    intervals,
    mapUnit: (size === "rub" || size === "juz" ? size : "hizb") as MapUnit,
    rev: st.rev === true,
    prio,
    work: workList(gaps, prio, st.rev === true),
    totalFaces,
    doneFaces,
    pct: pctOf(totalFaces, leftFaces, gaps.length),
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
/** هل الاختبار قريب؟ (من قبله بـ٤٥ يوماً إلى يومه) — المراجعة نفسها دائمة لا تتوقف عليه */
export function examNear(exam: string | undefined, today: string): boolean {
  if (!exam || !today) return false;
  const left = daysBetween(today, exam);
  return left >= 0 && left <= SHOW_DAYS_BEFORE;
}
/** أقصى مدى لموعد تختاره الطالبة (أيام من اليوم) */
export const MAX_END_DAYS = 59;
/** الموعد الذي يُرتَّب عليه الجدول، كيوم الاختبار: آخر يوم مراجعة قبله بيوم.
    موعدها الذي اختارته إن لم يمضِ (own)، وإلا يوم الاختبار إن رتّبت مراجعتها عليه (st.exam) ولم يمضِ،
    وإلا null = مراجعة مفتوحة بلا موعد */
export function reviewDue(st: Pick<ReviewState, "end" | "exam"> | null | undefined, exam: string, today: string): { due: string; own: boolean } | null {
  const e = st?.end;
  if (typeof e === "string" && /^\d{4}-\d{2}-\d{2}$/.test(e) && daysBetween(today, e) >= 0) return { due: addDays(e, 1), own: true };
  // الاختبار يُرتَّب عليه حين يقترب فقط (٤٥ يوماً)؛ البعيد لا يصنع جدولاً
  if (exam && st?.exam === exam && examNear(exam, today)) return { due: exam, own: false };
  return null;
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
  note?: string; // السؤال من موضع خطأ (معرّفه)
  /** 🔗 سؤال ربط: آخر الوجه ← أول الوجه التالي، أو آخر السورة ← أول التي بعدها في حفظها */
  link?: "face" | "surah";
  rev?: Pos; // أول آية تُكشف في سؤال الربط (وتنتهي التكملة عند until في سورتها)
  page?: number; // رقم الوجه الذي انتهى (ربط الأوجه)
}
export type QuizType = "mix" | "face" | "surah";
/** آخر آية من السورة داخل المقرر */
function lastInScope(sc: ReviewScope, surah: number): number {
  return surah === sc.to.surah ? Math.min(sc.to.ayah, lastAyah(surah)) : lastAyah(surah);
}
/** سؤال عشوائي من المقرر: الأضعف (🔴 ثم 🟡) وما لم يُراجَع أكثر ظهوراً. rnd: دالّة ٠..١ */
/** 🎯 حصر الاختبار في جزء من المقرر (بترتيب المصحف): جزء · سورة · أوجه */
export interface QuizOnly {
  a: Pos;
  b: Pos;
}
/** حدود الجزء j (١..٣٠) */
export function juzRange(j: number): QuizOnly {
  const k = Math.min(30, Math.max(1, Math.floor(j)));
  const [s1, a1] = RUB_STARTS[(k - 1) * 8];
  const a: Pos = { surah: s1, ayah: a1 };
  if (k === 30) return { a, b: { surah: 114, ayah: lastAyah(114) } };
  const [s2, a2] = RUB_STARTS[k * 8];
  return { a, b: posAt(pidx({ surah: s2, ayah: a2 }, "asc") - 1, "asc") };
}
/** الأجزاء التي فيها شيء من المقرر */
export function scopeJuz(sc: ReviewScope): number[] {
  const out: number[] = [];
  for (let j = 1; j <= 30; j++) {
    const r = juzRange(j);
    if (customRanges(sc, r.a, r.b).inside > 0) out.push(j);
  }
  return scopeMode(sc) === "asc" ? out : out.reverse();
}
/** أول وجه وآخر وجه في المقرر (أرقام صفحات المصحف) */
export function scopePages(sc: ReviewScope): [number, number] {
  const sp = mushafSpan(sc.from, sc.to, scopeMode(sc));
  // النازل بالسور: طرفه الأدنى داخل سورته قد يسبق آخر ما حُفظ منها — نحصره بما في المقرر
  const lo = scopeMode(sc) === "asc" ? sc.from : { surah: sc.to.surah, ayah: 1 };
  return [pageOf(lo.surah, lo.ayah), pageOf(sp.to.surah, sp.to.ayah)];
}
export const pagesRange = (p1: number, p2: number): QuizOnly => {
  const a = Math.min(p1, p2);
  const b = Math.max(p1, p2);
  return { a: pageStart(a), b: pageEnd(b) };
};

/** سؤال عشوائي من المقرر (أو من جزء منه only): الأضعف (🔴 ثم 🟡) وما لم يُراجَع أكثر ظهوراً،
    ونصف الأسئلة من مواضع أخطائها التي لم تُتقَن. rnd: دالّة ٠..١ */
export function pickQuestion(
  R: Resolved,
  rnd: () => number = Math.random,
  more = 5,
  notes: ReviewNote[] = [],
  only: QuizOnly | null = null,
  /** ما سُئل في هذه الجلسة: مواضع (فهارس) ومعرّفات مواضع الأخطاء — فلا يتكرر السؤال */
  seen: { idx: number[]; notes: string[] } = { idx: [], notes: [] }
): QuizPick | null {
  if (!R.scope || !R.sts.length) return null;
  const mode = R.mode;
  const S = pidx(R.scope.from, mode);
  const E = pidx(R.scope.to, mode);
  // المدَيات المسموح بها على المسار
  const ranges: [number, number][] = only ? customRanges(R.scope, only.a, only.b).ranges : [[S, E]];
  if (!ranges.length) return null;
  const inside = (i: number) => ranges.some(([l, h]) => i >= l && i <= h);
  const segOf = (i: number) => R.sts.find((x) => i >= x.seg.lo && i <= x.seg.hi);
  /** يجهّز السؤال من موضع: لا بدّ من آية بعده في سورته وداخل المقرر */
  const make = (p: Pos, minUntil = 0): QuizPick | null => {
    const end = lastInScope(R.scope!, p.surah);
    const pos = { ...p };
    if (pos.ayah >= end) {
      if (end <= 1) return null;
      pos.ayah = end - 1;
    }
    const i = pidx(pos, mode);
    if (i < S || i > E) return null;
    const st = segOf(i);
    if (!st) return null;
    return { seg: st.seg.i, pos, until: Math.min(end, Math.max(pos.ayah + more, minUntil)) };
  };

  // قريب ممّا سُئل (الآية نفسها أو جاراتها) = تكرار
  const near = (i: number, span = 3) => seen.idx.some((x) => Math.abs(x - i) <= span);
  // 📒 بعض الأسئلة من مواضع أخطائها (داخل ما اختارته): تُعرض الآية السابقة لتكمل منها إلى موضع الخطأ.
  // كل موضع يُسأل مرة واحدة في الجلسة
  const open = notes.filter((n) => !n.ok && validNote(n) && !seen.notes.includes(n.id) && inside(pidx({ surah: n.s, ayah: n.a }, mode)));
  if (open.length && rnd() < 0.4) {
    const n = open[Math.floor(rnd() * open.length)];
    const q = make({ surah: n.s, ayah: Math.max(1, n.a - 1) }, Math.min(n.b, n.a + more + 2));
    if (q && !near(pidx(q.pos, mode), 0)) return { ...q, note: n.id };
  }
  // وزن الموضع بحال مربعه: 🔴 ٤ · 🟡 ٢٫٥ · بعضه ٢ · لم يُراجَع ١٫٥ · 🟢 ١
  const weight = (s: SegStatus) => (s.state === "done" ? (s.rating === "r" ? 4 : s.rating === "y" ? 2.5 : 1) : s.state === "part" ? 2 : 1.5);
  const total = ranges.reduce((t, [l, h]) => t + (h - l + 1), 0);
  for (let tries = 0; tries < 40; tries++) {
    let x = Math.floor(rnd() * total);
    let i = ranges[0][0];
    for (const [l, h] of ranges) {
      const n = h - l + 1;
      if (x < n) {
        i = l + x;
        break;
      }
      x -= n;
    }
    const st = segOf(i);
    if (!st) continue;
    // قبول بنسبة الوزن (فالأضعف أكثر ظهوراً)
    if (rnd() > weight(st) / 4) continue;
    const q = make(posAt(i, mode));
    if (q && !near(pidx(q.pos, mode))) return q;
  }
  // المدى صغير أو سُئل أكثره: أي موضع صالح لم يُسأل بعينه، مبتدئين من موضع عشوائي
  const all: number[] = [];
  for (const [l, h] of ranges) for (let i = l; i <= h; i++) all.push(i);
  const off = Math.floor(rnd() * all.length);
  let fallback: QuizPick | null = null;
  for (let k = 0; k < all.length; k++) {
    const q = make(posAt(all[(off + k) % all.length], mode));
    if (!q) continue;
    const qi = pidx(q.pos, mode);
    if (!seen.idx.includes(qi)) return q;
    // كل المواضع سُئلت: نعيد ما ليس آخر سؤال
    if (!fallback && seen.idx[seen.idx.length - 1] !== qi) fallback = q;
    if (!fallback) fallback = q;
  }
  return fallback;
}

/** 🔗 سؤال ربط: تُعرض آخر آية (في الوجه أو السورة) وتُكشف أول `show` آيات ممّا بعدها في مسار حفظها.
    الموضع المعروض داخل اختيارها (only)، وما بعده داخل المقرر. كل انتقال يُسأل مرة في الجلسة */
export function pickLink(
  R: Resolved,
  type: "face" | "surah",
  rnd: () => number = Math.random,
  show = 3,
  only: QuizOnly | null = null,
  seen: { idx: number[]; notes: string[] } = { idx: [], notes: [] }
): QuizPick | null {
  if (!R.scope || !R.sts.length) return null;
  const sc = R.scope;
  const mode = R.mode;
  const S = pidx(sc.from, mode);
  const E = pidx(sc.to, mode);
  const ranges: [number, number][] = only ? customRanges(sc, only.a, only.b).ranges : [[S, E]];
  if (!ranges.length) return null;
  const inside = (i: number) => ranges.some(([l, h]) => i >= l && i <= h);
  const list: QuizPick[] = [];
  const push = (x: Pos, y: Pos, page?: number) => {
    const i = pidx(x, mode);
    const j = pidx(y, mode);
    // ما بعده هو التالي فعلاً في مسار حفظها
    if (j !== i + 1 || i < S || j > E || !inside(i)) return;
    const st = R.sts.find((s) => j >= s.seg.lo && j <= s.seg.hi);
    if (!st) return;
    const until = Math.min(lastInScope(sc, y.surah), y.ayah + show - 1);
    if (until < y.ayah) return;
    list.push({ seg: st.seg.i, pos: x, until, link: type, rev: y, ...(page ? { page } : {}) });
  };
  if (type === "face") {
    const [p1, p2] = scopePages(sc);
    for (let p = Math.max(1, p1 - 1); p <= p2 && p < 604; p++) push(pageEnd(p), pageStart(p + 1), p);
  } else {
    for (const s of scopeSurahs(sc)) {
      const x = { surah: s, ayah: lastAyah(s) };
      const i = pidx(x, mode);
      if (i < S || i >= E) continue;
      push(x, posAt(i + 1, mode));
    }
  }
  if (!list.length) return null;
  const fresh = list.filter((q) => !seen.idx.includes(pidx(q.pos, mode)));
  if (fresh.length) return fresh[Math.floor(rnd() * fresh.length)];
  // سُئلت كلها: نعيد ما ليس آخر سؤال
  const last = seen.idx[seen.idx.length - 1];
  const rest = list.filter((q) => pidx(q.pos, mode) !== last);
  const pool = rest.length ? rest : list;
  return pool[Math.floor(rnd() * pool.length)];
}

/** 📒 سؤال من مواضع أخطائها المفتوحة فقط، وكل موضع مرة. موضع نوعه «ربط» في أول وجه أو سورة
    يُسأل سؤالَ ربط (ما قبله في مسار حفظها ثم هو)، وغيره تُعرض الآية التي قبله لتكمل منها */
export function pickNoteQuestion(R: Resolved, rnd: () => number = Math.random, more = 5, notes: ReviewNote[] = [], seen: string[] = []): QuizPick | null {
  if (!R.scope || !R.sts.length) return null;
  const sc = R.scope;
  const mode = R.mode;
  const S = pidx(sc.from, mode);
  const E = pidx(sc.to, mode);
  const segOf = (i: number) => R.sts.find((x) => i >= x.seg.lo && i <= x.seg.hi);
  const list: QuizPick[] = [];
  for (const n of notes) {
    if (n.ok || !validNote(n)) continue;
    const end = lastInScope(sc, n.s);
    const j = pidx({ surah: n.s, ayah: n.a }, mode);
    if (j < S || j > E || n.a > end) continue;
    /** سؤال ربط: ما قبل الموضع في مسار حفظها ثم الموضع نفسه */
    const asLink = (): boolean => {
      if (j <= S) return false;
      const x = posAt(j - 1, mode);
      const cross = x.surah !== n.s;
      const st = segOf(j);
      if (!st) return false;
      list.push({ seg: st.seg.i, pos: x, until: Math.min(end, n.a + 2), link: cross ? "surah" : "face", rev: { surah: n.s, ayah: n.a }, ...(cross ? {} : { page: pageOf(x.surah, x.ayah) }), note: n.id });
      return true;
    };
    if (n.t === "link" && j > S) {
      const x = posAt(j - 1, mode);
      if ((x.surah !== n.s || pageOf(x.surah, x.ayah) !== pageOf(n.s, n.a)) && asLink()) continue;
    }
    let a = Math.max(1, n.a - 1);
    if (a >= end) {
      // لا آية بعدها في مقررها من هذه السورة: تُسأل بما قبلها في مسارها
      if (end <= 1) {
        asLink();
        continue;
      }
      a = end - 1;
    }
    const pos = { surah: n.s, ayah: a };
    const i = pidx(pos, mode);
    const st = i >= S && i <= E ? segOf(i) : undefined;
    if (!st) continue;
    list.push({ seg: st.seg.i, pos, until: Math.min(end, Math.max(a + more, Math.min(n.b, n.a + more + 2))), note: n.id });
  }
  if (!list.length) return null;
  const fresh = list.filter((q) => !seen.includes(q.note!));
  if (fresh.length) return fresh[Math.floor(rnd() * fresh.length)];
  const last = seen[seen.length - 1];
  const rest = list.filter((q) => q.note !== last);
  const pool = rest.length ? rest : list;
  return pool[Math.floor(rnd() * pool.length)];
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

/* ===== 📋 خطة المراجعة: مقاطع كل يوم ===== */
export interface PlanDay {
  iso: string;
  goal: number; // مقاطع ذلك اليوم في ترتيبها
  segs: SegStatus[]; // ما يقع فيه من المرور الأول
  second: boolean; // يوم للمراجعة الثانية (بعد إتمام المقرر)
}
/** توزيع ما لم يكتمل من المقاطع على الأيام بترتيب الدور وبمقدار كل يوم.
    doneToday: ما أتمّته اليوم (يُخصم من هدف اليوم) */
export function planDays(sts: SegStatus[], goalOf: (iso: string) => number, today: string, exam: string, doneToday = 0): PlanDay[] {
  const rest = [...sts.filter((s) => s.state === "part"), ...sts.filter((s) => s.state === "new")];
  let k = 0;
  return reviewDates(today, exam).map((iso, i) => {
    const goal = Math.max(0, goalOf(iso) || 0);
    const room = i === 0 ? Math.max(0, goal - doneToday) : goal;
    const mine = rest.slice(k, k + room);
    k += mine.length;
    return { iso, goal, segs: mine, second: goal > 0 && mine.length === 0 && k >= rest.length && (i > 0 || room > 0) };
  });
}
/** وصف مقاطع يوم: المتتالية تُدمج «من … إلى …» */
export function groupLabel(list: SegStatus[], mode: RMode): string {
  if (!list.length) return "";
  const parts: string[] = [];
  let a = 0;
  for (let i = 1; i <= list.length; i++) {
    if (i < list.length && list[i].seg.i === list[i - 1].seg.i + 1) continue;
    const first = list[a];
    const from = first.state === "part" ? posAt(Math.min(first.firstGap, first.seg.hi), mode) : first.seg.from;
    parts.push(rangeLabel(from, list[i - 1].seg.to));
    a = i;
  }
  return parts.join(" · ");
}

/* ================== 📏 الترتيب بالأوجه (بلا مقاطع) ==================
   الطالبة تحدّد أوجه كل يوم فقط. «مراجعة اليوم» قطعة متّصلة ممّا لم يُراجَع بمقدار هدفها،
   وبعد إتمام المقرر تعود الأضعف أولاً. المربعات (حزب/ربع/جزء) للخريطة فقط. */

/** ما رُوجع مقصوصاً على حدود المقرر، مرتّباً */
export function clipDone(sc: ReviewScope, done: Interval[]): (Interval & { lo: number; hi: number })[] {
  const mode = scopeMode(sc);
  const S = pidx(sc.from, mode);
  const E = pidx(sc.to, mode);
  const out: (Interval & { lo: number; hi: number })[] = [];
  for (const e of done) {
    if (!okPos(e.a) || !okPos(e.b)) continue;
    const lo = Math.max(S, pidx(e.a, mode));
    const hi = Math.min(E, pidx(e.b, mode));
    if (hi >= lo) out.push({ ...e, lo, hi });
  }
  return out.sort((x, y) => x.lo - y.lo);
}
/** المدَيات التي لم تُراجَع داخل المقرر */
export function gapsOf(sc: ReviewScope, done: Interval[]): [number, number][] {
  const mode = scopeMode(sc);
  const E = pidx(sc.to, mode);
  let cur = pidx(sc.from, mode);
  const out: [number, number][] = [];
  for (const e of clipDone(sc, done)) {
    if (e.lo > cur) out.push([cur, e.lo - 1]);
    cur = Math.max(cur, e.hi + 1);
  }
  if (cur <= E) out.push([cur, E]);
  return out;
}
const fBetween = (lo: number, hi: number, mode: RMode) => rangeFaces(posAt(lo, mode), posAt(hi, mode), mode);

/** قطعة بمقدار target وجهاً تبدأ من start ولا تتجاوز end. تُمدّ إلى تمام السورة إن بقي منها
    قليل، ولا تترك ذيلاً صغيراً وحده */
export function takeFaces(start: number, end: number, target: number, mode: RMode): { lo: number; hi: number; faces: number } {
  const t = Math.max(0.25, target);
  const r = advanceByFaces(posAt(start, mode), t, mode);
  let hi = Math.min(end, Math.max(start, pidx(r.end, mode)));
  const slack = Math.max(0.5, t * 0.25);
  if (hi < end) {
    const p = posAt(hi, mode);
    const sEnd = Math.min(end, hi + (lastAyah(p.surah) - p.ayah));
    if (sEnd > hi && fBetween(hi + 1, sEnd, mode) <= slack) hi = sEnd;
  }
  if (hi < end && fBetween(hi + 1, end, mode) <= slack) hi = end;
  return { lo: start, hi, faces: fBetween(start, hi, mode) };
}

/** كـ takeFaces لكن من النهاية: قطعة بمقدار target تنتهي عند end ولا تسبق start.
    تُمدّ إلى أول السورة إن بقي قبلها قليل */
export function takeFacesBack(start: number, end: number, target: number, mode: RMode): { lo: number; hi: number; faces: number } {
  const t = Math.max(0.25, target);
  // أكبر lo يبلغ عنده المقدار (الأوجه تتناقص كلما كبر lo)
  let a = start;
  let b = end;
  while (a < b) {
    const mid = Math.ceil((a + b) / 2);
    if (fBetween(mid, end, mode) >= t - 1e-6) a = mid;
    else b = mid - 1;
  }
  let lo = a;
  const slack = Math.max(0.5, t * 0.25);
  if (lo > start) {
    const p = posAt(lo, mode);
    const sStart = Math.max(start, lo - (p.ayah - 1));
    if (sStart < lo && fBetween(sStart, lo - 1, mode) <= slack) lo = sStart;
  }
  if (lo > start && fBetween(start, lo - 1, mode) <= slack) lo = start;
  return { lo, hi: end, faces: fBetween(lo, end, mode) };
}

/* ===== ترتيب المراجعة ===== */
/** قطعة ممّا لم يُراجَع. back: تُؤخذ من نهايتها (حين تبدأ الطالبة من نهاية مقررها) */
export interface WorkPiece {
  a: number;
  b: number;
  back: boolean;
}
/** ترتيبها الخاص صالحاً: مدَيات داخل المقرر، بلا تكرار لما سبق اختياره */
export function cleanPrio(prio: unknown, S: number, E: number): [number, number][] {
  if (!Array.isArray(prio)) return [];
  const out: [number, number][] = [];
  for (const p of prio) {
    if (!Array.isArray(p)) continue;
    let lo = Math.max(S, Math.floor(Number(p[0])));
    const hi = Math.min(E, Math.floor(Number(p[1])));
    if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi < lo) continue;
    // ما تقاطع مع اختيار أسبق يُتجاوز كله (المربعات لا تتراكب أصلاً)
    if (out.some(([a, b]) => !(hi < a || lo > b))) continue;
    out.push([lo, hi]);
    if (out.length >= 200) break;
  }
  return out;
}
/** ما لم يُراجَع بترتيب المراجعة: اختياراتها أولاً بترتيبها، ثم الباقي (من البداية، أو من النهاية إن rev) */
export function workList(gaps: [number, number][], prio: [number, number][], rev: boolean): WorkPiece[] {
  const out: WorkPiece[] = [];
  let rest = gaps.map(([a, b]) => [a, b] as [number, number]);
  for (const [lo, hi] of prio) {
    const next: [number, number][] = [];
    for (const [a, b] of rest) {
      if (b < lo || a > hi) {
        next.push([a, b]);
        continue;
      }
      out.push({ a: Math.max(a, lo), b: Math.min(b, hi), back: false });
      if (a < lo) next.push([a, lo - 1]);
      if (b > hi) next.push([hi + 1, b]);
    }
    rest = next.sort((x, y) => x[0] - y[0]);
  }
  if (rev) for (let k = rest.length - 1; k >= 0; k--) out.push({ a: rest[k][0], b: rest[k][1], back: true });
  else for (const [a, b] of rest) out.push({ a, b, back: false });
  return out;
}

export interface Portion {
  lo: number;
  hi: number;
  from: Pos;
  to: Pos;
  faces: number;
  kind: "new" | "again"; // جديد لم يُراجَع · مراجعة ثانية
  rating?: Rating; // تقييمه السابق (في المراجعة الثانية)
}
/** ما تراجعه الآن: أول ما لم يُراجَع بمقدار target، وبعد إتمام المقرر الأضعف فالأقدم (ممّا لم يُراجَع اليوم) */
export function nextPortion(R: Resolved, today: string, target: number): Portion | null {
  if (!R.scope) return null;
  const mode = R.mode;
  if (R.work.length) {
    const w = R.work[0];
    const t = w.back ? takeFacesBack(w.a, w.b, target, mode) : takeFaces(w.a, w.b, target, mode);
    return { ...t, from: posAt(t.lo, mode), to: posAt(t.hi, mode), kind: "new" };
  }
  const again = R.intervals
    .filter((e) => e.d < today)
    .sort((x, y) => WORSE[x.r] - WORSE[y.r] || x.d.localeCompare(y.d) || x.lo - y.lo)[0];
  if (!again) return null;
  const t = takeFaces(again.lo, again.hi, target, mode);
  return { ...t, from: posAt(t.lo, mode), to: posAt(t.hi, mode), kind: "again", rating: again.r };
}

/** المقترح لكل يوم بالأوجه: أقلّ مقدار يُتمّ ما بقي ويُبقي يوماً قبل الاختبار */
export function autoFaces(leftFaces: number, today: string, exam: string): number {
  const n = Math.max(1, daysBetween(today, exam));
  return Math.max(1, Math.ceil(leftFaces / Math.max(1, n - 1)));
}

export interface PlanDayF {
  iso: string;
  goal: number; // أوجه ذلك اليوم
  pieces: { lo: number; hi: number; faces: number }[]; // ما يقع فيه ممّا لم يُراجَع
  faces: number;
  second: boolean; // يوم للمراجعة الثانية
}
/** توزيع ما لم يُراجَع على الأيام بمقدار كل يوم. doneToday: أوجه رُوجعت اليوم (تُخصم من هدفه) */
export function planFaces(R: Resolved, goalF: (iso: string) => number, today: string, exam: string, doneToday = 0): PlanDayF[] {
  const mode = R.mode;
  const work = R.work.map((w) => ({ ...w }));
  let gi = 0;
  return reviewDates(today, exam).map((iso, i) => {
    const goal = Math.max(0, goalF(iso) || 0);
    let need = i === 0 ? Math.max(0, goal - doneToday) : goal;
    const pieces: { lo: number; hi: number; faces: number }[] = [];
    let guard = 0;
    while (need >= 0.25 && gi < work.length && guard++ < 80) {
      const w = work[gi];
      const t = w.back ? takeFacesBack(w.a, w.b, need, mode) : takeFaces(w.a, w.b, need, mode);
      pieces.push(t);
      need -= t.faces;
      if (w.back) {
        if (t.lo <= w.a) gi++;
        else w.b = t.lo - 1;
      } else if (t.hi >= w.b) gi++;
      else w.a = t.hi + 1;
    }
    pieces.sort((x, y) => x.lo - y.lo);
    const faces = Math.round(pieces.reduce((x, p) => x + p.faces, 0) * 4) / 4;
    return { iso, goal, pieces, faces, second: goal > 0 && pieces.length === 0 && gi >= work.length };
  });
}
/** وصف قطع يوم: المتّصلة تُدمج «من … إلى …» */
export function piecesLabel(pieces: { lo: number; hi: number }[], mode: RMode): string {
  const parts: string[] = [];
  let a = 0;
  for (let i = 1; i <= pieces.length; i++) {
    if (i < pieces.length && pieces[i].lo === pieces[i - 1].hi + 1) continue;
    parts.push(rangeLabel(posAt(pieces[a].lo, mode), posAt(pieces[i - 1].hi, mode)));
    a = i;
  }
  return parts.join(" · ");
}
export interface ForecastF {
  finish: string | null; // اليوم الذي يكتمل فيه المقرر
  spare: number; // أيام تبقى بعده وقبل الاختبار
  planned: number; // أوجه يغطّيها ترتيبها
  left: number; // أوجه لم تُراجَع
}
export function forecastF(plan: PlanDayF[], R: Resolved, exam: string, today: string): ForecastF {
  const planned = Math.round(plan.reduce((t, d) => t + d.faces, 0) * 4) / 4;
  const left = R.leftFaces;
  if (!R.gaps.length) return { finish: today, spare: Math.max(0, daysBetween(today, exam) - 1), planned, left };
  // الإتمام بعدد الآيات (دقيق): هل غطّت القطع كل ما لم يُراجَع؟
  const need = R.gaps.reduce((t, [a, b]) => t + (b - a + 1), 0);
  const got = plan.reduce((t, d) => t + d.pieces.reduce((x, p) => x + (p.hi - p.lo + 1), 0), 0);
  let finish: string | null = null;
  if (got >= need) for (const d of plan) if (d.pieces.length) finish = d.iso;
  return { finish, spare: finish ? Math.max(0, daysBetween(finish, exam) - 1) : 0, planned, left };
}
/** تسجيل مراجعة مدى على المسار (بالفهرس) */
export function markRange(st: ReviewState, mode: RMode, lo: number, hi: number, r: Rating, today: string, count = true): ReviewState {
  const base = st.m && st.m !== mode ? [] : st.done;
  const a = posAt(lo, mode);
  const b = posAt(hi, mode);
  const prev = st.log[today] ?? { f: 0, n: 0 };
  return {
    ...st,
    m: mode,
    u: Date.now(),
    done: addInterval(base, { a, b, r, d: today }, mode),
    log: count ? { ...st.log, [today]: { f: prev.f + rangeFaces(a, b, mode), n: prev.n } } : st.log,
  };
}
/** فهرس نهاية k وجهاً من lo دون تجاوز hi (لـ«وقفتُ قبل نهايتها») */
export function cutAt(lo: number, hi: number, k: number, mode: RMode): number {
  const r = advanceByFaces(posAt(lo, mode), Math.max(0.25, k), mode);
  return Math.min(hi, Math.max(lo, pidx(r.end, mode)));
}

/* ===== أوجه اليوم: تُحسب ممّا هو مراجَع فعلاً بتاريخ اليوم (لا من عدّاد) =====
   فمراجعة الموضع مرتين لا تُضاعَف، والتراجع عنه يُنقصه تماماً. */
export function todayFaces(st: ReviewState, today: string): number {
  let t = 0;
  // بعد بدء ختمة جديدة في اليوم نفسه: ما رُوجع اليوم في الختمة السابقة يبقى محسوباً
  const src = st.m && Array.isArray(st.prev) && st.prev.some((e) => e && e.d === today) ? lastIntervals(st, st.m) : st.done;
  for (const e of src) {
    if (e.d !== today || !okPos(e.a) || !okPos(e.b)) continue;
    const mode: RMode = st.m ?? (e.a.surah > e.b.surah ? "surahDesc" : "asc");
    if (pidx(e.b, mode) < pidx(e.a, mode)) continue;
    t += rangeFaces(e.a, e.b, mode);
  }
  return Math.round(t * 4) / 4;
}
/** يطابق سجلّ اليوم مع الواقع قبل الحفظ (يقرؤه تذكير الخادم) */
export function syncToday(st: ReviewState, today: string): ReviewState {
  const f = todayFaces(st, today);
  const prev = st.log[today];
  if ((prev?.f ?? 0) === f) return st;
  const log = { ...st.log };
  if (f > 0) log[today] = { f, n: prev?.n ?? 0 };
  else delete log[today];
  return { ...st, log };
}

/* ================== 📒 مواضع أخطائي ================== */
export const validNote = (n: ReviewNote | null | undefined): n is ReviewNote =>
  !!n && typeof n.id === "string" && Number.isInteger(n.s) && n.s >= 1 && n.s <= 114 && Number.isInteger(n.a) && Number.isInteger(n.b) && n.a >= 1 && n.b >= n.a && n.b <= lastAyah(n.s);
export const notesOf = (st: ReviewState): ReviewNote[] => (Array.isArray(st.notes) ? st.notes.filter(validNote) : []);
/** مرتّبة بترتيب المصحف */
export const sortNotes = (list: ReviewNote[]): ReviewNote[] => [...list].sort((x, y) => x.s - y.s || x.a - y.a || x.b - y.b);
export function noteLabel(n: ReviewNote): string {
  return n.a === n.b ? `${surahName(n.s)} ${ar(n.a)}` : `${surahName(n.s)} ${ar(n.a)} إلى ${ar(n.b)}`;
}
/** إضافة موضع. موضع مفتوح يغطّيه نفسه لا يُكرَّر (يُحدَّث نوعه وملاحظته إن جاء بهما) */
export function addNote(st: ReviewState, n: Omit<ReviewNote, "id" | "d">, today: string): ReviewState {
  const list = notesOf(st);
  const b = Math.min(lastAyah(n.s), Math.max(n.a, n.b));
  const same = list.find((x) => !x.ok && x.s === n.s && x.a <= n.a && x.b >= b);
  if (same) {
    if (!n.t && !n.x) return st;
    return { ...st, u: Date.now(), notes: list.map((x) => (x === same ? { ...x, t: n.t ?? x.t, x: n.x || x.x } : x)) };
  }
  const id = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
  const note: ReviewNote = { id, s: n.s, a: n.a, b, d: today, ...(n.t ? { t: n.t } : {}), ...(n.x ? { x: n.x.trim().slice(0, 120) } : {}), ...(n.q ? { q: true } : {}) };
  if (!validNote(note)) return st;
  return { ...st, u: Date.now(), notes: [...list, note].slice(-300) };
}
/** أتقنتُه ↔ رجوع */
export function toggleNote(st: ReviewState, id: string, today: string): ReviewState {
  return { ...st, u: Date.now(), notes: notesOf(st).map((x) => (x.id === id ? (x.ok ? { ...x, ok: undefined } : { ...x, ok: today }) : x)) };
}
export function removeNote(st: ReviewState, id: string): ReviewState {
  return { ...st, u: Date.now(), notes: notesOf(st).filter((x) => x.id !== id) };
}
/** عدد المواضع المفتوحة في كل مربع من الخريطة (بموضع بدايتها) */
export function noteCounts(R: Resolved, notes: ReviewNote[]): number[] {
  const out = R.segs.map(() => 0);
  for (const n of notes) {
    if (n.ok || !validNote(n)) continue;
    const i = pidx({ surah: n.s, ayah: n.a }, R.mode);
    const k = R.segs.findIndex((g) => i >= g.lo && i <= g.hi);
    if (k >= 0) out[k]++;
  }
  return out;
}
export const NOTES_PRINT_KEY = "almaher-review-notes";
/** سور المقرر بترتيب قراءتها */
export function scopeSurahs(sc: ReviewScope): number[] {
  const out: number[] = [];
  const up = scopeMode(sc) === "asc";
  for (let x = sc.from.surah; up ? x <= sc.to.surah : x >= sc.to.surah; x += up ? 1 : -1) out.push(x);
  return out;
}
/** «اليوم» · «أمس» · «قبل ٣ أيام» */
export function agoLabel(iso: string, today: string): string {
  const n = daysBetween(iso, today);
  return n <= 0 ? "اليوم" : n === 1 ? "أمس" : n === 2 ? "قبل يومين" : n <= 10 ? `قبل ${ar(n)} أيام` : `قبل ${ar(n)} يوماً`;
}

/* ================== 📿 ختمة المراجعة و«سوري» ================== */
const isoOk = (d: unknown): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d);
export const khatmas = (st: Pick<ReviewState, "kh">): Khatma[] =>
  Array.isArray(st.kh) ? st.kh.filter((k) => !!k && isoOk(k.d) && Number.isFinite(k.f)) : [];

const ORD = ["الأولى", "الثانية", "الثالثة", "الرابعة", "الخامسة", "السادسة", "السابعة", "الثامنة", "التاسعة", "العاشرة"];
/** «الختمة الثالثة» · «الختمة ١٢» */
export const khatmaName = (n: number): string => (n >= 1 && n <= 10 ? `الدورة ${ORD[n - 1]}` : `الدورة ${ar(n)}`);
export function khatmaCount(n: number): string {
  return n === 1 ? "دورة واحدة" : n === 2 ? "دورتان" : n <= 10 ? `${ar(n)} دورات` : `${ar(n)} دورة`;
}
/** أيام الختمة (من يوم بدئها إلى يوم إتمامها، شاملةً الطرفين) — صفر إن لم يُعرف بدؤها */
export const khatmaDays = (k: Khatma): number => (isoOk(k.s) && k.s <= k.d ? daysBetween(k.s, k.d) + 1 : 0);

/** كل ما رُوجع: الختمات السابقة ثم الحالية (الأحدث يقصّ الأقدم)، بلا تراكب، والمتجاور المتطابق مدموج */
export function lastIntervals(st: Pick<ReviewState, "done" | "prev" | "m">, mode: RMode): Interval[] {
  if (st.m && st.m !== mode) return [];
  const ok = (e: Interval) => !!e && okPos(e.a) && okPos(e.b) && isoOk(e.d) && pidx(e.b, mode) >= pidx(e.a, mode);
  let all: Interval[] = [];
  for (const e of Array.isArray(st.prev) ? st.prev : []) if (ok(e)) all = addInterval(all, e, mode);
  for (const e of Array.isArray(st.done) ? st.done : []) if (ok(e)) all = addInterval(all, e, mode);
  const out: Interval[] = [];
  for (const e of all) {
    const p = out[out.length - 1];
    if (p && p.d === e.d && p.r === e.r && pidx(p.b, mode) + 1 === pidx(e.a, mode)) out[out.length - 1] = { ...p, b: e.b };
    else out.push(e);
  }
  return out;
}

/** إتمام الختمة الحالية: تُضاف إلى ختماتها مرة واحدة. d: يوم الإتمام · known: يوم البدء معروف */
export function closeKhatma(st: ReviewState, totalFaces: number, d: string, withStart = true): ReviewState {
  if (st.kc) return st;
  const first = st.done.map((e) => e.d).filter(isoOk).sort()[0];
  const s = withStart ? (isoOk(st.ks) && st.ks <= d ? st.ks : first && first <= d ? first : undefined) : undefined;
  const k: Khatma = { d, f: Math.round(totalFaces * 4) / 4, ...(s ? { s } : {}) };
  return { ...st, kc: true, kh: [...khatmas(st), k].slice(-300) };
}

/** بدء ختمة جديدة: ما رُوجع ينتقل إلى السابق (فتبقى تواريخه)، وتبدأ الخريطة فارغة */
export function startKhatma(st: ReviewState, mode: RMode, today: string, opt: { rev?: boolean; keepPrio?: boolean } = {}): ReviewState {
  return {
    ...st,
    u: Date.now(),
    prev: lastIntervals(st, mode).slice(0, 2000),
    done: [],
    prio: opt.keepPrio && Array.isArray(st.prio) ? st.prio : [],
    rev: opt.rev ?? st.rev,
    cel: false,
    kc: false,
    ks: today,
  };
}

/** قطعة في «سوري»: سورة كاملة أو جزء منها */
export interface SurahPiece {
  key: string;
  surah: number;
  from: Pos;
  to: Pos;
  lo: number;
  hi: number;
  faces: number;
  label: string;
  state: "new" | "part" | "done";
  /** done: أقدم ما فيها (يوم اكتملت مراجعتها كلها آخر مرة) · part: أحدث ما رُوجع منها */
  last?: string;
  rating?: Rating;
  /** g: ضمن وقتها · y: قرب وقتها أو ناقصة · r: تأخرت · z: لم تُراجَع */
  tone: "g" | "y" | "r" | "z";
}
export interface SurahRow extends SurahPiece {
  parts: SurahPiece[]; // فارغة إن كانت السورة قطعة واحدة
}
/** بعد كم يوم يتغيّر لون السورة */
export const FRESH_DAYS = 7;
export const LATE_DAYS = 14;

const rubIdx = (p: Pos): number => {
  let r = 0;
  for (let i = 0; i < RUB_STARTS.length; i++) {
    const [s, a] = RUB_STARTS[i];
    if (s < p.surah || (s === p.surah && a <= p.ayah)) r = i;
    else break;
  }
  return r;
};
/** آيات تبدأ عندها قطعة جديدة داخل السورة (بعد الآية a1 وحتى a2) */
function cutsIn(surah: number, a1: number, a2: number, unit: SurahUnit): number[] {
  if (unit === "s") return [];
  if (unit === "face") {
    const out: number[] = [];
    let p = pageOf(surah, a1);
    for (let a = a1 + 1; a <= a2; a++) {
      const q = pageOf(surah, a);
      if (q !== p) out.push(a);
      p = q;
    }
    return out;
  }
  const k = unit === "juz" ? 8 : unit === "hizb" ? 4 : 1;
  const out: number[] = [];
  for (let i = 0; i < RUB_STARTS.length; i += k) {
    const [s, a] = RUB_STARTS[i];
    if (s === surah && a > a1 && a <= a2) out.push(a);
  }
  return out;
}
function partLabel(from: Pos, to: Pos, unit: SurahUnit): string {
  const range = from.ayah === to.ayah ? `آية ${ar(from.ayah)}` : `من آية ${ar(from.ayah)} إلى ${ar(to.ayah)}`;
  if (unit === "juz") return `الجزء ${ar(Math.floor(rubIdx(from) / 8) + 1)}، ${range}`;
  if (unit === "hizb") return `الحزب ${ar(Math.floor(rubIdx(from) / 4) + 1)}، ${range}`;
  if (unit === "face") return `الوجه ${ar(pageOf(from.surah, from.ayah))}، ${range}`;
  return range;
}

/** «سوري»: كل سورة في المقرر (أو ما في المقرر منها)، مقسّمةً كما اختارت، وآخر مراجعة لكل قطعة.
    order "m": ترتيب المصحف · "h": ترتيب مسار حفظها */
export function surahRows(R: Resolved, st: ReviewState, today: string, unit: SurahUnit = "hizb", order: "m" | "h" = "m"): SurahRow[] {
  if (!R.scope) return [];
  const mode = R.mode;
  const S = pidx(R.scope.from, mode);
  const E = pidx(R.scope.to, mode);
  if (E < S) return [];
  const all = lastIntervals(st, mode).map((e) => ({ lo: pidx(e.a, mode), hi: pidx(e.b, mode), d: e.d, r: e.r }));
  const piece = (surah: number, a: number, b: number, label: string, key: string): SurahPiece => {
    const from = { surah, ayah: a };
    const to = { surah, ayah: b };
    const lo = pidx(from, mode);
    const hi = pidx(to, mode);
    let covered = 0;
    let minD = "";
    let maxD = "";
    let rating: Rating | undefined;
    for (const e of all) {
      const x = Math.max(lo, e.lo);
      const y = Math.min(hi, e.hi);
      if (y < x) continue;
      covered += y - x + 1;
      if (!minD || e.d < minD) minD = e.d;
      if (!maxD || e.d > maxD) maxD = e.d;
      if (!rating || WORSE[e.r] < WORSE[rating]) rating = e.r;
    }
    const total = hi - lo + 1;
    const state: SurahPiece["state"] = covered <= 0 ? "new" : covered >= total ? "done" : "part";
    const last = state === "done" ? minD : state === "part" ? maxD : undefined;
    const days = last ? Math.max(0, daysBetween(last, today)) : 0;
    const tone: SurahPiece["tone"] = state === "new" ? "z" : state === "part" ? "y" : days <= FRESH_DAYS ? "g" : days <= LATE_DAYS ? "y" : "r";
    return { key, surah, from, to, lo, hi, faces: Math.max(0.25, Math.round(rangeFaces(from, to, mode) * 4) / 4), label, state, last, rating, tone };
  };
  const rows: SurahRow[] = [];
  const step = mode === "asc" ? 1 : -1;
  for (let su = R.scope.from.surah; mode === "asc" ? su <= R.scope.to.surah : su >= R.scope.to.surah; su += step) {
    if (su < 1 || su > 114) break;
    const a1 = su === R.scope.from.surah ? R.scope.from.ayah : 1;
    const a2 = su === R.scope.to.surah ? Math.min(R.scope.to.ayah, lastAyah(su)) : lastAyah(su);
    if (a2 < a1) continue;
    const wholeSurah = a1 === 1 && a2 >= lastAyah(su);
    const name = wholeSurah ? surahName(su) : `${surahName(su)} (${ar(a1)} إلى ${ar(a2)})`;
    const cuts = cutsIn(su, a1, a2, unit);
    const row = piece(su, a1, a2, name, `s${su}`);
    const parts: SurahPiece[] = [];
    if (cuts.length) {
      const starts = [a1, ...cuts];
      starts.forEach((a, i) => {
        const b = i + 1 < starts.length ? starts[i + 1] - 1 : a2;
        parts.push(piece(su, a, b, partLabel({ surah: su, ayah: a }, { surah: su, ayah: b }, unit), `s${su}-${a}`));
      });
    }
    rows.push({ ...row, parts });
  }
  return order === "m" ? rows.sort((x, y) => x.surah - y.surah) : rows;
}
