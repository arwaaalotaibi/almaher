"use client";

import { useSyncExternalStore } from "react";
import { ALLOWED_ABSENCES, absenceMessage } from "./absence";
import { supabase } from "./supabase";
import { ayahCount } from "./surahs";
import { advanceByFaces, descRangeLabel, facesText, rangeFaces, spanLabel } from "./faces";
import { advanceByUnit, unitOf, type PlanUnit } from "./units";
import {
  hifzRangeLabel,
  MUSHAF_PAGES,
  pageOf,
  surahNumber,
  pageEnd,
  pageStart,
  refLabel,
} from "./mushaf";
import { descSegments, normalizeDescStart, type Pos as PathPos } from "./hifz-path";

/* ================== الأنواع ================== */

export type Goals = Record<string, string>;
export type GoalsDone = Record<string, boolean>;

/** اتجاه الحفظ: صاعد من البقرة نحو الناس، أو نازل من الناس نحو البقرة */
export type HifzDirection = "asc" | "desc";

export const DIRECTIONS: { key: HifzDirection; icon: string; label: string; hint: string }[] = [
  { key: "asc", icon: "⬆️", label: "من البقرة", hint: "صاعداً نحو الناس" },
  { key: "desc", icon: "⬇️", label: "من الناس", hint: "نازلاً نحو البقرة — سورةً سورة" },
];

/** هل حفظ الطالبة نازل (من الناس)؟ */
export function isDesc(plan?: Pick<CoursePlan, "direction"> | null): boolean {
  return plan?.direction === "desc";
}

/** هل مراجعة الطالبة نازلة؟ — تتبع اتجاه الحفظ ما لم يُحدَّد لها اتجاه خاص
    (كثيرات يحفظن صاعداً من البقرة ويراجعن نازلاً من الناس) */
export function isMurDesc(
  plan?: Pick<CoursePlan, "direction" | "murDirection"> | null
): boolean {
  return (plan?.murDirection ?? plan?.direction) === "desc";
}

/** خطة الفصل الخاصة بالطالبة */
export interface CoursePlan {
  meetings: number; // (قديم — غير مستخدم)
  hifz: number; // أوجه الحفظ
  tathbit: number; // أوجه التثبيت
  murajaah: number; // أوجه المراجعة لكل لقاء
  /** 📌 التثبيت = حفظ آخر كم لقاء؟ ١ (الافتراضي) أو ٢ أو ٣ — تُدمج مقاطعها في مقطع واحد */
  tathbitSessions?: number;
  /** 🚫 أقسام أُلغيت عن الطالبة هذا الفصل — تختفي من الجدول وشاشة التسميع والمطلوب،
      وتُحتسب نقاطها في السباق تلقائياً عند الحضور. إلغاء الحفظ يُلغي التثبيت معه */
  off?: Partial<Record<PlanPart, boolean>>;
  start?: string; // (قديم — نص حر)
  direction?: HifzDirection; // اتجاه الحفظ (الافتراضي: صاعد)
  murDirection?: HifzDirection; // اتجاه المراجعة (الافتراضي: كاتجاه الحفظ)
  startSurah?: string; // بداية الحفظ: السورة
  startAyah?: number; // بداية الحفظ: رقم الآية (في النازل: آخر آية تُحفظ أولاً — حافة الحفظ)
  murStartSurah?: string; // بداية المراجعة: السورة
  murStartAyah?: number; // بداية المراجعة: رقم الآية
  /** 🚪 الانسحاب: تاريخ تسجيله (yyyy-mm-dd) وسببه — تُستثنى المنسحبة من القوائم والسباق
      والإشعارات، ويبقى سجلّها محفوظاً ويمكن إعادة تفعيلها */
  withdrawnAt?: string;
  withdrawReason?: string;
  // تأكيد الفصل من الطالبة (تكتبها الدالة الآمنة almaher_confirm_plan)
  confirmedTerm?: string; // بداية الفصل الذي أكّدت خطته
  confirmedAt?: string;
  studentEditedTerm?: string; // الفصل الذي عدّلت فيه خطتها (مرة واحدة فقط)
  studentEditedAt?: string;
  planBeforeEdit?: Record<string, unknown>; // الخطة قبل تعديل الطالبة — للإدارة
  /** 📏 وحدة الحفظ (والتثبيت معه) ووحدة المراجعة — الافتراضي «وجه» */
  hifzUnit?: PlanUnit;
  murUnit?: PlanUnit;
  /** 🗂️ الخطط السابقة في هذا الفصل: كل نسخة تسري على اللقاءات قبل تاريخ until (yyyy-mm-dd)،
      وما بعده للخطة الحالية — فتعديل الخطة خلال الفصل لا يغيّر حكم اللقاءات الماضية */
  history?: PlanVersion[];
}

/** الحقول التي تتبدّل بين نسخ الخطة خلال الفصل */
export const VERSION_KEYS = [
  "hifz",
  "tathbit",
  "murajaah",
  "hifzUnit",
  "murUnit",
  "tathbitSessions",
  "off",
  "direction",
  "murDirection",
  "startSurah",
  "startAyah",
  "murStartSurah",
  "murStartAyah",
] as const;
export type PlanVersion = Partial<Pick<CoursePlan, (typeof VERSION_KEYS)[number]>> & {
  until: string; // أول لقاء تسري فيه النسخة التالية (yyyy-mm-dd)
  savedAt?: string;
};

/** الخطة السارية في تاريخ لقاء معيّن (yyyy-mm-dd): أقدم نسخة سابقة لم يحن انتهاؤها، وإلا الحالية */
export function planAt(plan: CoursePlan, date: string): CoursePlan {
  const h = plan.history;
  if (!h?.length || !date) return plan;
  const v = [...h].sort((a, b) => a.until.localeCompare(b.until)).find((x) => date < x.until);
  if (!v) return plan;
  const out: CoursePlan = { ...plan };
  for (const k of VERSION_KEYS) (out as unknown as Record<string, unknown>)[k] = (v as Record<string, unknown>)[k];
  return out;
}

/** لقطة حقول النسخة من خطة (لحفظها في السجلّ قبل التعديل) */
export function versionOf(plan: CoursePlan, until: string): PlanVersion {
  const v: PlanVersion = { until, savedAt: new Date().toISOString() };
  for (const k of VERSION_KEYS) (v as Record<string, unknown>)[k] = (plan as unknown as Record<string, unknown>)[k];
  return v;
}

/** تغيّر شيء من حقول النسخة؟ */
export function planVersionChanged(a: CoursePlan, b: CoursePlan): boolean {
  return VERSION_KEYS.some((k) => JSON.stringify(a[k] ?? null) !== JSON.stringify(b[k] ?? null));
}

export const EMPTY_PLAN: CoursePlan = {
  meetings: 0,
  hifz: 0,
  tathbit: 0,
  murajaah: 0,
  start: "",
  direction: "asc",
  startSurah: "",
  startAyah: 1,
  murStartSurah: "",
  murStartAyah: 1,
};

/** خيارات مدى التثبيت: حفظ آخر لقاء (الافتراضي) أو لقاءين أو ثلاثة */
export const TATHBIT_SPANS: { key: 1 | 2 | 3; label: string; hint: string }[] = [
  { key: 1, label: "آخر لقاء", hint: "حفظ اللقاء السابق فقط" },
  { key: 2, label: "آخر لقاءين", hint: "حفظ اللقاءين السابقين معاً" },
  { key: 3, label: "آخر ٣ لقاءات", hint: "حفظ اللقاءات الثلاثة السابقة معاً" },
];

/** أقسام الخطة الثلاثة */
export type PlanPart = "hifz" | "tathbit" | "murajaah";

export const PLAN_PARTS: { key: PlanPart; label: string; icon: string }[] = [
  { key: "hifz", label: "الحفظ", icon: "📖" },
  { key: "tathbit", label: "التثبيت", icon: "📌" },
  { key: "murajaah", label: "المراجعة", icon: "🔁" },
];

/** هل القسم مفعّل للطالبة؟ (التثبيت = حفظ سابق، فيُلغى بإلغاء الحفظ) */
export function partOn(plan: Pick<CoursePlan, "off"> | null | undefined, part: PlanPart): boolean {
  const off = plan?.off;
  if (!off) return true;
  if (part === "tathbit") return !off.tathbit && !off.hifz;
  return !off[part];
}

/** مفتاح قسم السجلّ (tasmi/tathbit/muraja) ← قسم الخطة */
export const RECITE_TO_PLAN = { tasmi: "hifz", tathbit: "tathbit", muraja: "murajaah" } as const;

/** مدى التثبيت الفعلي للخطة (١ إن لم يُحدَّد أو كانت القيمة غير صالحة) */
export function tathbitSpan(plan?: Pick<CoursePlan, "tathbitSessions"> | null): 1 | 2 | 3 {
  const n = plan?.tathbitSessions;
  return n === 2 || n === 3 ? n : 1;
}

/** دمج مقاطع حفظ متتالية (من الأقدم إلى الأحدث) في مقطع واحد: من بداية الأقدم إلى نهاية الأحدث.
    يعيد null إن لم يكن فيها مقطع مكتمل */
export function mergeReciteParts(parts: (RecitePart | null | undefined)[]): RecitePart | null {
  const done = parts.filter((p): p is RecitePart => !!p && p.status === "done" && !!p.fromSurah);
  if (done.length === 0) return null;
  const first = done[0];
  const last = done[done.length - 1];
  return {
    status: "done",
    fromSurah: first.fromSurah,
    fromAyah: first.fromAyah ?? 1,
    toSurah: last.toSurah || last.fromSurah,
    toAyah: last.toAyah ?? last.fromAyah ?? 1,
  };
}

/** نص بداية الحفظ للعرض */
export function hifzStartLabel(plan?: CoursePlan): string {
  if (!plan) return "";
  if (plan.startSurah) {
    const base = `سورة ${plan.startSurah} — آية ${(plan.startAyah ?? 1).toLocaleString("ar-EG")}`;
    return isDesc(plan) ? `${base} ⬇️ نزولاً` : base;
  }
  return plan.start?.trim() ?? "";
}

/** حصّة واحدة — أوجه الحفظ/التثبيت/المراجعة (+ تفصيل السورة اختياري) */
export interface SessionLog {
  id: string;
  date: string; // ISO
  hifz?: number; // أوجه الحفظ الجديد
  tathbit?: number; // أوجه التثبيت (= حفظ الحصة الفائتة)
  murajaah?: number; // أوجه المراجعة
  surah?: string; // اسم السورة (اختياري)
  fromAyah?: string;
  toAyah?: string;
  kind?: string; // (قديم — للتوافق)
  note?: string;
}

export interface Student {
  id: string;
  name: string;
  halaqaId: string;
  teacherId: string; // "" = بدون معلّمة بعد
  code: string; // رمز الدخول الخاص بالطالبة (٦ أرقام)
  track: TrackKey; // مسار الطالبة: حفظ / قراءة / تجويد
  plan: CoursePlan; // خطة الكورس
  sessions: SessionLog[]; // سجل إنجاز اللقاءات
  goals: Goals;
  done: GoalsDone;
  note?: string;
  phone?: string; // جوال الطالبة/وليّة أمرها — لإرسال الرمز عبر واتساب
  updatedAt?: string; // ISO
  agreedAt?: string; // ISO — وقت إقرار الطالبة باللائحة
  agreedVersion?: string; // نسخة اللائحة التي أقرّت بها
  lastSeen?: string; // ISO — آخر مرة فتحت فيها الطالبة التطبيق
  lastListen?: string; // ISO — 🎧 آخر مرة شغّلت التلاوة في مسمّعي
  listenDays?: number; // 🎧 عدد الأيام التي استمعت فيها في مسمّعي
}

/** رابط واتساب برسالة جاهزة — مع رقم (محادثة مباشرة) أو بدونه (اختيار جهة) */
export function whatsappLink(phone: string | undefined, text: string): string {
  let p = normalizeDigits(phone ?? "").replace(/[^\d+]/g, "");
  if (p.startsWith("+")) p = p.slice(1);
  else if (p.startsWith("00")) p = p.slice(2);
  else if (p.startsWith("05")) p = `966${p.slice(1)}`; // سعودي محلي
  else if (p.length === 9 && p.startsWith("5")) p = `966${p}`;
  const msg = encodeURIComponent(text);
  return p.length >= 11
    ? `https://wa.me/${p}?text=${msg}`
    : `https://wa.me/?text=${msg}`;
}

/** 📲 رسالة واتساب للمعلّمة عن ملاحظة طالبة على خطتها — مع الخطة الحالية كما في البرنامج */
export function planNoteForTeacher(
  st: Student,
  teacherName: string | undefined,
  halaqaLabel: string,
  note: string
): string {
  const p = st.plan ?? EMPTY_PLAN;
  const n = (v: number) => {
    const x = v || 0;
    return `${x.toLocaleString("ar-EG")} ${x >= 3 && x <= 10 && Number.isInteger(x) ? "أوجه" : "وجه"}`;
  };
  const lines: string[] = [];
  if (partOn(p, "hifz")) lines.push(`📖 الحفظ: ${n(p.hifz)} كل لقاء${hifzStartLabel(p) ? ` — يبدأ من ${hifzStartLabel(p)}` : ""}`);
  else lines.push("📖 الحفظ: ملغى هذا الفصل");
  if (partOn(p, "tathbit")) lines.push(`📌 التثبيت: ${n(p.tathbit)}`);
  else lines.push("📌 التثبيت: ملغى هذا الفصل");
  if (partOn(p, "murajaah"))
    lines.push(
      `🔁 المراجعة: ${n(p.murajaah)} كل لقاء${
        p.murStartSurah ? ` — تبدأ من سورة ${p.murStartSurah} — آية ${(p.murStartAyah ?? 1).toLocaleString("ar-EG")}` : ""
      }`
    );
  else lines.push("🔁 المراجعة: ملغاة هذا الفصل");
  return [
    `السلام عليكم ${teacherName ? `أ. ${teacherName}` : ""} 🌸`.replace("  ", " "),
    `الطالبة «${st.name}»${halaqaLabel ? ` — ${halaqaLabel}` : ""} كتبت ملاحظة على خطتها:`,
    `«${note.trim() || "—"}»`,
    "",
    "خطتها الحالية في البرنامج:",
    ...lines,
    "",
    "نرجو مراجعتها وإفادتنا بالصحيح لنعدّلها، وجزاكِ الله خيراً 🤍",
  ].join("\n");
}

/** نص رسالة رمز الدخول */
export function codeMessage(name: string, code: string): string {
  const link = codeLink(code);
  return (
    `السلام عليكم ورحمة الله 🌸\n` +
    `حياكِ الله «${name}» في تطبيق الماهر لحلقات التحفيظ\n\n` +
    `🔑 رمز دخولك: ${code}\n` +
    (link ? `🔗 اضغطي الرابط ويدخلك مباشرة:\n${link}\n\n` : "\n") +
    `وستجدين وردك وخطتك بإذن الله 🌙`
  );
}

/** رابط دخول مباشر: يفتح التطبيق ويُدخل الرمز تلقائياً */
export function codeLink(code: string): string {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  return origin ? `${origin}/?code=${code}` : "";
}

/** قائمة رموز حلقة كاملة — تُنسخ وتُرسل للمعلّمة لتوزّعها */
export function codesListMessage(
  halaqaLabel: string,
  rows: { name: string; code: string }[]
): string {
  const lines = rows
    .filter((r) => r.code)
    .map((r) => `• ${r.name}: ${r.code}\n  ${codeLink(r.code)}`);
  return (
    `🔑 رموز دخول طالبات ${halaqaLabel} — تطبيق الماهر\n` +
    `كل طالبة تضغط رابطها فيدخلها مباشرة، أو تكتب رمزها في التطبيق.\n\n` +
    lines.join("\n")
  );
}

export interface Halaqa {
  id: string;
  mosque: string; // مسجد البحر
  day: string; // الاثنين — قد يكون فارغاً
  termStart: string; // تاريخ بداية الفصل (ISO yyyy-mm-dd) — قد يكون فارغاً
  termSessions: number; // عدد لقاءات الفصل
  sardDate?: string; // يوم السرد القرآني (ISO yyyy-mm-dd) — محطة ذهبية بعد اللقاءات
  examDate?: string; // يوم الاختبار (ISO yyyy-mm-dd)
}

/* ================== محطات الفصل الذهبية ================== */

export interface Milestone {
  key: "sard" | "exam";
  icon: string;
  label: string;
  date: Date;
}

export const MILESTONE_META = [
  { key: "sard", icon: "🎙️", label: "السرد القرآني", field: "sardDate" },
  { key: "exam", icon: "🏁", label: "الاختبار", field: "examDate" },
] as const;

/** محطات الفصل المضبوطة لحلقةٍ ما (السرد ثم الاختبار) — بتواريخها */
export function termMilestones(h?: Halaqa | null): Milestone[] {
  if (!h) return [];
  return MILESTONE_META.flatMap((m) => {
    const v = h[m.field];
    if (!v) return [];
    const date = new Date(`${v}T00:00:00`);
    return isNaN(date.getTime())
      ? []
      : [{ key: m.key, icon: m.icon, label: m.label, date }];
  });
}

export interface Teacher {
  id: string;
  name: string;
  halaqaIds: string[];
  code?: string; // رمز دخولها (٦ أرقام) — لا يصل إلا للإدارة (RLS)
}

/** مفتاح المعلّمة المربوطة بهذا الجهاز (يُضبط عند الدخول بالرمز) */
export const TEACHER_PICK_KEY = "almaher-my-teacher-id";
export const TEACHER_CLAIMED_KEY = "almaher-teacher-claimed";

export function teacherCodeLink(code: string): string {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  return origin ? `${origin}/?teacher=${code}` : "";
}
export function teacherCodeMessage(name: string, code: string): string {
  const link = teacherCodeLink(code);
  return (
    `السلام عليكم ورحمة الله 🌷\n` +
    `حياكِ الله معلّمتنا «${name}» في تطبيق الماهر\n\n` +
    `🔑 رمز دخولك: ${code}\n` +
    (link ? `🔗 اضغطي الرابط ويدخلك مباشرة:\n${link}\n\n` : "\n") +
    `من شاشتك تسجّلين تسميع اللقاء لطالبات حلقتك، وتظهر لك بياناتهن وجداولهن.\n` +
    `📱 على آيفون: افتحي الرابط في سفاري ثم «مشاركة ← إضافة إلى الشاشة الرئيسية».`
  );
}
/** رمز معلّمة فريد من ٦ خانات */
export function genTeacherCode(existing: Teacher[]): string {
  // لا يتكرّر مع رموز المعلّمات ولا الطالبات — خانة الدخول الواحدة تقبل الاثنين
  const used = new Set(
    [...existing.map((t) => t.code), ...getState().students.map((s) => s.code)].filter(Boolean)
  );
  let c = "";
  do {
    c = String(Math.floor(100000 + Math.random() * 900000));
  } while (used.has(c));
  return c;
}

export interface Announcement {
  id: string;
  body: string;
  halaqaId: string; // "" = لكل الحلقات
  createdAt: string; // ISO
  pinned?: boolean; // مثبّت على واجهة الطالبة (واحد فقط)
  type?: string; // نوع الإشعار (NotifType)
  showAt?: string; // يظهر ابتداءً من (ISO) — للجدولة
  expiresAt?: string; // يختفي بعد (ISO) — لانتهاء الصلاحية
}

/** أنواع الإشعارات — لكل نوع أيقونة ولون */
export type NotifType =
  | "general"
  | "important"
  | "congrats"
  | "reminder"
  | "holiday";

export const NOTIF_TYPES: {
  key: NotifType;
  label: string;
  icon: string;
  cls: string; // لون الحدّ/الخلفية
}[] = [
  { key: "general", label: "عام", icon: "📢", cls: "border-plum-500 bg-plum-50" },
  { key: "important", label: "تنبيه مهم", icon: "⚠️", cls: "border-amber-500 bg-amber-50" },
  { key: "congrats", label: "تهنئة", icon: "🎉", cls: "border-emerald-500 bg-emerald-50" },
  { key: "reminder", label: "تذكير موعد", icon: "⏰", cls: "border-sky-500 bg-sky-50" },
  { key: "holiday", label: "إجازة", icon: "🌙", cls: "border-indigo-500 bg-indigo-50" },
];

export function notifTypeMeta(t?: string) {
  return NOTIF_TYPES.find((x) => x.key === t) ?? NOTIF_TYPES[0];
}

/** مقطع من خطة قراءة الكتاب: يوم قراءة أو اختبار */
export interface ReadingSegment {
  id: string;
  date: string; // ISO yyyy-mm-dd
  fromPage: number;
  toPage: number;
  isExam: boolean;
  note?: string;
  questions?: TajweedQuestion[]; // أسئلة القسم (اختياري)
}

/** تقدّم الطالبة في ورد قراءة: «تم» + نتيجة اختبار القسم */
export interface ReadingProgress {
  bookId: string;
  segmentId: string;
  studentId: string;
  done: boolean;
  score?: number;
  total?: number;
  updatedAt: string;
}

export interface Book {
  id: string;
  title: string;
  url: string; // رابط ملف الـPDF العام
  pages: number; // عدد صفحات الصور المجهّزة (0 = عرض PDF مباشر)
  imgBase: string; // رابط مجلد صور الصفحات
  readingPlan: ReadingSegment[]; // خطة القراءة الموزّعة على الأيام
  createdAt: string;
}

/** سجل قراءة إشعار من طالبة (لإيصال القراءة للإدارة) */
export interface NotifRead {
  announcementId: string;
  studentId: string;
  readAt?: string; // ISO — وقت القراءة
}

/** حالة قسم من التسميع: سمّعت (بمقطع) أو لم تسمّع */
export type ReciteStatus = "done" | "none";

/** مقطع قسم واحد: من (سورة، آية) ← إلى (سورة، آية) */
export interface RecitePart {
  status: ReciteStatus;
  fromSurah?: string;
  fromAyah?: number;
  toSurah?: string;
  toAyah?: number;
}

export const EMPTY_PART: RecitePart = { status: "none" };

/** سجلّ تسميع لقاء: حضور + الأقسام الثلاثة (كل قسم من سورة/آية إلى سورة/آية) */
export interface RecitationLog {
  id: string;
  studentId: string;
  date: string; // yyyy-mm-dd
  attended: boolean; // false = غائبة
  tasmi: RecitePart;
  muraja: RecitePart;
  tathbit: RecitePart;
  /** 🔄 دورة مراجعة جديدة في هذا اللقاء: مقطع مراجعة ثانٍ من بداية النطاق (الأول يختم الدورة السابقة) */
  muraja2?: RecitePart;
  /** 🔄 المعلّمة قرّرت أن الدورة الجديدة تبدأ من اللقاء التالي (بلا مقطع ثانٍ هنا) */
  newCycle?: boolean;
  note?: string;
  createdAt?: string;
  /** أوجه مكتملة لكل قسم — تُحسب عند التسجيل وتُحفظ رقماً، ومنها تحسب
      قاعدة البيانات ترتيب السباق دون كشف مقاطع الطالبة لغيرها */
  faces?: {
    tasmi: number;
    tathbit: number;
    muraja: number; // مجموع مقطعي المراجعة إن وُجد الثاني
    muraja2?: number;
    /** 📏 مطلوب اللقاء بالأوجه حين سُجّل (لخطط السطر/الربع/الحزب وتعديل الخطة خلال الفصل) — للسباق */
    req_tasmi?: number;
    req_muraja?: number;
  };
  /** ⭐ «ماهرة» في هذا اللقاء — بتقدير المعلّمة (تُحفظ داخل parts.star)، لها لوحة «الماهرات» ولا تدخل نقاط السباق */
  star?: boolean;
}

/** الأقسام كما تُحفظ في عمود parts (jsonb) — مع مقطع الدورة الجديدة وعلامتها إن وُجدا */
export function partsOf(rec: Pick<RecitationLog, "tasmi" | "muraja" | "tathbit" | "star" | "muraja2" | "newCycle">) {
  return {
    tasmi: rec.tasmi,
    muraja: rec.muraja,
    tathbit: rec.tathbit,
    ...(rec.star ? { star: true } : {}),
    ...(rec.muraja2?.status === "done" ? { muraja2: rec.muraja2 } : {}),
    ...(rec.newCycle ? { newCycle: true } : {}),
  };
}

/** نصّ مقطع المراجعة في سجلّ: الأول، ثم «🔄 ثم» مقطع الدورة الجديدة إن وُجد */
export function murajaLabel(log: Pick<RecitationLog, "muraja" | "muraja2">, reverse = false): string {
  const a = recitePartLabel(log.muraja, reverse);
  const b = log.muraja2?.status === "done" ? recitePartLabel(log.muraja2, reverse) : "";
  return a && b ? `${a} 🔄 ثم ${b}` : a || b;
}

/** أقسام سجلّ التسميع الثلاثة */
export const RECITE_PARTS = [
  { key: "tasmi", label: "التسميع (الحفظ الجديد)", icon: "📖" },
  { key: "muraja", label: "المراجعة", icon: "🔁" },
  { key: "tathbit", label: "التثبيت", icon: "📌" },
] as const;

function normPart(p: unknown): RecitePart {
  const o = (p ?? {}) as Record<string, unknown>;
  return {
    status: o.status === "done" ? "done" : "none",
    fromSurah: (o.fromSurah as string) || undefined,
    fromAyah: (o.fromAyah as number) ?? undefined,
    toSurah: (o.toSurah as string) || undefined,
    toAyah: (o.toAyah as number) ?? undefined,
  };
}

/** نص مقطع قسم: «الملك ١» أو «الملك ١ ← القلم ٥» */
/** نصّ المقطع. `reverse` للمراجعة النازلة بالصفحات: يُكتب من حيث تبدأ الطالبة
    (الطرف الأعلى) إلى حيث تنتهي: «الناس ١ ← الملك ٣٠» */
export function recitePartLabel(part?: RecitePart, reverse = false): string {
  if (!part || part.status !== "done" || !part.fromSurah) return "";
  const a = `${part.fromSurah} ${(part.fromAyah ?? 1).toLocaleString("ar-EG")}`;
  const b = `${part.toSurah || part.fromSurah} ${(
    part.toAyah ??
    part.fromAyah ??
    1
  ).toLocaleString("ar-EG")}`;
  if (a === b) return a;
  if (!reverse) return `${a} ← ${b}`;
  // الطرف الأعلى: إن كان آخر آية في سورة قصيرة تقع كلها في صفحة واحدة (الناس ٦) فالسورة
  // تُراجَع كاملة، فتُكتب من أوّلها: «الناس ١ ← الملك ٣٠»
  const topSurah = part.toSurah || part.fromSurah;
  const topAyah = part.toAyah ?? part.fromAyah ?? 1;
  const sn = surahNumber(topSurah);
  const top =
    sn > 0 && topAyah >= ayahCount(topSurah)
      ? `${topSurah} ${(1).toLocaleString("ar-EG")}`
      : b;
  return `${top} ← ${a}`;
}

/* ================== التجويد ================== */

export interface TajweedQuestion {
  q: string;
  options: string[]; // ٢–٤ خيارات
  answer: number; // فهرس الإجابة الصحيحة
}

export interface TajweedLesson {
  id: string;
  title: string;
  kind: "video" | "pdf";
  url: string;
  questions: TajweedQuestion[];
  createdAt: string;
}

/** نتيجة الطالبة في أسئلة درس (الأحدث تحلّ محل الأقدم) */
export interface TajweedResult {
  lessonId: string;
  studentId: string;
  score: number;
  total: number;
  answeredAt: string;
}

/** رابط تضمين للفيديو: يوتيوب → nocookie embed، وغيره يُعاد كما هو */
export function videoEmbedUrl(url: string): string {
  const m = url.match(
    /(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{6,})/
  );
  return m ? `https://www.youtube-nocookie.com/embed/${m[1]}` : "";
}

/* ================== الدعم والاقتراحات ================== */

export type SupportKind = "issue" | "idea" | "question" | "plan_issue" | "plan_edit" | "admin_msg";

export const SUPPORT_KINDS: { key: SupportKind; icon: string; label: string }[] = [
  { key: "issue", icon: "🛠️", label: "مشكلة تقنية" },
  { key: "idea", icon: "💡", label: "اقتراح" },
  { key: "question", icon: "💬", label: "استفسار" },
];

/** أيقونة واسم كل نوع (بما فيها تعديل الخطة الذي لا يُختار يدوياً) */
export const SUPPORT_KIND_META: Record<SupportKind, { icon: string; label: string }> = {
  issue: { icon: "🛠️", label: "مشكلة تقنية" },
  idea: { icon: "💡", label: "اقتراح" },
  question: { icon: "💬", label: "استفسار" },
  plan_issue: { icon: "⚠️", label: "خطأ في الخطة" },
  plan_edit: { icon: "✏️", label: "عدّلت خطتها" }, // (قديم — لم يعد التعديل متاحاً للطالبة)
  admin_msg: { icon: "✉️", label: "رسالة من الإدارة" }, // رسالة خاصة من الإدارة إلى الطالبة
};

/* ================== تأكيد خطة الفصل ==================
   في بداية كل فصل تؤكّد الطالبة خطتها («صحيحة» تُكتب داخل plan.confirmedTerm عبر
   الدالة الآمنة almaher_confirm_plan)، أو تبلّغ عن خطأ برسالة دعم plan_issue.
   بعد البلاغ لا تُطلب منها الشاشة حتى تعدّل الإدارة بياناتها، فتُطلب من جديد. */

export function planIssueBody(termStart: string, note: string): string {
  return `⚠️ خطأ في خطة فصل ${termStart}: ${note.trim()}`;
}

/** هل الطالبة منسحبة؟ (تُستثنى من القوائم النشطة والسباق والإشعارات) */
export const isWithdrawn = (s: Pick<Student, "plan">): boolean => !!s.plan?.withdrawnAt;
/** الطالبات النشطات فقط */
export const activeStudents = <T extends Pick<Student, "plan">>(list: T[]): T[] => list.filter((s) => !isWithdrawn(s));

/** آخر بلاغ خطأ للطالبة عن خطة هذا الفصل (أو null) */
export function lastPlanIssue(
  support: SupportMsg[],
  studentId: string,
  termStart: string
): SupportMsg | null {
  let last: SupportMsg | null = null;
  for (const m of support) {
    if (m.studentId !== studentId || m.kind !== "plan_issue" || !m.body.includes(termStart)) continue;
    // بلاغ ردّت عليه الإدارة (الخطة صحيحة) = مُعالَج، فلا يبقى «قائماً»
    if (m.status === "done" && m.reply) continue;
    if (!last || m.createdAt > last.createdAt) last = m;
  }
  return last;
}

/** آخر ردّ من الإدارة على ملاحظة الطالبة على خطة هذا الفصل (يُعرض لها في شاشة التأكيد) */
export function lastPlanReply(
  support: SupportMsg[],
  studentId: string,
  termStart: string
): SupportMsg | null {
  let last: SupportMsg | null = null;
  for (const m of support) {
    if (m.studentId !== studentId || m.kind !== "plan_issue" || !m.body.includes(termStart)) continue;
    if (!(m.status === "done" && m.reply)) continue;
    if (!last || m.createdAt > last.createdAt) last = m;
  }
  return last;
}

/** هل على الطالبة تأكيد خطتها الآن؟ مرة كل فصل، وتعود بعد أن تعدّل الإدارة بياناتها إثر بلاغها */
export function needsPlanConfirm(
  student: Student,
  halaqa: Halaqa | undefined,
  support: SupportMsg[]
): boolean {
  const termStart = halaqa?.termStart ?? "";
  if (!termStart) return false;
  const p = student.plan;
  if (
    !p ||
    (partOn(p, "hifz") ? (p.hifz ?? 0) : 0) + (partOn(p, "murajaah") ? (p.murajaah ?? 0) : 0) <= 0
  )
    return false;
  if (p.confirmedTerm === termStart) return false;
  const issue = lastPlanIssue(support, student.id, termStart);
  // بلاغ قائم لم تعدّل الإدارة بعده ⇒ لا نزعجها بالشاشة
  if (issue && (!student.updatedAt || issue.createdAt >= student.updatedAt)) return false;
  return true;
}

/** علامة حالة التأكيد للإدارة: ✅ أكّدت · ⚠️ أبلغت عن خطأ · ⏳ لم تؤكّد · "" لا فصل */
export function planConfirmMark(
  student: Student,
  halaqa: Halaqa | undefined,
  support: SupportMsg[]
): "" | "✅" | "⚠️" | "⏳" {
  const termStart = halaqa?.termStart ?? "";
  if (!termStart) return "";
  if (student.plan?.confirmedTerm === termStart) return "✅";
  const issue = lastPlanIssue(support, student.id, termStart);
  if (issue && (!student.updatedAt || issue.createdAt >= student.updatedAt)) return "⚠️";
  return "⏳";
}

export interface SupportMsg {
  id: string;
  studentId: string;
  kind: SupportKind;
  body: string;
  reply: string;
  status: "new" | "done";
  createdAt: string;
  repliedAt?: string;
}

/** نتيجة طالبة في فصل منتهٍ: ترتيبها في حلقتها ونقاطها وأوجه حفظها وحضورها ونجومها */
export interface TermResult {
  rank: number; // 0 = بلا نقاط
  of: number; // عدد المتسابقات في الحلقة (من لهنّ نقاط)
  points: number;
  faces: number;
  attends: number;
  stars: number;
}

/** صفّ نتيجة طالبة في فصل مغلق (جدول almaher_term_results) */
export interface TermResultRow extends TermResult {
  termId: string;
  studentId: string;
  termStart: string;
}

/** أرشيف فصل منتهٍ: جدوله + لقطة خطة كل طالبة عند الإغلاق —
    تكفي لإعادة بناء جدول الفصل القديم وأحكام سجلّاته */
export interface TermArchive {
  id: string;
  halaqaId: string;
  day: string;
  termStart: string;
  termSessions: number;
  /** result: نتيجة الطالبة النهائية في الفصل (تُحفظ عند الإغلاق — قد تغيب في أرشيف أقدم) */
  students: { id: string; name: string; plan: CoursePlan; result?: TermResult }[];
  closedAt: string;
}

/** إعدادات عامة تضبطها الإدارة (جدول almaher_settings) */
export interface AppSettings {
  studentRecite: boolean; // هل تسجّل الطالبة تسميعها بنفسها؟ الافتراضي: لا — الإدارة/المعلّمات فقط
  hideReading: boolean; // إخفاء تبويب القراءة عند الطالبة مؤقتاً
  hideTajweed: boolean; // إخفاء تبويب التجويد عند الطالبة مؤقتاً
  hidePlanConfirm: boolean; // إخفاء شاشة «تأكيد الخطة» عند الطالبة (تبقى علاماتها للإدارة)
  /** 👭 معلّمة ← معلّمات تشاركهنّ طالباتهنّ: تراهنّ وتسجّل لهنّ من رابطها (مثل حلقة مشتركة) */
  teacherShares: Record<string, string[]>;
  /** 🏆 لوحة الشرف المفتوحة للمعلّمات (تفتحها الإدارة): ٠ = مقفلة، ١ = الأولى … */
  honorOpen?: number;
}

export const DEFAULT_SETTINGS: AppSettings = {
  studentRecite: false,
  hideReading: false,
  hideTajweed: false,
  hidePlanConfirm: false,
  teacherShares: {},
};

/* ================== 🏅 متميزة اللقاء + 🏆 لوحة الشرف (v21) ==================
   week : period = تاريخ اللقاء — طالبة واحدة لكل معلّمة في الحلقة واللقاء
   month: period = yyyy-mm — طالبة أو أكثر */
export type HonorKind = "week" | "month";
export interface Honor {
  id: string;
  kind: HonorKind;
  period: string;
  halaqaId: string;
  teacherId: string; // "" = الإدارة
  studentId: string;
  createdAt: string;
}

export interface AppState {
  halaqas: Halaqa[];
  teachers: Teacher[];
  students: Student[];
  announcements: Announcement[];
  books: Book[];
  notifReads: NotifRead[];
  recitations: RecitationLog[];
  terms: TermArchive[];
  tajweed: TajweedLesson[];
  tajweedResults: TajweedResult[];
  readingProgress: ReadingProgress[];
  support: SupportMsg[];
  /** 🏅🏆 اختيارات المعلّمات (v21) — غير موجودة قبل تشغيل الملف */
  honors?: Honor[];
  /** 📜 نتائج الفصول المغلقة (v27): الطالبة لا يصلها إلا صفّها؛ الإدارة ترى الكل */
  termResults?: TermResultRow[];
  /** هل جدول نتائج الفصول موجود (v27 مُشغَّل)؟ قبله تُحفظ النتيجة داخل الأرشيف نفسه كي لا تضيع */
  termResultsReady?: boolean;
  settings: AppSettings;
  /** هل جدول رموز المعلّمات موجود (v12 مُشغَّل)؟ قبل ذلك لا نحاول الكتابة فيه */
  teacherCodesReady?: boolean;
}

export const EMPTY_GOALS: Goals = {};
export const EMPTY_DONE: GoalsDone = {};

/* ================== المسارات وأهداف كل مسار ================== */

export type TrackKey = "hifz" | "qiraah" | "tajweed";

export const TRACKS: TrackKey[] = ["hifz", "qiraah", "tajweed"];

export const TRACK_META: Record<TrackKey, { label: string; icon: string }> = {
  hifz: { label: "الحفظ", icon: "📖" },
  qiraah: { label: "القراءة", icon: "📚" },
  tajweed: { label: "التجويد", icon: "📗" },
};

export interface GoalItem {
  key: string;
  label: string;
  icon: string;
}

/** أهداف كل مسار — مسار الحفظ يبقى: حفظ + تثبيت + مراجعة */
export const TRACK_GOALS: Record<TrackKey, GoalItem[]> = {
  hifz: [
    { key: "hifz", label: "هدف الحفظ", icon: "📖" },
    { key: "tathbit", label: "هدف التثبيت", icon: "📌" },
    { key: "murajaah", label: "هدف المراجعة", icon: "🔁" },
  ],
  qiraah: [
    { key: "qiraah", label: "هدف القراءة", icon: "📚" },
    { key: "murajaah", label: "هدف المراجعة", icon: "🔁" },
  ],
  tajweed: [
    { key: "tajweed", label: "درس التجويد", icon: "📗" },
    { key: "tajweed_apply", label: "التطبيق", icon: "✍️" },
  ],
};

export function trackMeta(track: string) {
  return TRACK_META[(track as TrackKey)] ?? TRACK_META.hifz;
}

export function goalItems(track: string): GoalItem[] {
  return TRACK_GOALS[(track as TrackKey)] ?? TRACK_GOALS.hifz;
}

/* أنواع إنجاز اللقاء */
export const SESSION_KINDS = [
  { key: "hifz", label: "حفظ", icon: "📖" },
  { key: "tathbit", label: "تثبيت", icon: "📌" },
  { key: "murajaah", label: "مراجعة", icon: "🔁" },
] as const;

export function sessionKindMeta(k: string) {
  return SESSION_KINDS.find((x) => x.key === k) ?? SESSION_KINDS[0];
}

/* أوجه كل لقاء — التثبيت يُحسب تلقائياً (= حفظ آخر لقاء/لقاءين/٣ لقاءات بحسب الخطة) */
export const PLAN_FIELDS = [
  { key: "hifz", label: "أوجه الحفظ", icon: "📖" },
  { key: "murajaah", label: "أوجه المراجعة", icon: "🔁" },
] as const;

/* ================== مولّد جدول الفصل (العقل الذكي) ==================
   من: تاريخ بداية الفصل + يوم الحلقة + عدد اللقاءات + أوجه الخطة
   يُنتج: تاريخ كل لقاء + المطلوب فيه (حفظ/تثبيت/مراجعة) موزّعاً بذكاء. */

export interface ScheduleRow {
  n: number; // رقم اللقاء
  date: Date; // تاريخ اللقاء
  hifz: number; // أوجه الحفظ في هذا اللقاء
  tathbit: number;
  murajaah: number;
  hifzLabel: string; // مقطع الحفظ الجديد (سورة/آية) — إن عُرفت بداية الحفظ
  tathbitLabel: string; // مقطع التثبيت (= حفظ آخر لقاء أو لقاءين أو ثلاثة بحسب الخطة)
  murajaahLabel: string; // مقطع المراجعة — إن عُرفت بداية المراجعة
  cumHifz: number; // التراكمي حتى هذا اللقاء
  cumTathbit: number;
  cumMurajaah: number;
  /** 📏 المطلوب بوحدة خطة الطالبة (للعرض والحكم) — في الوحدة «وجه» يساوي الأوجه */
  hifzQty: number;
  tathbitQty: number;
  murajaahQty: number;
  hifzUnit: PlanUnit;
  murUnit: PlanUnit;
}

function dayNameToDow(day: string): number {
  // WEEK_DAYS: ["", "الأحد"(1)...] → getDay: الأحد=0 ⇒ index-1
  const i = WEEK_DAYS.indexOf(day);
  return i > 0 ? i - 1 : -1;
}

/** يوزّع مجموعاً على n خطوة توزيعاً متساوياً قدر الإمكان (تراكمي مدوّر) */
function spread(total: number, n: number): number[] {
  const out: number[] = [];
  let prev = 0;
  for (let i = 1; i <= n; i++) {
    const cum = Math.round((total * i) / n);
    out.push(cum - prev);
    prev = cum;
  }
  return out;
}

export function buildSchedule(
  halaqa: Pick<Halaqa, "day" | "termStart" | "termSessions">,
  plan: CoursePlan
): ScheduleRow[] | null {
  const n = halaqa.termSessions;
  const dow = dayNameToDow(halaqa.day);
  if (!halaqa.termStart || n < 1 || dow < 0) return null;

  const start = new Date(`${halaqa.termStart}T00:00:00`);
  if (isNaN(start.getTime())) return null;

  // أول لقاء: أول يوم موافق ليوم الحلقة في/بعد تاريخ البداية
  const first = new Date(start);
  while (first.getDay() !== dow) first.setDate(first.getDate() + 1);

  const posLabel = (a: PathPos, b: PathPos) => {
    const x = refLabel(a.surah, a.ayah);
    const y = refLabel(b.surah, b.ayah);
    return x === y ? x : `${x} ← ${y}`;
  };
  /** بداية الحفظ/المراجعة في نسخة خطة — نازلاً بالسور: «الناس ٦» (آخر آية) تعني السورة من أوّلها */
  const hStartOf = (p: CoursePlan): PathPos | null =>
    p.startSurah
      ? isDesc(p)
        ? normalizeDescStart({ surah: surahNumber(p.startSurah), ayah: p.startAyah || 1 })
        : { surah: surahNumber(p.startSurah), ayah: p.startAyah || 1 }
      : null;
  const mStartOf = (p: CoursePlan): PathPos | null =>
    p.murStartSurah
      ? isMurDesc(p)
        ? normalizeDescStart({ surah: surahNumber(p.murStartSurah), ayah: p.murStartAyah || 1 })
        : { surah: surahNumber(p.murStartSurah), ayah: p.murStartAyah || 1 }
      : null;
  const hKey = (p: CoursePlan) => `${p.startSurah ?? ""}|${p.startAyah ?? 1}|${p.direction ?? ""}`;
  const mKey = (p: CoursePlan) => `${p.murStartSurah ?? ""}|${p.murStartAyah ?? 1}|${p.murDirection ?? p.direction ?? ""}`;

  const rows: ScheduleRow[] = [];
  let prevP: CoursePlan | null = null;
  let hPosCur: PathPos | null = null;
  let mPosCur: PathPos | null = null;
  // حفظ اللقاءات السابقة (الأحدث آخراً) — التثبيت يدمج آخر k منها
  const recentH: { start: PathPos | null; end: PathPos | null; count: number; qty: number; label: string }[] = [];
  let ch = 0,
    ct = 0,
    cm = 0;

  for (let i = 0; i < n; i++) {
    const date = new Date(first);
    date.setDate(first.getDate() + i * 7);
    // 🗂️ الخطة السارية في هذا اللقاء (تعديل الخطة خلال الفصل يسري من لقائه فما بعد)
    const p = planAt(plan, dateKey(date));
    // بداية جديدة في هذه النسخة ⇒ يبدأ المؤشّر منها، وإلا يكمل من حيث انتهى
    if (!prevP || hKey(p) !== hKey(prevP)) hPosCur = hStartOf(p);
    if (!prevP || mKey(p) !== mKey(prevP)) mPosCur = mStartOf(p);
    prevP = p;

    // «الحفظ» و«المراجعة» = كمية كل لقاء بوحدة الخطة (تتراكم عبر المصحف) — القسم الملغى (🚫) = صفر
    const perH = partOn(p, "hifz") ? Math.max(0, Math.round((p.hifz || 0) * 4) / 4) : 0; // بدقة الربع
    const perM = partOn(p, "murajaah") ? Math.max(0, Math.round((p.murajaah || 0) * 4) / 4) : 0;
    const tOn = partOn(p, "tathbit");
    const hU = unitOf(p.hifzUnit);
    const mU = unitOf(p.murUnit);
    const hMode: "asc" | "surahDesc" = isDesc(p) ? "surahDesc" : "asc";
    const mMode: "asc" | "surahDesc" = isMurDesc(p) ? "surahDesc" : "asc"; // المراجعة النازلة بالسور كالحفظ
    const kT = tathbitSpan(p);

    // مقطع الحفظ الجديد لهذا اللقاء — بمقدار perH (بالوحدة) على المسار
    let hLabel = "";
    let hCount = perH; // بالأوجه
    let hQty = perH; // بالوحدة
    let hStart: PathPos | null = null;
    let hEnd: PathPos | null = null;
    if (hPosCur && perH > 0) {
      if (hU === "face") {
        const r = advanceByFaces(hPosCur, perH, hMode);
        hCount = r.faces;
        hQty = r.faces;
        hEnd = r.end;
        hStart = hPosCur;
        hPosCur = r.next;
      } else {
        const r = advanceByUnit(hPosCur, perH, hU, hMode);
        hCount = rangeFaces(hPosCur, r.end, hMode);
        hQty = r.qty;
        hEnd = r.end;
        hStart = hPosCur;
        hPosCur = r.next;
      }
      hLabel = hMode === "surahDesc" ? descRangeLabel(hStart, hEnd) : posLabel(hStart, hEnd);
    } else if (p.startSurah) {
      hCount = 0; // انتهى المصحف
      hQty = 0;
    }

    // التثبيت = حفظ آخر لقاء (الافتراضي) أو آخر لقاءين/ثلاثة مدمجاً من بداية الأقدم إلى نهاية الأحدث
    const span = tOn ? recentH.slice(-kT) : [];
    const tCount = span.reduce((s0, x) => s0 + x.count, 0);
    const tQty = span.reduce((s0, x) => s0 + x.qty, 0);
    const oldest = span[0];
    const newest = span[span.length - 1];
    const tLabel =
      span.length <= 1
        ? (newest?.label ?? "")
        : oldest.start && newest.end
          ? spanLabel(oldest.start, newest.end, hMode)
          : newest.label;

    // مقطع المراجعة (إن حُدّدت بدايتها): نازلاً يُكتب من الطرف الأعلى إلى الأدنى
    let mLabel = "";
    let mCount = perM;
    let mQty = perM;
    if (mPosCur && perM > 0) {
      if (mU === "face") {
        const r = advanceByFaces(mPosCur, perM, mMode);
        mLabel = posLabel(mPosCur, r.end); // نازلاً: «الناس ١ ← الملك ٣٠»
        mCount = r.faces;
        mQty = r.faces;
        mPosCur = r.next;
      } else {
        const r = advanceByUnit(mPosCur, perM, mU, mMode);
        mLabel = posLabel(mPosCur, r.end);
        mCount = rangeFaces(mPosCur, r.end, mMode);
        mQty = r.qty;
        mPosCur = r.next;
      }
    } else if (p.murStartSurah) {
      mCount = 0;
      mQty = 0;
    }

    ch += hCount;
    ct += tCount;
    cm += mCount;
    rows.push({
      n: i + 1,
      date,
      hifz: hCount,
      tathbit: tCount,
      murajaah: mCount,
      hifzLabel: hLabel,
      tathbitLabel: tLabel,
      murajaahLabel: mLabel,
      cumHifz: ch,
      cumTathbit: ct,
      cumMurajaah: cm,
      hifzQty: hQty,
      tathbitQty: tQty,
      murajaahQty: mQty,
      hifzUnit: hU,
      murUnit: mU,
    });
    recentH.push({ start: hStart, end: hEnd, count: hCount, qty: hQty, label: hLabel });
    if (recentH.length > kT) recentH.shift();
  }
  return rows;
}

/** رقم اللقاء الحالي/القادم (1-based)، و0 إن انتهى الفصل.
    يُبنى على آخر لقاء مسجَّل: إن سُجّل تسميع لقاء اليوم (أو أبعد)
    فالقادم هو ما يليه — لا نظل نشير للقاءٍ انتهى وسُمّع. */
export function currentSessionIndex(
  rows: ScheduleRow[],
  logs?: { date: string }[]
): number {
  const startOfToday = new Date().setHours(0, 0, 0, 0);
  const endOfToday = new Date().setHours(23, 59, 59, 999);
  const upcoming = rows.find((r) => r.date.getTime() >= startOfToday);
  let idx = upcoming ? upcoming.n : 0;
  if (idx > 0 && logs?.length) {
    const logged = new Set(logs.map((l) => l.date));
    // آخر لقاء وقع فعلاً (تاريخه ≤ اليوم) وله سجلّ — سجلّ بتاريخ
    // لقاء لم يحن بعدُ لا يقدّم المؤشر
    let last = 0;
    for (const r of rows)
      if (r.date.getTime() <= endOfToday && logged.has(dateKey(r.date)))
        last = r.n;
    if (last >= idx) idx = last + 1 > rows.length ? 0 : last + 1;
  }
  return idx;
}

/** مفتاح تاريخ yyyy-mm-dd (لمطابقة سجلّ التسميع باللقاء) */
export function dateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`;
}

/** ⭐ نجمة «ماهرة» تبدأ من هذا اللقاء (قرار الإدارة ١ أكتوبر ٢٠٢٦) */
export const STAR_FROM_SESSION = 4;

/** رقم اللقاء في جدول الفصل لتاريخ معيّن (0 = ليس من لقاءات الفصل) */
export function sessionNumberOf(
  halaqa: Pick<Halaqa, "day" | "termStart" | "termSessions"> | undefined,
  date: string
): number {
  const rows = halaqa ? buildSchedule(halaqa, EMPTY_PLAN) : null;
  return rows?.find((r) => dateKey(r.date) === date)?.n ?? 0;
}

/** هل يُسمح بنجمة «ماهرة» في هذا اللقاء؟ */
export function starAllowed(
  halaqa: Pick<Halaqa, "day" | "termStart" | "termSessions"> | undefined,
  date: string
): boolean {
  return sessionNumberOf(halaqa, date) >= STAR_FROM_SESSION;
}

/** 🔒 أول لقاء سابق في جدول الفصل لم يُسجَّل للطالبة (قبل date) — null إن كان كل ما قبله مسجّلاً.
    لا يُسجَّل لقاء قبل تسجيل كل ما قبله (حضوراً أو غياباً) — للجميع، والإدارة أيضاً */
export function missingEarlierSession(
  halaqa: Pick<Halaqa, "day" | "termStart" | "termSessions"> | undefined,
  studentId: string,
  recitations: Pick<RecitationLog, "studentId" | "date">[],
  date: string
): ScheduleRow | null {
  const rows = halaqa ? buildSchedule(halaqa, EMPTY_PLAN) : null;
  if (!rows) return null;
  const have = new Set(recitations.filter((r) => r.studentId === studentId).map((r) => r.date));
  return rows.find((r) => dateKey(r.date) < date && !have.has(dateKey(r.date))) ?? null;
}

export function formatSchedDate(d: Date): string {
  return d.toLocaleDateString("ar-u-ca-gregory-nu-arab", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}

export const WEEK_DAYS = [
  "",
  "الأحد",
  "الاثنين",
  "الثلاثاء",
  "الأربعاء",
  "الخميس",
  "الجمعة",
  "السبت",
];

const SEED: AppState = {
  halaqas: [
    { id: "yaqout-sat", mosque: "مسجد الياقوت", day: "السبت", termStart: "", termSessions: 0 },
    { id: "bahar-mon", mosque: "مسجد البحر", day: "الاثنين", termStart: "", termSessions: 0 },
    { id: "saad-tue", mosque: "مسجد سعد بن أبي وقاص", day: "الثلاثاء", termStart: "", termSessions: 0 },
    { id: "bahar-wed", mosque: "مسجد البحر", day: "الأربعاء", termStart: "", termSessions: 0 },
  ],
  teachers: [],
  students: [],
  announcements: [],
  books: [],
  notifReads: [],
  recitations: [],
  terms: [],
  tajweed: [],
  tajweedResults: [],
  readingProgress: [],
  support: [],
  settings: { ...DEFAULT_SETTINGS },
};

/* ================== المخزن المحلي (نسخة سريعة للعرض) ================== */

const KEY = "almaher-v1";
let cache: AppState | null = null;
const listeners = new Set<() => void>();

function load(): AppState {
  if (cache) return cache;
  if (typeof window === "undefined") return SEED;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AppState>;
      cache = {
        halaqas: Array.isArray(parsed.halaqas) ? parsed.halaqas : SEED.halaqas,
        teachers: Array.isArray(parsed.teachers) ? parsed.teachers : [],
        students: Array.isArray(parsed.students) ? parsed.students : [],
        announcements: Array.isArray(parsed.announcements)
          ? parsed.announcements
          : [],
        books: Array.isArray(parsed.books) ? parsed.books : [],
        notifReads: Array.isArray(parsed.notifReads) ? parsed.notifReads : [],
        recitations: Array.isArray(parsed.recitations) ? parsed.recitations : [],
        terms: Array.isArray(parsed.terms) ? parsed.terms : [],
        tajweed: Array.isArray(parsed.tajweed) ? parsed.tajweed : [],
        tajweedResults: Array.isArray(parsed.tajweedResults)
          ? parsed.tajweedResults
          : [],
        readingProgress: Array.isArray(parsed.readingProgress)
          ? parsed.readingProgress
          : [],
        support: Array.isArray(parsed.support) ? parsed.support : [],
        honors: Array.isArray(parsed.honors) ? parsed.honors : [],
        termResults: Array.isArray(parsed.termResults) ? parsed.termResults : [],
        termResultsReady: parsed.termResultsReady === true,
        settings: { ...DEFAULT_SETTINGS, ...(parsed.settings ?? {}) },
      };
    } else {
      cache = SEED;
    }
  } catch {
    cache = SEED;
  }
  return cache;
}

function persist(next: AppState) {
  cache = next;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* مساحة ممتلئة — نتجاهل */
  }
  listeners.forEach((fn) => fn());
}

export function getState(): AppState {
  return load();
}

export function setState(updater: (s: AppState) => AppState) {
  persist(updater(load()));
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function useApp(): AppState {
  return useSyncExternalStore(subscribe, load, () => SEED);
}

/** مفتاح تخزين هوية الطالبة على الجهاز (تُضبط عند الدخول بالرمز) */
export const STUDENT_PICK_KEY = "almaher-my-student-id";

/** توحيد الأرقام العربية والفارسية إلى إنجليزية + إزالة الفراغات */
export function normalizeDigits(input: string): string {
  return input
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/\s+/g, "");
}

export function uid(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2);
}

/* ================== المزامنة مع قاعدة البيانات ================== */

interface StudentRow {
  id: string;
  name: string;
  halaqa_id: string;
  teacher_id: string;
  code?: string; // (قديم) — الرموز الآن في almaher_student_codes
  track: string;
  plan: CoursePlan;
  sessions: SessionLog[];
  goals: Goals;
  done: GoalsDone;
  note: string;
  phone?: string;
  updated_at: string;
  agreed_at: string | null;
  agreed_version: string;
  last_seen?: string | null;
  last_listen?: string | null;
  listen_days?: number | null;
}

function syncAlert() {
  if (typeof window !== "undefined") {
    window.alert("تعذّر حفظ التغيير في قاعدة البيانات — تأكدي من الإنترنت وأعيدي المحاولة");
  }
}

/** ينفّذ عملية بعيدة، وينبّه عند الفشل (التعديل المحلي يبقى ظاهراً) */
function run(op: () => PromiseLike<{ error: unknown }>) {
  Promise.resolve(op())
    .then(({ error }) => {
      if (error) {
        console.error(error);
        syncAlert();
      }
    })
    .catch((e) => {
      console.error(e);
      syncAlert();
    });
}

/** جلب كل البيانات من قاعدة البيانات وتحديث العرض */
/* ================== 🗂️ أرشيف سجلات التسميع (v15) ==================
   نسخة كل سجلّ قبل حذفه أو تعديله — يكتبها مشغّل في قاعدة البيانات، وتقرؤها الإدارة فقط. */
export interface SessionHistoryRow {
  hid: number;
  op: "delete" | "update";
  changedAt: string; // ISO
  actor: string; // «الإدارة» / «المعلّمة فلانة» / «الطالبة»
  log: Omit<RecitationLog, "id" | "createdAt">;
  sessionId: string;
  createdAt?: string;
}

/** آخر عمليات الحذف/التعديل (الأحدث أولاً). ready=false: لم يُشغَّل v15 بعد */
export async function fetchSessionHistory(
  limit = 400
): Promise<{ ready: boolean; rows: SessionHistoryRow[] }> {
  const { data, error } = await supabase
    .from("almaher_sessions_history")
    .select("hid,op,changed_at,actor,session_id,student_id,log_date,attended,parts,faces,note,created_at")
    .order("changed_at", { ascending: false })
    .limit(limit);
  if (error) return { ready: false, rows: [] };
  const rows = (data ?? []).map((r) => {
    const parts = (r.parts ?? {}) as Record<string, unknown>;
    const f = (r.faces ?? {}) as Record<string, unknown>;
    return {
      hid: Number(r.hid),
      op: r.op === "delete" ? "delete" : "update",
      changedAt: r.changed_at as string,
      actor: (r.actor as string) || "",
      sessionId: r.session_id as string,
      createdAt: (r.created_at as string) ?? undefined,
      log: {
        studentId: r.student_id as string,
        date: r.log_date as string,
        attended: !!r.attended,
        tasmi: normPart(parts.tasmi),
        muraja: normPart(parts.muraja),
        tathbit: normPart(parts.tathbit),
        star: parts.star === true,
        note: (r.note as string) ?? "",
        faces:
          typeof f.tasmi === "number" || typeof f.tathbit === "number" || typeof f.muraja === "number"
            ? { tasmi: Number(f.tasmi) || 0, tathbit: Number(f.tathbit) || 0, muraja: Number(f.muraja) || 0 }
            : undefined,
      },
    } satisfies SessionHistoryRow;
  });
  return { ready: true, rows };
}

/** سجلّات تسميع أُضيفت ولم يكتمل حفظها بعد ← معرّفها النهائي في القاعدة */
const pendingAdds = new Map<string, Promise<string>>();

/** ⚠️ واجهة Supabase تُعيد ١٠٠٠ صف على الأكثر في الطلب الواحد — فتُجلب الجداول الكبيرة
    على دفعات حتى آخرها. (تجاوز سجلّ التسميع ١٠٠٠ صف في ١٤ أكتوبر فاختفت أقدم اللقاءات) */
const PAGE = 1000;
async function fetchAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>
): Promise<{ data: T[] | null; error: unknown }> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) return { data: from ? out : null, error };
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) return { data: out, error: null };
  }
}

export async function pullRemote(): Promise<void> {
  const [h, t, s, a, b, r, sess, trm, tj, tjr, rdp, sup, codes, setg, tcodes, hon, tres] = await Promise.all([
    supabase
      .from("almaher_halaqas")
      // «*» لا «أعمدة محدّدة»: يعمل قبل إضافة عمودَي السرد/الاختبار وبعدها
      .select("*")
      .order("created_at"),
    supabase.from("almaher_teachers").select("id,name,halaqa_ids").order("created_at"),
    fetchAll<StudentRow>((f, t) =>
      supabase
        .from("almaher_students")
        .select("id,name,halaqa_id,teacher_id,track,plan,sessions,goals,done,note,phone,updated_at,agreed_at,agreed_version,last_seen,last_listen,listen_days")
        .order("created_at")
        .order("id")
        .range(f, t)
    ),
    supabase
      .from("almaher_announcements")
      .select("id,body,halaqa_id,created_at,pinned,type,show_at,expires_at")
      .order("created_at", { ascending: false }),
    supabase
      .from("almaher_books")
      .select("id,title,url,pages,img_base,reading_plan,created_at")
      .order("created_at", { ascending: false }),
    fetchAll<{ announcement_id: string; student_id: string; read_at: string }>((f, t) =>
      supabase
        .from("almaher_notif_reads")
        .select("announcement_id,student_id,read_at")
        .order("read_at")
        .order("announcement_id")
        .order("student_id")
        .range(f, t)
    ),
    fetchAll<Record<string, unknown>>((f, t) =>
      supabase
        .from("almaher_sessions")
        .select("id,student_id,log_date,attended,parts,note,created_at,faces")
        .order("log_date", { ascending: false })
        // في اليوم نفسه: الأحدث أولاً — فإن تكرّر سجلّ لقاء يُعتمد «آخر تسجيل» في العرض والتعديل
        .order("created_at", { ascending: false })
        .order("id")
        .range(f, t)
    ),
    supabase
      .from("almaher_terms")
      .select("id,halaqa_id,day,term_start,term_sessions,students,closed_at")
      .order("closed_at", { ascending: false }),
    supabase
      .from("almaher_tajweed")
      .select("id,title,kind,url,questions,created_at")
      .order("created_at"),
    fetchAll<Record<string, unknown>>((f, t) =>
      supabase
        .from("almaher_tajweed_results")
        .select("lesson_id,student_id,score,total,answered_at")
        .order("answered_at")
        .order("lesson_id")
        .order("student_id")
        .range(f, t)
    ),
    fetchAll<Record<string, unknown>>((f, t) =>
      supabase
        .from("almaher_reading_progress")
        .select("book_id,segment_id,student_id,done,score,total,updated_at")
        .order("updated_at")
        .order("book_id")
        .order("segment_id")
        .order("student_id")
        .range(f, t)
    ),
    supabase
      .from("almaher_support")
      .select("id,student_id,kind,body,reply,status,created_at,replied_at")
      .order("created_at", { ascending: false }),
    // رموز الدخول — لا تُرجع إلا للإدارة/المعلّمات (RLS)
    supabase.from("almaher_student_codes").select("student_id,code"),
    // الإعدادات العامة (يقرؤها الجميع، تكتبها الإدارة)
    supabase.from("almaher_settings").select("key,value"),
    // رموز المعلّمات — للإدارة فقط (قبل تشغيل v12 يعيد خطأ يُتجاهل)
    supabase.from("almaher_teacher_codes").select("teacher_id,code"),
    // 🏅🏆 متميزات اللقاء ولوحة الشرف (v21 — قبل تشغيله يعيد خطأ يُتجاهل)
    fetchAll<Record<string, unknown>>((f, t) =>
      supabase.from("almaher_honors").select("id,kind,period,halaqa_id,teacher_id,student_id,created_at").order("created_at").order("id").range(f, t)
    ),
    // 📜 نتائج الفصول المغلقة (v27 — قبل تشغيله يعيد خطأ يُتجاهل)
    fetchAll<Record<string, unknown>>((f, t) =>
      supabase.from("almaher_term_results").select("term_id,student_id,term_start,rank,of_count,points,faces,attends,stars").order("term_start").order("student_id").range(f, t)
    ),
  ]);
  const teacherCodeMap = new Map(
    ((tcodes.data ?? []) as { teacher_id: string; code: string }[]).map((x) => [x.teacher_id, x.code])
  );
  const normFaces = (v: unknown): RecitationLog["faces"] => {
    const f = (v ?? {}) as Record<string, unknown>;
    return typeof f.tasmi === "number" || typeof f.tathbit === "number" || typeof f.muraja === "number"
      ? {
          tasmi: Number(f.tasmi) || 0,
          tathbit: Number(f.tathbit) || 0,
          muraja: Number(f.muraja) || 0,
          ...(typeof f.muraja2 === "number" ? { muraja2: f.muraja2 } : {}),
          ...(typeof f.req_tasmi === "number" ? { req_tasmi: f.req_tasmi } : {}),
          ...(typeof f.req_muraja === "number" ? { req_muraja: f.req_muraja } : {}),
        }
      : undefined;
  };
  const settingsRows = (setg.data ?? []) as { key: string; value: Record<string, unknown> }[];
  const reciteRow = settingsRows.find((x) => x.key === "student_recite");
  const tabsRow = settingsRows.find((x) => x.key === "student_tabs");
  const sharesRow = settingsRows.find((x) => x.key === "teacher_shares");
  const honorRow = settingsRows.find((x) => x.key === "honor_open");
  const settings: AppSettings = {
    ...DEFAULT_SETTINGS,
    ...(reciteRow && typeof reciteRow.value?.enabled === "boolean"
      ? { studentRecite: reciteRow.value.enabled as boolean }
      : {}),
    ...(tabsRow
      ? {
          hideReading: tabsRow.value?.hideReading === true,
          hideTajweed: tabsRow.value?.hideTajweed === true,
          hidePlanConfirm: tabsRow.value?.hidePlanConfirm === true,
        }
      : {}),
    ...(honorRow && typeof honorRow.value?.n === "number" ? { honorOpen: honorRow.value.n as number } : {}),
    ...(sharesRow && sharesRow.value && typeof sharesRow.value === "object"
      ? {
          teacherShares: Object.fromEntries(
            Object.entries(sharesRow.value).filter(([, v]) => Array.isArray(v))
          ) as Record<string, string[]>,
        }
      : {}),
  };
  if (h.error || t.error || s.error || a.error || b.error) {
    throw h.error ?? t.error ?? s.error ?? a.error ?? b.error;
  }
  const codeMap = new Map(
    (codes.data ?? []).map((row) => [row.student_id as string, row.code as string])
  );
  const ownStudents = ((s.data ?? []) as StudentRow[]).map((row) => ({
    id: row.id,
    name: row.name,
    halaqaId: row.halaqa_id,
    teacherId: row.teacher_id,
    code: codeMap.get(row.id) ?? row.code ?? "",
    track: (row.track as TrackKey) ?? "hifz",
    plan: { ...EMPTY_PLAN, ...row.plan },
    sessions: Array.isArray(row.sessions) ? row.sessions : [],
    goals: { ...EMPTY_GOALS, ...row.goals },
    done: { ...EMPTY_DONE, ...row.done },
    note: row.note,
    phone: row.phone ?? "",
    updatedAt: row.updated_at,
    agreedAt: row.agreed_at ?? undefined,
    agreedVersion: row.agreed_version ?? "",
    lastSeen: row.last_seen ?? undefined,
    lastListen: row.last_listen ?? undefined,
    listenDays: row.listen_days ?? 0,
  }));
  persist({
    halaqas: (h.data ?? []).map((row) => ({
      id: row.id as string,
      mosque: row.mosque as string,
      day: (row.day as string) ?? "",
      termStart: (row.term_start as string) ?? "",
      termSessions: (row.term_sessions as number) ?? 0,
      sardDate: (row.sard_date as string) ?? "",
      examDate: (row.exam_date as string) ?? "",
    })),
    teachers: (t.data ?? []).map((row) => ({
      id: row.id as string,
      name: row.name as string,
      halaqaIds: Array.isArray(row.halaqa_ids) ? (row.halaqa_ids as string[]) : [],
      code: teacherCodeMap.get(row.id as string) ?? "",
    })),
    students: ownStudents,
    announcements: (a.data ?? []).map((row) => ({
      id: row.id as string,
      body: row.body as string,
      halaqaId: (row.halaqa_id as string) ?? "",
      createdAt: row.created_at as string,
      pinned: (row.pinned as boolean) ?? false,
      type: (row.type as string) ?? "general",
      showAt: (row.show_at as string) ?? undefined,
      expiresAt: (row.expires_at as string) ?? undefined,
    })),
    books: (b.data ?? []).map((row) => ({
      id: row.id as string,
      title: row.title as string,
      url: row.url as string,
      pages: (row.pages as number) ?? 0,
      imgBase: (row.img_base as string) ?? "",
      readingPlan: Array.isArray(row.reading_plan)
        ? (row.reading_plan as ReadingSegment[])
        : [],
      createdAt: row.created_at as string,
    })),
    notifReads: (r.data ?? []).map((row) => ({
      announcementId: row.announcement_id as string,
      studentId: row.student_id as string,
      readAt: (row.read_at as string) ?? undefined,
    })),
    recitations: (sess.data ?? []).map((row) => {
      const parts = (row.parts ?? {}) as Record<string, unknown>;
      return {
        id: row.id as string,
        studentId: row.student_id as string,
        date: row.log_date as string,
        attended: (row.attended as boolean) ?? true,
        tasmi: normPart(parts.tasmi),
        muraja: normPart(parts.muraja),
        tathbit: normPart(parts.tathbit),
        muraja2: parts.muraja2 ? normPart(parts.muraja2) : undefined,
        newCycle: parts.newCycle === true || undefined,
        star: parts.star === true || undefined,
        note: (row.note as string) || undefined,
        createdAt: (row.created_at as string) ?? undefined,
        faces: normFaces(row.faces),
      };
    }),
    terms: (trm.data ?? []).map((row) => ({
      id: row.id as string,
      halaqaId: row.halaqa_id as string,
      day: (row.day as string) ?? "",
      termStart: row.term_start as string,
      termSessions: (row.term_sessions as number) ?? 0,
      students: Array.isArray(row.students)
        ? (row.students as TermArchive["students"])
        : [],
      closedAt: (row.closed_at as string) ?? "",
    })),
    tajweed: (tj.data ?? []).map((row) => ({
      id: row.id as string,
      title: row.title as string,
      kind: (row.kind as TajweedLesson["kind"]) ?? "video",
      url: (row.url as string) ?? "",
      questions: Array.isArray(row.questions)
        ? (row.questions as TajweedQuestion[])
        : [],
      createdAt: (row.created_at as string) ?? "",
    })),
    tajweedResults: (tjr.data ?? []).map((row) => ({
      lessonId: row.lesson_id as string,
      studentId: row.student_id as string,
      score: (row.score as number) ?? 0,
      total: (row.total as number) ?? 0,
      answeredAt: (row.answered_at as string) ?? "",
    })),
    readingProgress: (rdp.data ?? []).map((row) => ({
      bookId: row.book_id as string,
      segmentId: row.segment_id as string,
      studentId: row.student_id as string,
      done: (row.done as boolean) ?? false,
      score: (row.score as number) ?? undefined,
      total: (row.total as number) ?? undefined,
      updatedAt: (row.updated_at as string) ?? "",
    })),
    support: (sup.data ?? []).map((row) => ({
      id: row.id as string,
      studentId: row.student_id as string,
      kind: (row.kind as SupportKind) ?? "issue",
      body: (row.body as string) ?? "",
      reply: (row.reply as string) ?? "",
      status: (row.status as SupportMsg["status"]) ?? "new",
      createdAt: (row.created_at as string) ?? "",
      repliedAt: (row.replied_at as string) ?? undefined,
    })),
    honors: hon.error
      ? (getState().honors ?? [])
      : (hon.data ?? []).map((row) => ({
          id: row.id as string,
          kind: (row.kind as HonorKind) ?? "week",
          period: (row.period as string) ?? "",
          halaqaId: (row.halaqa_id as string) ?? "",
          teacherId: (row.teacher_id as string) ?? "",
          studentId: row.student_id as string,
          createdAt: (row.created_at as string) ?? "",
        })),
    termResults: tres.error
      ? (getState().termResults ?? [])
      : (tres.data ?? []).map((row) => ({
          termId: row.term_id as string,
          studentId: row.student_id as string,
          termStart: String(row.term_start ?? "").slice(0, 10),
          rank: Number(row.rank) || 0,
          of: Number(row.of_count) || 0,
          points: Number(row.points) || 0,
          faces: Number(row.faces) || 0,
          attends: Number(row.attends) || 0,
          stars: Number(row.stars) || 0,
        })),
    termResultsReady: !tres.error,
    settings,
    teacherCodesReady: !tcodes.error,
  });
}

function studentToRow(st: Student): StudentRow {
  return {
    id: st.id,
    name: st.name,
    halaqa_id: st.halaqaId,
    teacher_id: st.teacherId,
    track: st.track ?? "hifz",
    plan: st.plan ?? EMPTY_PLAN,
    sessions: st.sessions ?? [],
    goals: st.goals,
    done: st.done,
    note: st.note ?? "",
    phone: st.phone ?? "",
    updated_at: st.updatedAt ?? new Date().toISOString(),
    agreed_at: st.agreedAt ?? null,
    agreed_version: st.agreedVersion ?? "",
  };
}

/** رمز دخول رقمي فريد من ٦ خانات للطالبة */
export function genStudentCode(existing: Student[]): string {
  const used = new Set(
    [...existing.map((s) => s.code), ...getState().teachers.map((t) => t.code)].filter(Boolean)
  );
  let c = "";
  do {
    c = String(Math.floor(100000 + Math.random() * 900000));
  } while (used.has(c));
  return c;
}

/** رفع كل البيانات المحلية إلى قاعدة البيانات (استبدال كامل) */
export async function pushAll(state: AppState): Promise<void> {
  const wipe = [
    await supabase.from("almaher_announcements").delete().neq("id", ""),
    await supabase.from("almaher_students").delete().neq("id", ""),
    await supabase.from("almaher_teachers").delete().neq("id", ""),
    await supabase.from("almaher_halaqas").delete().neq("id", ""),
  ];
  for (const { error } of wipe) if (error) throw error;

  if (state.halaqas.length) {
    const { error } = await supabase
      .from("almaher_halaqas")
      .insert(
        state.halaqas.map((h) => ({
          id: h.id,
          mosque: h.mosque,
          day: h.day,
          term_start: h.termStart ?? "",
          term_sessions: h.termSessions ?? 0,
          sard_date: h.sardDate ?? "",
          exam_date: h.examDate ?? "",
        }))
      );
    if (error) throw error;
  }
  if (state.teachers.length) {
    const { error } = await supabase.from("almaher_teachers").insert(
      state.teachers.map((t) => ({
        id: t.id,
        name: t.name,
        halaqa_ids: t.halaqaIds,
      }))
    );
    if (error) throw error;
  }
  if (state.students.length) {
    const { error } = await supabase
      .from("almaher_students")
      .insert(state.students.map(studentToRow));
    if (error) throw error;
    // الرموز في جدولها الخاص (لا تقرؤه إلا الإدارة)
    const codes = state.students
      .filter((st) => st.code)
      .map((st) => ({ student_id: st.id, code: st.code }));
    if (codes.length) {
      const { error: cErr } = await supabase
        .from("almaher_student_codes")
        .upsert(codes);
      if (cErr) throw cErr;
    }
  }
  if (state.announcements?.length) {
    const { error } = await supabase.from("almaher_announcements").insert(
      state.announcements.map((n) => ({
        id: n.id,
        body: n.body,
        halaqa_id: n.halaqaId,
        created_at: n.createdAt,
        type: n.type ?? "general",
        pinned: n.pinned ?? false,
        show_at: n.showAt ?? null,
        expires_at: n.expiresAt ?? null,
      }))
    );
    if (error) throw error;
  }
}

/* تحديث لحظي: أي تغيير من جهاز آخر يُعاد جلبه تلقائياً */
let realtimeStarted = false;
export function subscribeRealtime() {
  if (realtimeStarted) return;
  realtimeStarted = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const refresh = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      pullRemote().catch(() => {
        /* بدون إنترنت — نبقى على النسخة المحلية */
      });
    }, 400);
  };
  const channel = supabase.channel("almaher-sync");
  for (const table of [
    "almaher_halaqas",
    "almaher_teachers",
    "almaher_students",
    "almaher_announcements",
    "almaher_books",
    "almaher_notif_reads",
    "almaher_sessions",
    "almaher_settings",
  ]) {
    channel.on("postgres_changes", { event: "*", schema: "public", table }, refresh);
  }
  channel.subscribe();
}

/* ================== الإجراءات (محلي فوري + حفظ بعيد) ================== */

export const actions = {
  /** من يسجّل التسميع: الطالبات أيضاً (true) أو الإدارة/المعلّمات فقط (false) */
  setStudentRecite(enabled: boolean) {
    setState((s) => ({ ...s, settings: { ...s.settings, studentRecite: enabled } }));
    run(() =>
      supabase.from("almaher_settings").upsert({
        key: "student_recite",
        value: { enabled },
        updated_at: new Date().toISOString(),
      })
    );
  },
  /** إظهار/إخفاء تبويبي القراءة والتجويد عند الطالبة (مؤقتاً حتى لا تتشتت) */
  setStudentTabs(patch: Partial<Pick<AppSettings, "hideReading" | "hideTajweed" | "hidePlanConfirm">>) {
    const cur = getState().settings;
    const next = {
      hideReading: patch.hideReading ?? cur.hideReading,
      hideTajweed: patch.hideTajweed ?? cur.hideTajweed,
      hidePlanConfirm: patch.hidePlanConfirm ?? cur.hidePlanConfirm,
    };
    setState((s) => ({ ...s, settings: { ...s.settings, ...next } }));
    run(() =>
      supabase.from("almaher_settings").upsert({
        key: "student_tabs",
        value: next,
        updated_at: new Date().toISOString(),
      })
    );
  },
  /** 👭 المعلّمات اللاتي تشاركهنّ هذه المعلّمة طالباتهنّ */
  setTeacherShares(teacherId: string, ids: string[]) {
    const cur = getState().settings.teacherShares ?? {};
    const next = { ...cur };
    if (ids.length) next[teacherId] = ids;
    else delete next[teacherId];
    setState((s) => ({ ...s, settings: { ...s.settings, teacherShares: next } }));
    run(() =>
      supabase.from("almaher_settings").upsert({
        key: "teacher_shares",
        value: next,
        updated_at: new Date().toISOString(),
      })
    );
  },
  /** 🏆 الإدارة تفتح لوحة شرف للمعلّمات (٠ = إقفال) */
  setHonorOpen(n: number) {
    setState((s) => ({ ...s, settings: { ...s.settings, honorOpen: n } }));
    run(() =>
      supabase.from("almaher_settings").upsert({ key: "honor_open", value: { n }, updated_at: new Date().toISOString() })
    );
  },
  /** تأكيد خطة الفصل من الطالبة («صحيحة») عبر الدالة الآمنة — يعيد true عند النجاح */
  async confirmPlan(studentId: string): Promise<boolean> {
    const { data, error } = await supabase.rpc("almaher_confirm_plan", { p_edit: null });
    if (error || !data || typeof data !== "object") return false;
    const plan = { ...EMPTY_PLAN, ...(data as CoursePlan) };
    const updatedAt = new Date().toISOString();
    setState((s) => ({
      ...s,
      students: s.students.map((st) => (st.id === studentId ? { ...st, plan, updatedAt } : st)),
    }));
    return true;
  },
  /** بلاغ الطالبة عن خطأ في خطتها — يصل الإدارة في صندوق الدعم، والتعديل من شاشة الإدارة */
  reportPlanIssue(studentId: string, termStart: string, note: string) {
    actions.addSupport(studentId, "plan_issue", planIssueBody(termStart, note));
  },
  addHalaqa(mosque: string, day: string) {
    const halaqa: Halaqa = {
      id: uid(),
      mosque: mosque.trim(),
      day,
      termStart: "",
      termSessions: 0,
    };
    setState((s) => ({ ...s, halaqas: [...s.halaqas, halaqa] }));
    run(() =>
      supabase.from("almaher_halaqas").insert({
        id: halaqa.id,
        mosque: halaqa.mosque,
        day: halaqa.day,
      })
    );
  },
  updateHalaqa(id: string, patch: Partial<Halaqa>) {
    setState((s) => ({
      ...s,
      halaqas: s.halaqas.map((h) => (h.id === id ? { ...h, ...patch } : h)),
    }));
    run(() =>
      supabase
        .from("almaher_halaqas")
        .update({
          ...(patch.mosque !== undefined && { mosque: patch.mosque }),
          ...(patch.day !== undefined && { day: patch.day }),
          ...(patch.termStart !== undefined && { term_start: patch.termStart }),
          ...(patch.termSessions !== undefined && {
            term_sessions: patch.termSessions,
          }),
          ...(patch.sardDate !== undefined && { sard_date: patch.sardDate }),
          ...(patch.examDate !== undefined && { exam_date: patch.examDate }),
        })
        .eq("id", id)
    );
  },
  removeHalaqa(id: string) {
    const affected = getState().teachers.filter((t) => t.halaqaIds.includes(id));
    setState((s) => ({
      ...s,
      halaqas: s.halaqas.filter((h) => h.id !== id),
      students: s.students.filter((st) => st.halaqaId !== id),
      teachers: s.teachers.map((t) => ({
        ...t,
        halaqaIds: t.halaqaIds.filter((hid) => hid !== id),
      })),
    }));
    // حذف الحلقة يحذف طالباتها تلقائياً في قاعدة البيانات (cascade)
    run(() => supabase.from("almaher_halaqas").delete().eq("id", id));
    for (const t of affected) {
      run(() =>
        supabase
          .from("almaher_teachers")
          .update({ halaqa_ids: t.halaqaIds.filter((hid) => hid !== id) })
          .eq("id", t.id)
      );
    }
  },

  addTeacher(name: string, halaqaIds: string[]) {
    const teacher: Teacher = { id: uid(), name: name.trim(), halaqaIds, code: genTeacherCode(getState().teachers) };
    setState((s) => ({ ...s, teachers: [...s.teachers, teacher] }));
    run(async () => {
      const ins = await supabase.from("almaher_teachers").insert({
        id: teacher.id,
        name: teacher.name,
        halaqa_ids: teacher.halaqaIds,
      });
      if (ins.error) return ins;
      return supabase.from("almaher_teacher_codes").upsert({ teacher_id: teacher.id, code: teacher.code });
    });
    return teacher.id;
  },
  /** رمز دخول (جديد) للمعلّمة — يُبطل الرمز السابق */
  setTeacherCode(id: string, code: string) {
    setState((s) => ({ ...s, teachers: s.teachers.map((t) => (t.id === id ? { ...t, code } : t)) }));
    run(() => supabase.from("almaher_teacher_codes").upsert({ teacher_id: id, code }));
  },
  updateTeacher(id: string, patch: Partial<Teacher>) {
    setState((s) => ({
      ...s,
      teachers: s.teachers.map((t) => (t.id === id ? { ...t, ...patch } : t)),
    }));
    run(() =>
      supabase
        .from("almaher_teachers")
        .update({
          ...(patch.name !== undefined && { name: patch.name }),
          ...(patch.halaqaIds !== undefined && { halaqa_ids: patch.halaqaIds }),
        })
        .eq("id", id)
    );
  },
  removeTeacher(id: string) {
    setState((s) => ({
      ...s,
      teachers: s.teachers.filter((t) => t.id !== id),
      students: s.students.map((st) =>
        st.teacherId === id ? { ...st, teacherId: "" } : st
      ),
    }));
    run(() =>
      supabase.from("almaher_students").update({ teacher_id: "" }).eq("teacher_id", id)
    );
    run(() => supabase.from("almaher_teachers").delete().eq("id", id));
  },

  addStudent(name: string, halaqaId: string, teacherId: string) {
    const student: Student = {
      id: uid(),
      name: name.trim(),
      halaqaId,
      teacherId,
      code: genStudentCode(getState().students),
      track: "hifz",
      plan: { ...EMPTY_PLAN },
      sessions: [],
      goals: { ...EMPTY_GOALS },
      done: { ...EMPTY_DONE },
      updatedAt: new Date().toISOString(),
    };
    setState((s) => ({ ...s, students: [...s.students, student] }));
    run(async () => {
      const ins = await supabase.from("almaher_students").insert(studentToRow(student));
      if (ins.error) return ins;
      return supabase
        .from("almaher_student_codes")
        .upsert({ student_id: student.id, code: student.code });
    });
  },
  updateStudent(id: string, patch: Partial<Student>) {
    const updatedAt = new Date().toISOString();
    setState((s) => ({
      ...s,
      students: s.students.map((st) =>
        st.id === id ? { ...st, ...patch, updatedAt } : st
      ),
    }));
    const st = getState().students.find((x) => x.id === id);
    if (st) {
      run(() =>
        supabase.from("almaher_students").update(studentToRow(st)).eq("id", id)
      );
      if (patch.code !== undefined && st.code)
        run(() =>
          supabase
            .from("almaher_student_codes")
            .upsert({ student_id: id, code: st.code })
        );
    }
  },
  removeStudent(id: string) {
    setState((s) => ({
      ...s,
      students: s.students.filter((st) => st.id !== id),
    }));
    run(() => supabase.from("almaher_students").delete().eq("id", id));
  },

  addAnnouncement(
    body: string,
    halaqaId: string,
    opts?: { type?: NotifType; pinned?: boolean }
  ) {
    const note: Announcement = {
      id: uid(),
      body: body.trim(),
      halaqaId,
      createdAt: new Date().toISOString(),
      type: opts?.type ?? "general",
      pinned: opts?.pinned ?? false,
    };
    setState((s) => ({
      ...s,
      // تثبيت واحد فقط: أي إشعار جديد مثبّت يُلغي تثبيت الباقي
      announcements: [
        note,
        ...(note.pinned
          ? s.announcements.map((n) => ({ ...n, pinned: false }))
          : s.announcements),
      ],
    }));
    if (note.pinned) {
      run(() =>
        supabase
          .from("almaher_announcements")
          .update({ pinned: false })
          .eq("pinned", true)
      );
    }
    Promise.resolve(
      supabase.from("almaher_announcements").insert({
        id: note.id,
        body: note.body,
        halaqa_id: note.halaqaId,
        created_at: note.createdAt,
        type: note.type,
        pinned: note.pinned,
      })
    )
      .then(({ error }) => {
        if (error) {
          console.error(error);
          syncAlert();
          return;
        }
        // إرسال Web Push للأجهزة المشتركة (لا يعطّل الحفظ إن فشل)
        supabase.functions
          .invoke("send-push", { body: { announcementId: note.id } })
          .catch((e) => console.error("push", e));
      })
      .catch((e) => {
        console.error(e);
        syncAlert();
      });
    // إشعار الجهاز (Web Push) لطالبات الحلقة المستهدفة — يتجاهل الإعلانات المجدولة للمستقبل
    void supabase.functions
      .invoke("almaher-push", { body: { kind: "announce", id: note.id } })
      .catch(() => {
        /* بلا اتصال أو الدالة غير منشورة — الإعلان محفوظ ويظهر داخل التطبيق على كل حال */
      });
  },

  /** تثبيت إشعار واحد على الواجهة (يُلغي تثبيت الباقي)، أو فكّ التثبيت */
  setAnnouncementPinned(id: string, pinned: boolean) {
    setState((s) => ({
      ...s,
      announcements: s.announcements.map((n) =>
        n.id === id ? { ...n, pinned } : pinned ? { ...n, pinned: false } : n
      ),
    }));
    if (pinned) {
      run(() =>
        supabase
          .from("almaher_announcements")
          .update({ pinned: false })
          .eq("pinned", true)
      );
    }
    run(() =>
      supabase.from("almaher_announcements").update({ pinned }).eq("id", id)
    );
  },
  removeAnnouncement(id: string) {
    setState((s) => ({
      ...s,
      announcements: s.announcements.filter((n) => n.id !== id),
    }));
    run(() => supabase.from("almaher_announcements").delete().eq("id", id));
  },
  /** تسجّل الطالبة قراءتها لإشعارات (لإيصال القراءة للإدارة) — عبر دالة آمنة،
     تتبّع غير حرج فلا ننبّه المستخدم عند الفشل. */
  recordNotifRead(studentId: string, announcementIds: string[]) {
    if (!studentId || announcementIds.length === 0) return;
    for (const announcement_id of announcementIds) {
      Promise.resolve(
        supabase.rpc("almaher_record_read", {
          p_aid: announcement_id,
          p_sid: studentId,
        })
      )
        .then(({ error }) => {
          if (error) console.error("notif read", error);
        })
        .catch((e) => console.error("notif read", e));
    }
  },
  /** الطالبة تسجّل ما سمّعته في اللقاء (تسميع/مراجعة/تثبيت) */
  addRecitation(log: Omit<RecitationLog, "id" | "createdAt">) {
    // 🛡️ سجلّ واحد للطالبة في اليوم: إن كان عندنا سجلّ لنفس اللقاء (ضغطتان متتاليتان مثلاً) يُعدَّل لا يُكرَّر
    const local = getState().recitations.find((r) => r.studentId === log.studentId && r.date === log.date);
    if (local) {
      actions.updateRecitation(local.id, log);
      return;
    }
    const rec: RecitationLog = {
      ...log,
      id: uid(),
      createdAt: new Date().toISOString(),
    };
    setState((s) => ({ ...s, recitations: [rec, ...s.recitations] }));
    const row = {
      log_date: rec.date,
      attended: rec.attended,
      parts: partsOf(rec),
      note: rec.note ?? "",
      faces: rec.faces ?? {},
    };
    let settle: (id: string) => void = () => {};
    pendingAdds.set(rec.id, new Promise<string>((r) => (settle = r)));
    run(async () => {
      // 🛡️ وإن لم يظهر السجلّ في الجهاز (بيانات ناقصة أو قديمة) نسأل القاعدة أولاً:
      // يوجد سجلّ لهذه الطالبة في هذا اليوم ⇒ يُعدَّل آخر تسجيل بدل إضافة نسخة ثانية
      const found = await supabase
        .from("almaher_sessions")
        .select("id")
        .eq("student_id", rec.studentId)
        .eq("log_date", rec.date)
        .order("created_at", { ascending: false })
        .limit(1);
      const existingId = (found.data?.[0] as { id?: string } | undefined)?.id;
      try {
        if (existingId) {
          setState((s) => ({
            ...s,
            recitations: s.recitations.filter((x) => x.id !== existingId).map((x) => (x.id === rec.id ? { ...x, id: existingId } : x)),
          }));
          return await supabase.from("almaher_sessions").update(row).eq("id", existingId);
        }
        return await supabase.from("almaher_sessions").insert({ id: rec.id, student_id: rec.studentId, ...row });
      } finally {
        settle(existingId ?? rec.id);
        pendingAdds.delete(rec.id);
      }
    });
  },
  /** تعديل سجلّ تسميع موجود — تصحيح خطأ دون إعادة الإدخال من البداية */
  updateRecitation(id: string, data: Omit<RecitationLog, "id" | "createdAt">) {
    setState((s) => ({
      ...s,
      recitations: s.recitations.map((x) =>
        x.id === id ? { ...x, ...data } : x
      ),
    }));
    // سجلّ أُضيف للتو ولم يصل للقاعدة بعد: ننتظره (وقد يكون صار سجلّاً قديماً موجوداً) ثم نعدّله
    const pending = pendingAdds.get(id);
    run(async () =>
      supabase
        .from("almaher_sessions")
        .update({
          log_date: data.date,
          attended: data.attended,
          parts: partsOf(data),
          note: data.note ?? "",
          faces: data.faces ?? {},
        })
        .eq("id", pending ? await pending : id)
    );
  },
  /** 🗂️ استرجاع نسخة من الأرشيف: تحلّ محلّ سجلّ اللقاء نفسه إن وُجد (فتُؤرشف نسخته الحالية
      بدورها)، وإلا يُعاد السجلّ المحذوف بمعرّفه الأصلي */
  restoreRecitation(h: SessionHistoryRow) {
    const cur = getState().recitations.find(
      (r) => r.id === h.sessionId || (r.studentId === h.log.studentId && r.date === h.log.date)
    );
    if (cur) {
      actions.updateRecitation(cur.id, h.log);
      return;
    }
    const rec: RecitationLog = {
      ...h.log,
      id: h.sessionId,
      createdAt: h.createdAt ?? new Date().toISOString(),
    };
    setState((s) => ({ ...s, recitations: [rec, ...s.recitations] }));
    run(() =>
      supabase.from("almaher_sessions").insert({
        id: rec.id,
        student_id: rec.studentId,
        log_date: rec.date,
        attended: rec.attended,
        parts: partsOf(rec),
        note: rec.note ?? "",
        faces: rec.faces ?? {},
        created_at: rec.createdAt,
      })
    );
  },
  removeRecitation(id: string) {
    setState((s) => ({
      ...s,
      recitations: s.recitations.filter((x) => x.id !== id),
    }));
    const pending = pendingAdds.get(id);
    run(async () => supabase.from("almaher_sessions").delete().eq("id", pending ? await pending : id));
  },
  /* ===== التجويد ===== */
  addTajweed(data: Omit<TajweedLesson, "id" | "createdAt">) {
    const lesson: TajweedLesson = {
      ...data,
      id: uid(),
      createdAt: new Date().toISOString(),
    };
    setState((s) => ({ ...s, tajweed: [...s.tajweed, lesson] }));
    run(() =>
      supabase.from("almaher_tajweed").insert({
        id: lesson.id,
        title: lesson.title,
        kind: lesson.kind,
        url: lesson.url,
        questions: lesson.questions,
      })
    );
    return lesson.id;
  },
  updateTajweed(id: string, patch: Partial<Omit<TajweedLesson, "id" | "createdAt">>) {
    setState((s) => ({
      ...s,
      tajweed: s.tajweed.map((l) => (l.id === id ? { ...l, ...patch } : l)),
    }));
    run(() =>
      supabase
        .from("almaher_tajweed")
        .update({
          ...(patch.title !== undefined && { title: patch.title }),
          ...(patch.kind !== undefined && { kind: patch.kind }),
          ...(patch.url !== undefined && { url: patch.url }),
          ...(patch.questions !== undefined && { questions: patch.questions }),
        })
        .eq("id", id)
    );
  },
  removeTajweed(id: string) {
    setState((s) => ({
      ...s,
      tajweed: s.tajweed.filter((l) => l.id !== id),
      tajweedResults: s.tajweedResults.filter((r) => r.lessonId !== id),
    }));
    run(async () => {
      await supabase.from("almaher_tajweed_results").delete().eq("lesson_id", id);
      return supabase.from("almaher_tajweed").delete().eq("id", id);
    });
  },
  /** تقدّم ورد القراءة: «تم» و/أو نتيجة اختبار القسم (دمج مع الموجود) */
  saveReadingProgress(
    bookId: string,
    segmentId: string,
    studentId: string,
    patch: { done?: boolean; score?: number; total?: number }
  ) {
    const prev = getState().readingProgress.find(
      (p) =>
        p.bookId === bookId &&
        p.segmentId === segmentId &&
        p.studentId === studentId
    );
    const merged: ReadingProgress = {
      bookId,
      segmentId,
      studentId,
      done: patch.done ?? prev?.done ?? false,
      score: patch.score ?? prev?.score,
      total: patch.total ?? prev?.total,
      updatedAt: new Date().toISOString(),
    };
    setState((s) => ({
      ...s,
      readingProgress: [
        ...s.readingProgress.filter(
          (p) =>
            !(
              p.bookId === bookId &&
              p.segmentId === segmentId &&
              p.studentId === studentId
            )
        ),
        merged,
      ],
    }));
    run(() =>
      supabase.from("almaher_reading_progress").upsert({
        book_id: bookId,
        segment_id: segmentId,
        student_id: studentId,
        done: merged.done,
        score: merged.score ?? null,
        total: merged.total ?? null,
        updated_at: merged.updatedAt,
      })
    );
  },
  /** حفظ نتيجة الطالبة في أسئلة درس — الأحدث تحلّ محل الأقدم */
  saveTajweedResult(lessonId: string, studentId: string, score: number, total: number) {
    const res: TajweedResult = {
      lessonId,
      studentId,
      score,
      total,
      answeredAt: new Date().toISOString(),
    };
    setState((s) => ({
      ...s,
      tajweedResults: [
        ...s.tajweedResults.filter(
          (r) => !(r.lessonId === lessonId && r.studentId === studentId)
        ),
        res,
      ],
    }));
    run(() =>
      supabase.from("almaher_tajweed_results").upsert({
        lesson_id: lessonId,
        student_id: studentId,
        score,
        total,
        answered_at: res.answeredAt,
      })
    );
  },

  /* ===== 🏅 متميزة اللقاء (واحدة لكل معلّمة في الحلقة واللقاء) ===== */
  setWeekHonor(halaqaId: string, date: string, teacherId: string, studentId: string | null) {
    const honor: Honor | null = studentId
      ? { id: uid(), kind: "week", period: date, halaqaId, teacherId, studentId, createdAt: new Date().toISOString() }
      : null;
    setState((s) => ({
      ...s,
      honors: [
        ...(s.honors ?? []).filter(
          (x) => !(x.kind === "week" && x.period === date && x.halaqaId === halaqaId && x.teacherId === teacherId)
        ),
        ...(honor ? [honor] : []),
      ],
    }));
    run(async () => {
      let del = supabase.from("almaher_honors").delete().eq("kind", "week").eq("period", date).eq("halaqa_id", halaqaId);
      del = teacherId ? del.eq("teacher_id", teacherId) : del.is("teacher_id", null);
      const r = await del;
      if (r.error || !honor) return r;
      return supabase.from("almaher_honors").insert({
        id: honor.id,
        kind: "week",
        period: date,
        halaqa_id: halaqaId,
        teacher_id: teacherId || null,
        student_id: honor.studentId,
      });
    });
  },
  /* ===== 🏆 لوحة الشرف الشهرية (طالبة أو أكثر) ===== */
  toggleMonthHonor(halaqaId: string, month: string, teacherId: string, studentId: string) {
    const cur = (getState().honors ?? []).find((x) => x.kind === "month" && x.period === month && x.studentId === studentId);
    if (cur) {
      setState((s) => ({ ...s, honors: (s.honors ?? []).filter((x) => x.id !== cur.id) }));
      run(() => supabase.from("almaher_honors").delete().eq("id", cur.id));
      return;
    }
    const honor: Honor = { id: uid(), kind: "month", period: month, halaqaId, teacherId, studentId, createdAt: new Date().toISOString() };
    setState((s) => ({ ...s, honors: [...(s.honors ?? []), honor] }));
    run(() =>
      supabase.from("almaher_honors").insert({
        id: honor.id,
        kind: "month",
        period: month,
        halaqa_id: halaqaId,
        teacher_id: teacherId || null,
        student_id: studentId,
      })
    );
  },

  /* ===== الدعم والاقتراحات ===== */
  addSupport(studentId: string, kind: SupportKind, body: string) {
    const msg: SupportMsg = {
      id: uid(),
      studentId,
      kind,
      body: body.trim(),
      reply: "",
      status: "new",
      createdAt: new Date().toISOString(),
    };
    setState((s) => ({ ...s, support: [msg, ...s.support] }));
    run(() =>
      supabase.from("almaher_support").insert({
        id: msg.id,
        student_id: msg.studentId,
        kind: msg.kind,
        body: msg.body,
      })
    );
  },
  /** رسالة خاصة من الإدارة/المعلّمة إلى طالبة واحدة: تظهر في صندوق الدعم عندها
      وتصلها إشعاراً على الجهاز (عبر الدالة almaher-push) */
  sendDirectMessage(studentId: string, body: string) {
    const msg: SupportMsg = {
      id: uid(),
      studentId,
      kind: "admin_msg",
      body: body.trim(),
      reply: "",
      status: "done",
      createdAt: new Date().toISOString(),
    };
    setState((s) => ({ ...s, support: [msg, ...s.support] }));
    run(() =>
      supabase.from("almaher_support").insert({
        id: msg.id,
        student_id: msg.studentId,
        kind: msg.kind,
        body: msg.body,
        status: "done",
      })
    );
    void supabase.functions
      .invoke("almaher-push", { body: { kind: "direct", student_id: studentId, body: msg.body } })
      .catch(() => {
        /* الإشعار إضافة — الرسالة محفوظة على كل حال */
      });
  },
  /** ردّ الإدارة — يُغلق الرسالة */
  replySupport(id: string, reply: string) {
    const repliedAt = new Date().toISOString();
    setState((s) => ({
      ...s,
      support: s.support.map((m) =>
        m.id === id
          ? { ...m, reply: reply.trim(), status: "done" as const, repliedAt }
          : m
      ),
    }));
    run(() =>
      supabase
        .from("almaher_support")
        .update({ reply: reply.trim(), status: "done", replied_at: repliedAt })
        .eq("id", id)
    );
  },
  removeSupport(id: string) {
    setState((s) => ({
      ...s,
      support: s.support.filter((m) => m.id !== id),
    }));
    run(() => supabase.from("almaher_support").delete().eq("id", id));
  },

  /** أرشفة الفصل المنتهي (جدوله + خطط طالباته) قبل بدء فصل جديد.
      نتائج الطالبات تذهب إلى جدولها الخاص (v27) فلا تقرأ طالبة نتيجة غيرها؛ وإن لم يُشغَّل الملف بعد
      بقيت داخل الأرشيف كي لا تضيع. */
  archiveTerm(t: Omit<TermArchive, "id" | "closedAt">) {
    const ready = getState().termResultsReady === true;
    const id = uid();
    const rows: TermResultRow[] = t.students.flatMap((x) =>
      x.result ? [{ ...x.result, termId: id, studentId: x.id, termStart: t.termStart }] : []
    );
    const arch: TermArchive = {
      ...t,
      students: ready ? t.students.map((x) => ({ id: x.id, name: x.name, plan: x.plan })) : t.students,
      id,
      closedAt: new Date().toISOString(),
    };
    setState((s) => ({
      ...s,
      terms: [arch, ...s.terms],
      termResults: ready ? [...(s.termResults ?? []), ...rows] : s.termResults,
    }));
    if (ready && rows.length)
      run(() =>
        supabase.from("almaher_term_results").insert(
          rows.map((r) => ({
            term_id: r.termId,
            student_id: r.studentId,
            halaqa_id: t.halaqaId,
            term_start: r.termStart,
            rank: r.rank,
            of_count: r.of,
            points: r.points,
            faces: r.faces,
            attends: r.attends,
            stars: r.stars,
          }))
        )
      );
    run(() =>
      supabase.from("almaher_terms").insert({
        id: arch.id,
        halaqa_id: arch.halaqaId,
        day: arch.day,
        term_start: arch.termStart,
        term_sessions: arch.termSessions,
        students: arch.students,
      })
    );
  },
  /** تحديث «آخر ظهور» للطالبة عند فتح التطبيق (صامت) */
  touchSeen(studentId: string) {
    if (!studentId) return;
    Promise.resolve(
      supabase.rpc("almaher_touch_seen", { p_sid: studentId })
    ).catch((e) => console.error("seen", e));
  },

  setBookPlan(id: string, plan: ReadingSegment[]) {
    setState((s) => ({
      ...s,
      books: s.books.map((bk) =>
        bk.id === id ? { ...bk, readingPlan: plan } : bk
      ),
    }));
    run(() =>
      supabase.from("almaher_books").update({ reading_plan: plan }).eq("id", id)
    );
  },
  renameBook(id: string, title: string) {
    const t = title.trim();
    if (!t) return;
    setState((s) => ({
      ...s,
      books: s.books.map((bk) => (bk.id === id ? { ...bk, title: t } : bk)),
    }));
    run(() => supabase.from("almaher_books").update({ title: t }).eq("id", id));
  },
  removeBook(id: string) {
    const book = getState().books.find((bk) => bk.id === id);
    setState((s) => ({ ...s, books: s.books.filter((bk) => bk.id !== id) }));
    run(() => supabase.from("almaher_books").delete().eq("id", id));
    const paths = [`${id}.pdf`];
    for (let p = 1; p <= (book?.pages ?? 0); p++) paths.push(`pages/${id}/p${p}`);
    for (let i = 0; i < paths.length; i += 100) {
      void supabase.storage.from("almaher-books").remove(paths.slice(i, i + 100));
    }
  },

  exportJSON(): string {
    return JSON.stringify(load(), null, 2);
  },
  importJSON(raw: string): boolean {
    try {
      const parsed = JSON.parse(raw) as Partial<AppState>;
      if (!Array.isArray(parsed.halaqas) || !Array.isArray(parsed.students)) {
        return false;
      }
      const state: AppState = {
        halaqas: parsed.halaqas,
        teachers: Array.isArray(parsed.teachers) ? parsed.teachers : [],
        students: parsed.students,
        announcements: Array.isArray(parsed.announcements)
          ? parsed.announcements
          : [],
        books: Array.isArray(parsed.books) ? parsed.books : getState().books,
        notifReads: Array.isArray(parsed.notifReads)
          ? parsed.notifReads
          : getState().notifReads,
        recitations: Array.isArray(parsed.recitations)
          ? parsed.recitations
          : getState().recitations,
        terms: Array.isArray(parsed.terms) ? parsed.terms : getState().terms,
        tajweed: Array.isArray(parsed.tajweed)
          ? parsed.tajweed
          : getState().tajweed,
        tajweedResults: Array.isArray(parsed.tajweedResults)
          ? parsed.tajweedResults
          : getState().tajweedResults,
        readingProgress: Array.isArray(parsed.readingProgress)
          ? parsed.readingProgress
          : getState().readingProgress,
        support: Array.isArray(parsed.support)
          ? parsed.support
          : getState().support,
        settings: getState().settings,
      };
      persist(state);
      pushAll(state).catch(() => syncAlert());
      return true;
    } catch {
      return false;
    }
  },
  resetAll() {
    const seed = structuredClone(SEED);
    persist(seed);
    pushAll(seed).catch(() => syncAlert());
  },
};

/* ================== أدوات عرض ================== */

export function halaqaTitle(h: Halaqa): string {
  return h.day ? `${h.mosque} — ${h.day}` : h.mosque;
}

/* ================== خطة قراءة الكتاب ================== */

function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`;
}

/** توليد خطة قراءة تلقائياً: توزيع الصفحات على الأيام ثم اختبار */
export function buildReadingPlan(
  totalPages: number,
  startISO: string,
  pagesPerDay: number,
  dows: number[], // أيام الأسبوع المسموحة (0=الأحد)، فارغ = كل يوم
  addExam: boolean
): ReadingSegment[] {
  if (!startISO || totalPages < 1 || pagesPerDay < 1) return [];
  const active = dows.length ? dows : [0, 1, 2, 3, 4, 5, 6];
  const d = new Date(`${startISO}T00:00:00`);
  if (isNaN(d.getTime())) return [];
  const segs: ReadingSegment[] = [];
  let page = 1;
  let guard = 0;
  while (page <= totalPages && guard < 2000) {
    if (active.includes(d.getDay())) {
      const to = Math.min(totalPages, page + pagesPerDay - 1);
      segs.push({
        id: uid(),
        date: ymd(d),
        fromPage: page,
        toPage: to,
        isExam: false,
      });
      page = to + 1;
    }
    d.setDate(d.getDate() + 1);
    guard++;
  }
  if (addExam) {
    while (!active.includes(d.getDay()) && guard < 2100) {
      d.setDate(d.getDate() + 1);
      guard++;
    }
    segs.push({
      id: uid(),
      date: ymd(d),
      fromPage: 1,
      toPage: totalPages,
      isExam: true,
      note: "اختبار على الكتاب كاملاً",
    });
  }
  return segs;
}

/** مقطع «اليوم» من خطة القراءة (أو الأقرب القادم) */
export function todaySegment(plan: ReadingSegment[]): {
  seg: ReadingSegment;
  when: "today" | "upcoming" | "past";
} | null {
  if (!plan.length) return null;
  const today = ymd(new Date());
  const sorted = [...plan].sort((a, b) => a.date.localeCompare(b.date));
  const exact = sorted.find((s) => s.date === today);
  if (exact) return { seg: exact, when: "today" };
  const next = sorted.find((s) => s.date > today);
  if (next) return { seg: next, when: "upcoming" };
  return { seg: sorted[sorted.length - 1], when: "past" };
}

export function segDateLabel(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  return d.toLocaleDateString("ar-u-ca-gregory-nu-arab", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
}

/* ================== تحويل الكتاب إلى صور صفحات ==================
   يُحوَّل الـPDF مرة واحدة عند الرفع إلى صور عالية الدقة، فتشاهد كل
   الطالبات نفس الصفحة المطابقة للأصل على أي جهاز وبفتح أسرع. */

const PAGE_W = 1600; // عرض صورة الصفحة بالبكسل

function canvasToBlob(
  c: HTMLCanvasElement,
  type: string,
  quality: number
): Promise<Blob | null> {
  return new Promise((res) => c.toBlob(res, type, quality));
}

export async function convertAndUploadBook(
  source: ArrayBuffer,
  title: string,
  opts: {
    existingId?: string; // إعادة معالجة كتاب موجود
    pdfAlreadyUploaded?: boolean;
    onProgress: (done: number, total: number) => void;
  }
): Promise<string | null> {
  const id = opts.existingId ?? uid();
  try {
    const pdfjs = await import("pdfjs-dist");
    pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
    const doc = await pdfjs.getDocument({
      data: source,
      cMapUrl: "/pdf-cmaps/",
      cMapPacked: true,
      standardFontDataUrl: "/pdf-fonts/",
    }).promise;
    const total = doc.numPages;

    // أفضل صيغة يدعمها المتصفح
    const probe = document.createElement("canvas");
    probe.width = probe.height = 2;
    const useWebp = probe.toDataURL("image/webp").startsWith("data:image/webp");
    const mime = useWebp ? "image/webp" : "image/jpeg";

    for (let p = 1; p <= total; p++) {
      const page = await doc.getPage(p);
      const scale = PAGE_W / page.getViewport({ scale: 1 }).width;
      const viewport = page.getViewport({ scale });
      const c = document.createElement("canvas");
      c.width = viewport.width;
      c.height = viewport.height;
      const ctx = c.getContext("2d")!;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: ctx, viewport }).promise;
      const blob = await canvasToBlob(c, mime, 0.82);
      if (!blob) return "تعذّر تجهيز صورة الصفحة";
      // الاستبدال (upsert) معطّل في تخزين هذا المشروع — نحذف ثم ندرج
      await supabase.storage.from("almaher-books").remove([`pages/${id}/p${p}`]);
      const up = await supabase.storage
        .from("almaher-books")
        .upload(`pages/${id}/p${p}`, blob, { contentType: mime });
      if (up.error) return up.error.message;
      page.cleanup();
      opts.onProgress(p, total);
    }

    if (!opts.pdfAlreadyUploaded) {
      await supabase.storage.from("almaher-books").remove([`${id}.pdf`]);
      const up = await supabase.storage
        .from("almaher-books")
        .upload(`${id}.pdf`, new Blob([source], { type: "application/pdf" }), {
          contentType: "application/pdf",
        });
      if (up.error) return up.error.message;
    }

    const pub = (p: string) =>
      supabase.storage.from("almaher-books").getPublicUrl(p).data.publicUrl;
    const book: Book = {
      id,
      title: title.trim() || "كتاب",
      url: pub(`${id}.pdf`),
      pages: total,
      imgBase: pub(`pages/${id}`),
      readingPlan: [],
      createdAt: new Date().toISOString(),
    };

    if (opts.existingId) {
      const upd = await supabase
        .from("almaher_books")
        .update({ pages: book.pages, img_base: book.imgBase })
        .eq("id", id);
      if (upd.error) return upd.error.message;
      setState((s) => ({
        ...s,
        books: s.books.map((bk) =>
          bk.id === id ? { ...bk, pages: book.pages, imgBase: book.imgBase } : bk
        ),
      }));
    } else {
      const ins = await supabase.from("almaher_books").insert({
        id: book.id,
        title: book.title,
        url: book.url,
        pages: book.pages,
        img_base: book.imgBase,
      });
      if (ins.error) return ins.error.message;
      setState((s) => ({ ...s, books: [book, ...s.books] }));
    }
    return null;
  } catch (e) {
    console.error(e);
    return "تعذّر فتح ملف الـPDF";
  }
}

/* ================== تحديدات/رسومات الكتاب ================== */

export interface Stroke {
  color: string;
  width: number;
  points: [number, number][]; // نقاط منسوبة 0..1
  alpha?: number; // شفافية الخط (قلم ~0.9، تظليل ~0.35)
}

export type BookAnnotations = Record<string, Stroke[]>; // مفتاح = رقم الصفحة

/* الإشارات المرجعية تُخزَّن مع الكتابات في نفس السجل تحت مفتاح محجوز */
const BM_KEY = "__bm";

export async function loadAnnotations(
  studentId: string,
  bookId: string
): Promise<{ ann: BookAnnotations; bookmarks: number[] }> {
  const { data, error } = await supabase
    .from("almaher_annotations")
    .select("data")
    .eq("id", `${studentId}:${bookId}`)
    .maybeSingle();
  if (error || !data) return { ann: {}, bookmarks: [] };
  const raw = (data.data ?? {}) as Record<string, unknown>;
  const bookmarks = Array.isArray(raw[BM_KEY]) ? (raw[BM_KEY] as number[]) : [];
  const ann: BookAnnotations = {};
  for (const [k, v] of Object.entries(raw)) {
    if (k !== BM_KEY && Array.isArray(v)) ann[k] = v as Stroke[];
  }
  return { ann, bookmarks };
}

export async function saveAnnotations(
  studentId: string,
  bookId: string,
  ann: BookAnnotations,
  bookmarks: number[]
): Promise<void> {
  await supabase.from("almaher_annotations").upsert({
    id: `${studentId}:${bookId}`,
    student_id: studentId,
    book_id: bookId,
    data: { ...ann, [BM_KEY]: bookmarks },
    updated_at: new Date().toISOString(),
  });
}

/* 🧭 بيانات خاصّة بالطالبة (غير الكتابات): تُخزَّن في جدول الكتابات نفسه بمفتاح مستقلّ —
   تقرؤها وتكتبها الطالبة نفسها فقط (والإدارة)، فلا جدول جديد */
export async function loadStudentBlob<T>(studentId: string, key: string): Promise<T | null> {
  try {
    const { data, error } = await supabase
      .from("almaher_annotations")
      .select("data")
      .eq("id", `${studentId}:${key}`)
      .maybeSingle();
    if (error || !data) return null;
    return (data.data ?? null) as T | null;
  } catch {
    return null;
  }
}

export async function saveStudentBlob(studentId: string, key: string, value: unknown): Promise<boolean> {
  try {
    const { error } = await supabase.from("almaher_annotations").upsert({
      id: `${studentId}:${key}`,
      student_id: studentId,
      book_id: key,
      data: value,
      updated_at: new Date().toISOString(),
    });
    return !error;
  } catch {
    return false;
  }
}

export function arabicCount(n: number, single: string, dual: string, plural: string): string {
  if (n === 0) return `لا ${plural}`;
  if (n === 1) return single;
  if (n === 2) return dual;
  if (n <= 10) return `${n.toLocaleString("ar-EG")} ${plural}`;
  // فوق العشرة: تمييز مفرد بلا «واحدة» — «١٠٣ طالبة» لا «١٠٣ طالبة واحدة»
  return `${n.toLocaleString("ar-EG")} ${single.replace(/\s+واحدة?$/, "")}`;
}

export function studentCountLabel(n: number): string {
  return arabicCount(n, "طالبة واحدة", "طالبتان", "طالبات");
}

/** الإشعارات التي تخصّ مجموعة حلقات معيّنة (بالإضافة إلى إشعارات «الكل») */
export function announcementsFor(
  all: Announcement[],
  halaqaIds: string[]
): Announcement[] {
  return all.filter((n) => n.halaqaId === "" || halaqaIds.includes(n.halaqaId));
}

/** الإشعارات الظاهرة الآن: تخصّ الحلقة + بدأ ظهورها + لم تنتهِ صلاحيتها */
export function visibleAnnouncements(
  all: Announcement[],
  halaqaIds: string[]
): Announcement[] {
  const now = Date.now();
  return announcementsFor(all, halaqaIds).filter((n) => {
    if (n.showAt && new Date(n.showAt).getTime() > now) return false;
    if (n.expiresAt && new Date(n.expiresAt).getTime() <= now) return false;
    return true;
  });
}

/** عدد الطالبات اللواتي قرأن إشعاراً معيّناً */
export function readCountFor(reads: NotifRead[], announcementId: string): number {
  return reads.filter((x) => x.announcementId === announcementId).length;
}

/** خريطة: معرّف الطالبة → وقت قراءتها لإشعار معيّن */
export function notifReadMap(
  reads: NotifRead[],
  announcementId: string
): Record<string, string | undefined> {
  const m: Record<string, string | undefined> = {};
  for (const x of reads)
    if (x.announcementId === announcementId) m[x.studentId] = x.readAt ?? "";
  return m;
}

/** وقت نسبي بالعربية: الآن / قبل ٥ دقائق / أمس / التاريخ */
export function timeAgo(iso?: string): string {
  if (!iso) return "لم تظهر بعد";
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.floor(diff / 60000);
  if (min < 1) return "الآن";
  if (min < 60) return `قبل ${min.toLocaleString("ar-EG")} دقيقة`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `قبل ${hr.toLocaleString("ar-EG")} ساعة`;
  const d = Math.floor(hr / 24);
  if (d === 1) return "أمس";
  if (d < 7) return `قبل ${d.toLocaleString("ar-EG")} أيام`;
  return new Date(iso).toLocaleDateString("ar-u-ca-gregory-nu-arab", {
    day: "numeric",
    month: "long",
  });
}

/** الإشعار المثبّت على الواجهة (إن وُجد ضمن الظاهرة) */
export function pinnedAnnouncement(
  all: Announcement[],
  halaqaIds: string[]
): Announcement | null {
  return visibleAnnouncements(all, halaqaIds).find((n) => n.pinned) ?? null;
}

const SEEN_KEY = "almaher-notif-seen";

/** آخر وقت شاهدت فيه الإشعارات على هذا الجهاز */
export function getNotifSeen(): number {
  if (typeof window === "undefined") return 0;
  return Number(window.localStorage.getItem(SEEN_KEY) ?? 0);
}

export function markNotifSeen() {
  if (typeof window !== "undefined") {
    window.localStorage.setItem(SEEN_KEY, String(Date.now()));
  }
}

export function countUnseen(list: Announcement[], seen: number): number {
  return list.filter((n) => new Date(n.createdAt).getTime() > seen).length;
}

export function formatNotifDate(iso: string): string {
  return new Date(iso).toLocaleDateString("ar-u-ca-gregory-nu-arab", {
    day: "numeric",
    month: "long",
  });
}

/* ===== إشعارات ذكية تلقائية (تُولَّد من بيانات الطالبة، بلا إدخال) ===== */

export interface SmartNotif {
  id: string; // ثابت ليعمل تتبّع القراءة
  type: NotifType;
  icon: string;
  title: string;
  body: string;
}

function daysUntil(d: Date): number {
  const startToday = new Date();
  startToday.setHours(0, 0, 0, 0);
  const target = new Date(d);
  target.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - startToday.getTime()) / 86400000);
}

function whenLabel(days: number): string {
  if (days <= 0) return "اليوم";
  if (days === 1) return "غداً";
  if (days === 2) return "بعد يومين";
  return `بعد ${days.toLocaleString("ar-EG")} أيام`;
}

/** تذكيرات الطالبة المولّدة تلقائياً من جدولها وخطط قراءتها */
export function autoNotifsFor(
  student: Student,
  halaqa: Halaqa | undefined,
  books: Book[],
  recitations: RecitationLog[] = []
): SmartNotif[] {
  const out: SmartNotif[] = [];

  // نتيجة اللقاءات المعتمَدة (آخر ١٤ يوماً): تشجيع للحاضرة بما سمّعته، ورسالة لطيفة للغائبة —
  // نفس نصّ إشعار الجهاز، حتى تراه من لم تفعّل الإشعارات
  const PRAISE = [
    "ما شاء الله تبارك الله 🌟 استمرّي، فكل وجه تحفظينه نور لكِ",
    "أحسنتِ وبوركتِ 🌸 «خيركم من تعلّم القرآن وعلّمه»",
    "طوبى لكِ يا حاملة القرآن 💛 لقاء اليوم أُنجز، ووردكِ القادم بانتظاركِ",
    "بارك الله في حفظكِ وثبّته في صدركِ 🤍 راجعي وردكِ غداً ليبقى راسخاً",
  ];
  const cutoff = new Date(Date.now() - 14 * 86400000).toISOString().slice(0, 10);
  const mine = recitations
    .filter((r) => r.studentId === student.id && r.date >= cutoff)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 3);
  const firstName = student.name.trim().split(/\s+/)[0] || "";
  for (const r of mine) {
    const when = new Date(`${r.date}T00:00:00`).toLocaleDateString("ar-u-ca-gregory-nu-arab", {
      weekday: "long",
      day: "numeric",
      month: "long",
    });
    if (r.attended) {
      const f = r.faces ?? { tasmi: 0, tathbit: 0, muraja: 0 };
      const parts: string[] = [];
      if (f.tasmi) parts.push(`📖 حفظ ${facesText(f.tasmi)}`);
      if (f.tathbit) parts.push(`📌 تثبيت ${facesText(f.tathbit)}`);
      if (f.muraja) parts.push(`🔁 مراجعة ${facesText(f.muraja)}`);
      const praise = PRAISE[(r.date.replace(/-/g, "").length + r.id.charCodeAt(0)) % PRAISE.length];
      out.push({
        id: `auto:session:${r.id}:ok`,
        type: "congrats",
        icon: "✅",
        title: `أحسنتِ يا ${firstName} ✅ — لقاء ${when}`,
        body: (parts.length ? `سمّعتِ: ${parts.join(" · ")}\n` : "") + praise,
      });
    } else {
      // ترتيب هذا الغياب في الفصل (المسموح ٣) — نفس تدرّج إشعار الجهاز
      const term = halaqa?.termStart ?? "";
      const n = recitations.filter(
        (x) => x.studentId === student.id && !x.attended && x.date <= r.date && (!term || x.date >= term)
      ).length;
      const m = absenceMessage(firstName, Math.max(1, n));
      out.push({
        id: `auto:session:${r.id}:absent`,
        type: "reminder",
        icon: n >= ALLOWED_ABSENCES ? "⚠️" : "🌸",
        title: `${m.title} — لقاء ${when}`,
        body: m.body.replace("حلقة اليوم", "هذه الحلقة"),
      });
    }
  }

  // اللقاء القادم (خلال ٣ أيام) أو اكتمال الفصل
  if (halaqa) {
    const sched = buildSchedule(halaqa, student.plan);
    if (sched && sched.length > 0) {
      const idx = currentSessionIndex(sched);
      if (idx > 0) {
        const row = sched[idx - 1];
        const days = daysUntil(row.date);
        if (days >= 0 && days <= 3) {
          const hifz = row.hifzLabel || (row.hifz ? `${row.hifz} أوجه` : "—");
          const mur =
            row.murajaahLabel || (row.murajaah ? `${row.murajaah} أوجه` : "—");
          out.push({
            id: `auto:meeting:${row.n}:${ymd(row.date)}`,
            type: "reminder",
            icon: "📅",
            title: `لقاؤك ${whenLabel(days)}`,
            body: `المطلوب — 📖 حفظ: ${hifz}\n🔁 مراجعة: ${mur}`,
          });
        }
      } else {
        out.push({
          id: `auto:term-done:${sched.length}`,
          type: "congrats",
          icon: "🎉",
          title: "اكتمل الفصل",
          body: "أتممتِ لقاءات الفصل كاملةً، أحسنتِ وبوركتِ! 🌟",
        });
      }
    }
  }

  // اختبارات القراءة القريبة (خلال ٥ أيام)
  for (const b of books) {
    const ts = todaySegment(b.readingPlan);
    if (ts && ts.seg.isExam && ts.when !== "past") {
      const days = daysUntil(new Date(`${ts.seg.date}T00:00:00`));
      if (days >= 0 && days <= 5) {
        out.push({
          id: `auto:exam:${b.id}:${ts.seg.id}`,
          type: "important",
          icon: "📝",
          title: `اختبار «${b.title}» ${whenLabel(days)}`,
          body: `استعدّي لاختبار كتاب «${b.title}» — ${segDateLabel(
            ts.seg.date
          )}`,
        });
      }
    }
  }

  return out;
}

/* ===== تتبّع القراءة لكل إشعار على حِدة (على الجهاز) ===== */
const READ_KEY = "almaher-notif-read";

export function getReadIds(): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = window.localStorage.getItem(READ_KEY);
    return new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set();
  }
}

function saveReadIds(ids: Set<string>) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(READ_KEY, JSON.stringify([...ids]));
  } catch {
    /* تجاهل */
  }
}

/** تعليم مجموعة إشعارات كمقروءة، وإرجاع المجموعة المحدّثة */
export function markNotifsRead(idsToAdd: string[]): Set<string> {
  const cur = getReadIds();
  let changed = false;
  for (const id of idsToAdd)
    if (!cur.has(id)) {
      cur.add(id);
      changed = true;
    }
  if (changed) saveReadIds(cur);
  return cur;
}

/** عدد غير المقروء ضمن قائمة إشعارات */
export function countUnread(list: Announcement[], read: Set<string>): number {
  return list.filter((n) => !read.has(n.id)).length;
}

/** تجميع الإشعارات بحسب التاريخ: اليوم / أمس / هذا الأسبوع / أقدم */
export function groupByDate(list: Announcement[]): {
  label: string;
  items: Announcement[];
}[] {
  const now = new Date();
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate()
  ).getTime();
  const dayMs = 86400000;
  const buckets: Record<string, Announcement[]> = {
    today: [],
    yesterday: [],
    week: [],
    older: [],
  };
  for (const n of list) {
    const t = new Date(n.createdAt).getTime();
    if (t >= startOfToday) buckets.today.push(n);
    else if (t >= startOfToday - dayMs) buckets.yesterday.push(n);
    else if (t >= startOfToday - 7 * dayMs) buckets.week.push(n);
    else buckets.older.push(n);
  }
  const labels: [string, string][] = [
    ["today", "اليوم"],
    ["yesterday", "أمس"],
    ["week", "هذا الأسبوع"],
    ["older", "أقدم"],
  ];
  return labels
    .map(([k, label]) => ({ label, items: buckets[k] }))
    .filter((g) => g.items.length > 0);
}
