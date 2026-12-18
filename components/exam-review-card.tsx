"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { loadStudentBlob, saveStudentBlob } from "@/lib/store";
import type { Halaqa } from "@/lib/store";
import type { Progress } from "@/lib/progress";
import { SURAHS, SURAH_AYAHS } from "@/lib/surahs";
import { rangeFaces } from "@/lib/faces";
import {
  MAP_UNITS,
  SURAH_UNITS,
  closeKhatma,
  khatmaCount,
  khatmaDays,
  khatmaName,
  khatmas,
  startKhatma,
  surahRows,
  NOTES_PRINT_KEY,
  NOTE_TYPES,
  addNote,
  agoLabel,
  autoScope,
  customFaces,
  customRanges,
  cutAt,
  pidx,
  dateLabel,
  dayText,
  daysBetween,
  downgrade,
  emptyReview,
  examNear,
  reviewDue,
  addDays,
  MAX_END_DAYS,
  facesOf,
  forecastF,
  isoOf,
  juzRange,
  markCustom,
  markRange,
  markReviewed,
  mushafSpan,
  partialEnd,
  nextPortion,
  pagesRange,
  noteCounts,
  noteLabel,
  notesOf,
  pickQuestion,
  pickLink,
  pickNoteQuestion,
  piecesLabel,
  planFaces,
  posAt,
  rangeLabel,
  resolve,
  removeNote,
  reviewDates,
  scopeJuz,
  scopePages,
  scopeSurahs,
  sortNotes,
  toggleNote,
  scopeFaces,
  scopeMode,
  segText,
  streak,
  syncToday,
  todayFaces,
  unmark,
  validScope,
  type NoteType,
  type PlanDayF,
  type QuizOnly,
  type QuizPick,
  type QuizType,
  type Rating,
  type Resolved,
  type ReviewNote,
  type ReviewScope,
  type ReviewState,
  type SegStatus,
  type SurahPiece,
  type SurahUnit,
} from "@/lib/exam-review";
import { RECITERS, audioUrl, audioUrlFallback, fetchWardAyahs, type ReciterId, type WardAyah } from "@/lib/quran-audio";
import { surahName } from "@/lib/mushaf";
import { FullSheet, PrimaryBtn, Sheet, inputCls } from "./ui";

import { Icon, type IconName } from "./icons";

const ar = (n: number) => n.toLocaleString("ar-EG", { maximumFractionDigits: 2 });
const BLOB_KEY = "exam-review";
const localKey = (id: string) => `almaher-exam-review-${id}`;

const RATINGS: { key: Rating; icon: string; label: string; cls: string }[] = [
  { key: "g", icon: "●", label: "متقن", cls: "border-emerald-200 bg-emerald-50 text-emerald-800" },
  { key: "y", icon: "●", label: "متوسط", cls: "border-amber-200 bg-amber-50 text-amber-800" },
  { key: "r", icon: "●", label: "يحتاج إعادة", cls: "border-red-200 bg-red-50 text-red-800" },
];
const RATE_CLS: Record<Rating, string> = {
  g: "border-emerald-200 bg-emerald-50 text-emerald-800",
  y: "border-amber-200 bg-amber-50 text-amber-800",
  r: "border-red-200 bg-red-50 text-red-800",
};
const RATE_LABEL: Record<Rating, string> = { g: "متقن", y: "متوسط", r: "يحتاج إعادة" };
function readLocal(id: string): ReviewState | null {
  try {
    const raw = window.localStorage.getItem(localKey(id));
    const v = raw ? (JSON.parse(raw) as ReviewState) : null;
    return v && v.v === 1 && Array.isArray(v.done) ? v : null;
  } catch {
    return null;
  }
}
function writeLocal(id: string, st: ReviewState) {
  try {
    window.localStorage.setItem(localKey(id), JSON.stringify(st));
  } catch {
    /* التخزين المحلي غير متاح — يكفي الخادم */
  }
}
const sane = (v: ReviewState | null): ReviewState | null =>
  v && v.v === 1 && Array.isArray(v.done) && typeof v.exam === "string"
    ? { ...v, log: v.log && typeof v.log === "object" ? v.log : {}, u: Number(v.u) || 0 }
    : null;

/** سطر صغير في «خطتي» يذكّر بمراجعة الاختبار ويفتح تبويبها — يقرأ ما على الجهاز فقط */
export function ExamReviewStrip({
  studentId,
  halaqa,
  prog,
  onOpen,
}: {
  studentId: string;
  halaqa: Halaqa | undefined;
  prog: Pick<Progress, "desc" | "nextHifzFrom" | "hasData">;
  onOpen: () => void;
}) {
  const exam = halaqa?.examDate ?? "";
  const [today, setToday] = useState("");
  const [review, setReview] = useState<ReviewState | null>(null);
  useEffect(() => {
    setToday(isoOf(new Date()));
    setReview(sane(readLocal(studentId)) ?? emptyReview(exam));
  }, [studentId, exam]);
  if (!today || !review) return null;
  // الموعد: ما اختارته، وإلا يوم الاختبار إن رتّبت عليه، وإلا مراجعة مفتوحة بلا موعد
  const due = reviewDue(review, exam, today);
  const near = examNear(exam, today);
  // السطر يظهر لمن عندها جدول أو اختبار قريب فقط (والقسم نفسه دائم في تبويبه)
  if (!due && !near) return null;
  const left = due ? daysBetween(today, due.due) : -1;
  let line = due ? "رتّبي مراجعتكِ" : `اختباركِ بعد ${dayText(daysBetween(today, exam))}، رتّبي مراجعتكِ عليه`;
  if (exam === today) line = "اليوم اختباركِ، وفّقكِ الله";
  else if (due && review.started) {
    const R = resolve({ ...review, exam: due?.due ?? addDays(today, 1) }, autoScope(prog.desc, prog.nextHifzFrom, prog.hasData), today);
    const goal = due ? R.goalF(today) : 0;
    const doneF = todayFaces(review, today);
    line =
      goal <= 0
        ? `راجعتِ ${ar(R.pct)}٪ من مقرركِ`
        : doneF >= goal - 0.01
          ? "أتممتِ هدف اليوم ✓"
          : doneF > 0
            ? `هدف اليوم ${facesOf(goal)} · راجعتِ ${facesOf(doneF)}`
            : `هدف اليوم ${facesOf(goal)}`;
  }
  return (
    <button
      type="button"
      onClick={onOpen}
      className="card mb-4 flex w-full items-center justify-between gap-2 rounded-2xl px-4 py-3 text-right transition active:scale-[0.99]"
    >
      <span className="min-w-0">
        <span className="block font-kufi text-sm font-bold text-plum-800">مراجعتي{left > 0 ? ` · باقي ${dayText(left)}` : ""}</span>
        <span className="mt-0.5 block text-xs font-bold text-plum-700">{line}</span>
      </span>
      <span className="shrink-0 rounded-full bg-plum-600 px-3 py-1.5 font-kufi text-xs font-bold text-white">افتحي</span>
    </button>
  );
}

/** ملخّص «مراجعتي» لمربعات الصفحة الرئيسية — يقرأ ما على الجهاز فقط */
export function useReviewBrief(
  studentId: string,
  halaqa: Halaqa | undefined,
  prog: Pick<Progress, "desc" | "nextHifzFrom" | "hasData">,
  tick: unknown
): { pct: number; line: string; notes: number; quiz: string } | null {
  const exam = halaqa?.examDate ?? "";
  const [v, setV] = useState<{ pct: number; line: string; notes: number; quiz: string } | null>(null);
  useEffect(() => {
    if (!studentId) return;
    const today = isoOf(new Date());
    const review = sane(readLocal(studentId)) ?? emptyReview(exam);
    const due = reviewDue(review, exam, today);
    const R = resolve({ ...review, exam: due?.due ?? addDays(today, 1) }, autoScope(prog.desc, prog.nextHifzFrom, prog.hasData), today);
    const goal = due && review.started ? R.goalF(today) : 0;
    const doneF = todayFaces(review, today);
    const line = !review.started
      ? "رتّبي مراجعتكِ"
      : exam === today
        ? "اليوم اختباركِ"
        : goal <= 0
          ? khatmas(review).length
            ? `${khatmaCount(khatmas(review).length)}، ${ar(R.pct)}٪ من التالية`
            : `${ar(R.pct)}٪ من مقرركِ`
          : doneF >= goal - 0.01
            ? "أتممتِ هدف اليوم"
            : `هدف اليوم ${facesOf(goal)}`;
    const h = loadQuizHist(studentId)[0];
    setV({
      pct: review.started ? R.pct : 0,
      line,
      notes: notesOf(review).filter((n) => !n.ok).length,
      quiz: h ? `آخر نتيجة ${ar(h.ok)} من ${ar(h.total)}` : "أسئلة من محفوظكِ",
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studentId, exam, prog.desc, prog.hasData, prog.nextHifzFrom?.surah, prog.nextHifzFrom?.ayah, tick]);
  return v;
}

/** المصحف كله: مقرر دفتر الأخطاء لمن لم تحدّد مقررها بعد */
const ALL_QURAN: ReviewScope = { from: { surah: 1, ayah: 1 }, to: { surah: 114, ayah: 6 } };

/** 🧭 مراجعة الاختبار — للطالبة فقط */
export function ExamReviewCard({
  studentId,
  halaqa,
  prog,
  onListen,
  openOn,
  onOpened,
  onExitHome,
}: {
  studentId: string;
  halaqa: Halaqa | undefined;
  prog: Pick<Progress, "desc" | "nextHifzFrom" | "hasData">;
  /** 🎧 فتح مقطع في «مسمّعي» (بترتيب المصحف) */
  onListen?: (from: P2, to: P2) => void;
  /** فتح «اختبري نفسكِ» أو «مواضع أخطائي» مباشرة (من مربعات الرئيسية) */
  openOn?: "quiz" | "notes" | null;
  onOpened?: () => void;
  /** أُغلقت الشاشة التي فُتحت من الرئيسية: العودة إلى الرئيسية */
  onExitHome?: () => void;
}) {
  const fromHome = useRef(false);
  const exitFull = () => {
    if (!fromHome.current) return;
    fromHome.current = false;
    window.setTimeout(() => onExitHome?.(), 80);
  };
  const exam = halaqa?.examDate ?? "";
  const [today, setToday] = useState("");
  const [review, setReview] = useState<ReviewState | null>(null);
  const [quizOpen, setQuizOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [planOpen, setPlanOpen] = useState(false);
  const [pAct, setPAct] = useState<"full" | "part" | null>(null);
  // ✋ «وقفتُ عند آية كذا» (بديل عدد الأوجه)
  const [stopAt, setStopAt] = useState<P2 | null>(null);
  // 📒 مواضع أخطائي — ask: فُتحت بعد تقييم متوسط/إعادة (السورة المقترحة للإضافة)
  const [notesOpen, setNotesOpen] = useState<{ ask: number } | null>(null);
  const [celebrate, setCelebrate] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const [act, setAct] = useState<{ i: number; kind: "pick" | "full" | "part" } | null>(null);
  const [partK, setPartK] = useState(1);
  const [praise, setPraise] = useState("");
  const [customOpen, setCustomOpen] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  // 📿 ختمة المراجعة و«سوري»
  const [suwarOpen, setSuwarOpen] = useState(false);
  const [khOpen, setKhOpen] = useState(false);
  const [startOpen, setStartOpen] = useState(false);
  const timer = useRef<number | null>(null);

  useEffect(() => {
    setToday(isoOf(new Date()));
  }, []);

  // التحميل: الجهاز أولاً (فوري) ثم الخادم — والأحدث يغلب. المراجعة دائمة: اختبار جديد لا يمحو ما رُوجع
  useEffect(() => {
    if (!studentId) return;
    let alive = true;
    const fit = (v: ReviewState | null) => v;
    const local = fit(sane(readLocal(studentId)));
    setReview(local ?? emptyReview(exam));
    loadStudentBlob<ReviewState>(studentId, BLOB_KEY).then((remote) => {
      if (!alive) return;
      const r = fit(sane(remote));
      if (r && r.u > (local?.u ?? 0)) {
        setReview(r);
        writeLocal(studentId, r);
      }
    });
    return () => {
      alive = false;
    };
  }, [studentId, exam]);

  // أحدث حالة محفوظة: نداءان متتاليان في الحدث نفسه (إجابة ثم نهاية الاختبار) لا يمحو أحدهما الآخر
  const live = useRef<ReviewState | null>(null);
  useEffect(() => {
    live.current = review;
  }, [review]);
  const save = (next: ReviewState) => {
    // سجلّ اليوم يطابق ما هو مراجَع فعلاً (فالتراجع يُنقصه، والتكرار لا يضاعفه)
    const st = syncToday({ ...next, u: Date.now() }, isoOf(new Date()));
    live.current = st;
    setReview(st);
    writeLocal(studentId, st);
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      void saveStudentBlob(studentId, BLOB_KEY, st);
    }, 700);
  };

  const auto = useMemo(
    () => autoScope(prog.desc, prog.nextHifzFrom, prog.hasData),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [prog.desc, prog.hasData, prog.nextHifzFrom?.surah, prog.nextHifzFrom?.ayah]
  );
  // الجدول يُحسب على موعدها (ما اختارته، وإلا يوم الاختبار). بلا موعد: مراجعة مفتوحة
  const R = useMemo(
    () => (review && today ? resolve({ ...review, exam: reviewDue(review, exam, today)?.due ?? addDays(today, 1) }, auto, today) : null),
    [review, auto, today, exam]
  );

  // من مربعات الرئيسية: تُفتح الشاشة المطلوبة مرة واحدة بعد تحميل المراجعة — ولو لم تبدأ مراجعتها
  // (الاختبار حينها حرّ من المصحف، والأخطاء دفترها)
  useEffect(() => {
    if (!openOn || !R || !review) return;
    fromHome.current = true;
    if (openOn === "quiz") setQuizOpen(true);
    else setNotesOpen({ ask: 0 });
    onOpened?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openOn, !!R, !!review]);

  // 🌟 أول مرة يكتمل فيها المقرر: احتفال (ويُسجَّل كي لا يتكرر)
  const allDone = !!R?.firstPassDone && !!review?.started;
  useEffect(() => {
    if (!allDone || !review || !R || !today) return;
    if (!review.cel) {
      // 📿 تُحسب ختمة مراجعة (مرة واحدة لكل مرور)
      setCelebrate(true);
      save(closeKhatma({ ...review, cel: true }, R.totalFaces, today));
    } else if (!review.kc) {
      // أتمّت مقررها قبل وجود عدّاد الختمات: تُحسب لها واحدة بيوم آخر ما راجعته، بلا احتفال
      const last = review.done.map((e) => e.d).filter(Boolean).sort().pop() ?? today;
      save(closeKhatma(review, R.totalFaces, last <= today ? last : today, false));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allDone]);

  if (!today || !review || !R) return null;
  /* 📅 الموعد: ما اختارته الطالبة إن لم يمضِ، وإلا يوم الاختبار إن لم يمضِ. بعد الاختبار وبلا موعد:
     المراجعة و«اختبري نفسكِ» مفتوحتان بلا جدول، إلى أن تحدّد تاريخاً تنتهي فيه */
  const dueInfo = reviewDue(review, exam, today);
  const noDue = !dueInfo;
  const D = dueInfo?.due ?? addDays(today, 1);
  const left = dueInfo ? daysBetween(today, dueInfo.due) : 0;
  /* يوم الاختبار: المراجعة و«اختبري نفسكِ» تبقيان متاحتين إلى آخر اليوم، ومعهما دعاء التوفيق */
  const examDay = !!exam && exam === today;
  /* 🏁 اختبار قريب لم تُرتَّب مراجعتها عليه بعد (كان لها مراجعة سابقة): نعرض عليها ترتيبها عليه */
  const offerExam = examNear(exam, today) && !examDay && review.exam !== exam && review.examNo !== exam;
  const takeExam = () => {
    const base = { ...review, exam, end: undefined, examNo: undefined, fdates: undefined };
    const a = resolve(base, auto, today).autoF;
    save({ ...base, fdates: review.started ? Object.fromEntries(reviewDates(today, exam).map((iso) => [iso, a])) : undefined });
  };
  const offerBox = offerExam ? (
    <div className="card mb-4 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-center">
      <p className="font-kufi text-sm font-bold text-amber-800">اختباركِ بعد {dayText(daysBetween(today, exam))}</p>
      <p className="mt-1 text-xs leading-relaxed text-plum-700">هل نرتّب مراجعتكِ عليه؟ يُقسَّم ما بقي من مقرركِ على الأيام إلى ما قبل الاختبار، ويبقى ما راجعتِه كما هو.</p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button type="button" onClick={takeExam} className="rounded-xl bg-plum-600 py-2.5 font-kufi text-sm font-bold text-white active:scale-95">
          نعم، رتّبيها عليه
        </button>
        <button type="button" onClick={() => save({ ...review, examNo: exam })} className="rounded-xl border border-plum-200 bg-white py-2.5 font-kufi text-sm font-bold text-plum-700 active:scale-95">
          ليس الآن
        </button>
      </div>
    </div>
  ) : null;
  /* 📿 ختمة جديدة: الخريطة تبدأ فارغة، وتواريخ ما رُوجع تبقى في «سوري»، ويبقى دفتر أخطائها */
  const kh = khatmas(review);
  const begin = (opt: { rev?: boolean; keepPrio?: boolean }, thenSetup = false) => {
    save(startKhatma(review, R.mode, today, opt));
    setStartOpen(false);
    setCelebrate(false);
    if (thenSetup) setSetupOpen(true);
  };
  const beforeTxt = dueInfo?.own ? "قبل موعدكِ" : "قبل الاختبار";
  const pill = examDay ? "اليوم اختباركِ" : noDue ? "بلا موعد" : `باقي ${dayText(left)}`;
  const examDue = examNear(exam, today) ? exam : "";

  /* 🎯📒 «اختبري نفسكِ» و«مواضع أخطائي» متاحتان ولو لم تبدأ مراجعتها: الاختبار حينها حرّ لا يمسّ الخريطة */
  const notes0 = notesOf(review);
  const quizEl = quizOpen ? (
        <QuizSheet
          R={R}
          free={!review.started}
          studentId={studentId}
          today={today}
          onClose={() => {
            setQuizOpen(false);
            exitFull();
          }}
          onMaster={(id) => save(toggleNote(live.current ?? review, id, today))}
          onDone={(answered) => {
            // عدّاد الاستعمال فقط: لا أسئلة ولا درجات، ولا يُعرض لها
            const cur = live.current ?? review;
            const z = cur.qz;
            save({ ...cur, qz: { n: (Number.isFinite(z?.n) ? z!.n : 0) + 1, q: (Number.isFinite(z?.q) ? z!.q : 0) + answered, d: today } });
          }}
          notes={notes0}
          onResult={(pick, res) => {
            const cur = live.current ?? review;
            const seg = R.segs[pick.seg];
            let nx = seg && res !== "ok" ? downgrade(cur, R.mode, seg, res === "no" ? "r" : "y") : cur;
            // 📒 «لم أتذكّر» و«تعثّرتُ»: موضع التكملة يُضاف إلى مواضع أخطائها
            // وفي سؤال الربط: أول آية من الوجه أو السورة التالية، ونوعه «ربط»
            if (res !== "ok")
              nx = pick.rev
                ? addNote(nx, { s: pick.rev.surah, a: pick.rev.ayah, b: pick.rev.ayah, t: "link", q: true }, today)
                : addNote(nx, { s: pick.pos.surah, a: pick.pos.ayah + 1, b: pick.pos.ayah + 1, t: "forget", q: true }, today);
            if (nx !== cur) save(nx);
          }}
        />
  ) : null;
  const notesEl = notesOpen ? (
        <NotesSheet
          notes={notes0}
          scope={R.scope ?? ALL_QURAN}
          today={today}
          ask={notesOpen.ask}
          onClose={() => {
            const full = notesOpen.ask === 0;
            setNotesOpen(null);
            if (full) exitFull();
          }}
          onAdd={(n) => save(addNote(review, n, today))}
          onToggle={(id) => save(toggleNote(review, id, today))}
          onRemove={(id) => save(removeNote(review, id))}
          onListen={
            onListen
              ? (n) => {
                  fromHome.current = false;
                  setNotesOpen(null);
                  onListen({ surah: n.s, ayah: n.a }, { surah: n.s, ayah: n.b });
                }
              : undefined
          }
        />
  ) : null;

  /* ===== قبل البدء ===== */
  const ghostBtn = "w-full rounded-xl border border-plum-200 bg-white py-2.5 font-kufi text-sm font-bold text-plum-700 transition active:scale-[0.98]";
  // مقرر يحتاج أكثر من جزء كل يوم: نصارحها ونعرض المخارج
  const bigScope = !noDue && R.autoF > 20;
  // المقترح يُثبَّت بتواريخه (ليعرف التذكير اليومي هدف كل يوم). fromEnd: تبدأ من نهاية المقرر
  const startNow = (fromEnd: boolean) =>
    save({ ...review, started: true, rev: fromEnd ? true : review.rev, fdates: Object.fromEntries(reviewDates(today, D).map((iso) => [iso, R.autoF])) });
  if (!review.started) {
    return (
      <>
        {offerBox}
        <div className="card mb-4 rounded-2xl p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="font-kufi text-base font-bold text-plum-800">ابدئي مراجعتكِ</span>
            <span className="rounded-full bg-gold/15 px-2.5 py-0.5 font-kufi text-xs font-bold text-plum-700">{pill}</span>
          </div>
          <p className="mt-2 text-sm leading-relaxed text-plum-700">
            راجعي محفوظكِ على مهل: كل يوم أوجهاً معدودة، والبرنامج يدلّكِ من أين إلى أين، ويعيد لكِ ما ضعف لتقوّيه.
          </p>
          {R.scope && (
            <div className="mt-2 flex items-start justify-between gap-2 rounded-xl bg-plum-50 px-3 py-2">
              <p className="min-w-0 text-xs font-bold leading-relaxed text-plum-700">
                مقرر مراجعتكِ: {rangeLabel(R.scope.from, R.scope.to)} · {facesOf(R.totalFaces)}
                {!noDue && <span className="mt-1 block text-plum-800">المقترح: {facesOf(R.autoF)} كل يوم</span>}
              </p>
              <button type="button" onClick={() => setSetupOpen(true)} className="shrink-0 rounded-full bg-white px-2.5 py-1 font-kufi text-[11px] font-bold text-plum-700 shadow-sm">
                تعديل
              </button>
            </div>
          )}
          {R.scope && bigScope && (
            <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-xs font-bold leading-relaxed text-amber-800">
              مقرر مراجعتكِ كبير على الأيام الباقية (نحو {ar(Math.round(R.totalFaces / 20))} جزءاً). ابدئي به كما هو، أو ابدئي بآخر ما حفظتِه لأنه الأقرب للنسيان، أو
              عدّلي مقرركِ إن كان أقلّ من هذا.
            </p>
          )}
          {R.scope && !noDue ? (
            <>
              <PrimaryBtn className="mt-3" onClick={() => startNow(false)}>
                {bigScope ? "أبدأ به كما هو" : "ابدئي بالمقترح"}
              </PrimaryBtn>
              {bigScope && (
                <button type="button" onClick={() => startNow(true)} className={`mt-2 ${ghostBtn}`}>
                  أبدأ بالأضعف: من آخر ما حفظتُ
                </button>
              )}
              <button type="button" onClick={() => setSetupOpen(true)} className={`mt-2 ${ghostBtn}`}>
                {bigScope ? "أعدّل مقرري" : "أرتّبها بنفسي"}
              </button>
              <p className="mt-2 text-center text-[11px] text-silver-600">تستطيعين تعديل كل شيء لاحقاً من «عدّلي ترتيبي»</p>
            </>
          ) : (
            <PrimaryBtn className="mt-3" onClick={() => setSetupOpen(true)}>
              {noDue ? "حدّدي موعداً ورتّبي مراجعتكِ" : "رتّبي مراجعتكِ"}
            </PrimaryBtn>
          )}
          <HelpLink onClick={() => setHelpOpen(true)} />
        </div>
        {setupOpen && (
          <SetupSheet review={review} auto={auto} today={today} examDue={examDue} onClose={() => setSetupOpen(false)} onSave={save} />
        )}
        {helpOpen && <HelpSheet onClose={() => setHelpOpen(false)} />}
        {quizEl}
        {notesEl}
      </>
    );
  }

  /* ===== البطاقة ===== */
  const mode = R.mode;
  const goal = noDue ? 0 : R.goalF(today);
  const doneF = todayFaces(review, today);
  const leftToday = Math.max(0, goal - doneF);
  // مقدار القطعة: ما بقي من هدف اليوم، وإن اكتمل فبمقدار يوم (لمن أرادت الزيادة)
  const chunk = noDue ? 2 : leftToday >= 0.25 ? leftToday : Math.max(1, goal || R.autoF);
  const next = nextPortion(R, today, chunk);
  const plan = noDue ? [] : planFaces(R, R.goalF, today, D, Math.min(goal, doneF));
  const fc = forecastF(plan, R, D, today);
  const st7 = streak(review.log, today);
  const counts = {
    g: R.sts.filter((s) => s.state === "done" && s.rating === "g").length,
    y: R.sts.filter((s) => s.state === "done" && s.rating === "y").length,
    r: R.sts.filter((s) => s.state === "done" && s.rating === "r").length,
    rest: R.remaining,
  };
  // أوجه تحتاج تقوية (🔴 و🟡)
  const weak = Math.round(R.intervals.filter((e) => e.r !== "g").reduce((t, e) => t + rangeFaces(posAt(e.lo, mode), posAt(e.hi, mode), mode), 0) * 4) / 4;
  const unitWord = R.mapUnit === "rub" ? "ربع" : R.mapUnit === "juz" ? "جزء" : "حزب";
  const notes = notesOf(review);
  const openNotes = notes.filter((n) => !n.ok).length;
  const dots = noteCounts(R, notes);

  let hint: { text: string; tone: "ok" | "warn" | "plain" };
  if (!R.segs.length) hint = { text: "حدّدي مقرركِ من «عدّلي ترتيبي» لتبدئي", tone: "warn" };
  else if (R.firstPassDone)
    hint = weak
      ? { text: `🌟 أتممتِ مقرركِ كاملاً! الآن المراجعة الثانية: ${facesOf(weak)} للتقوية`, tone: "ok" }
      : { text: "🌟 أتممتِ مقرركِ كاملاً وكله متقن، ما شاء الله! مرّي عليه مرة أخرى " + beforeTxt, tone: "ok" };
  else if (fc.finish)
    hint =
      fc.spare > 0
        ? { text: `✓ على ترتيبكِ تُتمّين مقرركِ ويبقى ${dayText(fc.spare)} للمراجعة الثانية`, tone: "ok" }
        : { text: dueInfo?.own ? "على ترتيبكِ تُتمّين مقرركِ في آخر يوم من موعدكِ، حاولي أن تتقدّمي قليلاً" : "على ترتيبكِ تُتمّين مقرركِ قبل الاختبار بيوم، حاولي أن تتقدّمي قليلاً", tone: "plain" };
  else
    hint = {
      text: `ترتيبكِ يغطّي ${facesOf(fc.planned)} من ${facesOf(fc.left)} باقية. زيدي أوجه أحد أيامكِ لتُتمّي مقرركِ`,
      tone: "warn",
    };
  if (examDay) hint = { text: "اليوم اختباركِ. استعيني بالله واقرئي بهدوء وثقة، وفّقكِ الله وثبّت القرآن في صدركِ 🤍", tone: "ok" };
  if (noDue && !examDay)
    hint = R.firstPassDone
      ? { text: "🌟 أتممتِ مقرركِ كاملاً. إن أردتِ مراجعته مرة أخرى بجدول فحدّدي موعداً من «عدّلي ترتيبي»", tone: "ok" }
      : { text: "مراجعتكِ مفتوحة بلا موعد. حدّدي تاريخاً تنتهين فيه ليُرتَّب لكِ جدول يومي يوصلكِ إليه", tone: "plain" };
  const hintCls = hint.tone === "ok" ? "bg-emerald-50 text-emerald-800" : hint.tone === "warn" ? "bg-amber-50 text-amber-800" : "bg-cream text-plum-700";

  const todayLine = noDue
    ? doneF > 0
      ? `راجعتِ اليوم ${facesOf(doneF)} 🌟`
      : "راجعي اليوم ما تيسّر لكِ"
    : goal <= 0
      ? doneF > 0
        ? `اليوم راحة في ترتيبكِ، وراجعتِ ${facesOf(doneF)} زيادةً 🌟`
        : "اليوم راحة في ترتيبكِ"
      : doneF >= goal - 0.01
        ? doneF >= goal + 1
          ? `أتممتِ هدف اليوم ✓ وزدتِ عليه 🌟 · راجعتِ ${facesOf(doneF)}`
          : "أتممتِ هدف اليوم ✓"
        : doneF > 0
          ? `هدف اليوم ${facesOf(goal)} · راجعتِ ${facesOf(doneF)}`
          : `هدف اليوم ${facesOf(goal)}`;

  const say = (rating: Rating) => {
    setPraise(rating === "g" ? "ما شاء الله، ثبّتكِ الله 🌟" : rating === "y" ? "أحسنتِ، وسيعود لكِ لتقوّيه 💪" : "لا بأس، سيعود لكِ قريباً لتعيديه 🤍");
    window.setTimeout(() => setPraise(""), 3500);
  };

  /* --- مراجعة اليوم (قطعة بالأوجه) --- */
  const stopIdx = next && stopAt && stopAt.surah > 0 ? pidx(stopAt, mode) : -1;
  const pHi =
    next && pAct === "part"
      ? stopIdx >= next.lo && stopIdx <= next.hi
        ? stopIdx
        : cutAt(next.lo, next.hi, partK, mode)
      : (next?.hi ?? 0);
  // سور القطعة بترتيب قراءتها، وآيات السورة المختارة داخل القطعة
  const pSurahs: number[] = [];
  if (next) for (let x = next.from.surah; mode === "asc" ? x <= next.to.surah : x >= next.to.surah; x += mode === "asc" ? 1 : -1) pSurahs.push(x);
  const stopSurah = stopAt?.surah || (next ? posAt(pHi, mode).surah : 0);
  const stopLo = next && stopSurah === next.from.surah ? next.from.ayah : 1;
  const stopHi = next && stopSurah === next.to.surah ? next.to.ayah : (SURAH_AYAHS[stopSurah - 1] ?? 1);
  const applyPortion = (rating: Rating) => {
    if (!next || !pAct) return;
    save(markRange(review, mode, next.lo, pHi, rating, today));
    setPAct(null);
    say(rating);
    if (rating !== "g") setNotesOpen({ ask: next.from.surah });
  };

  /* --- مربع من الخريطة --- */
  const remOf = (s: SegStatus) => {
    const a = s.state === "part" ? posAt(s.firstGap, mode) : s.seg.from;
    return { a, label: rangeLabel(a, s.seg.to), faces: Math.max(0.25, Math.round((s.seg.faces - (s.state === "part" ? s.doneFaces : 0)) * 4) / 4) };
  };
  const subOf = (s: SegStatus) =>
    s.state === "new"
      ? "لم تراجعيه بعد"
      : s.state === "part"
        ? `راجعتِ منه ${facesOf(Math.round(s.doneFaces * 4) / 4)}`
        : `قيّمتِه «${RATE_LABEL[s.rating ?? "g"]}»${s.last === today ? " اليوم" : ""}`;
  const cur = act ? R.sts[act.i] : null;
  const open = (i: number, kind: "pick" | "full" | "part") => {
    const s = R.sts[i];
    if (kind === "part" && s) setPartK(Math.min(1, Math.max(0.5, remOf(s).faces - 0.5)));
    setAct({ i, kind });
  };
  const apply = (rating: Rating) => {
    if (!cur || !act) return;
    const again = cur.state === "done";
    const a = again ? cur.seg.from : posAt(Math.min(cur.firstGap, cur.seg.hi), mode);
    const b = act.kind === "part" ? partialEnd(cur, partK, mode) : cur.seg.to;
    // مربع رُوجع اليوم كاملاً: تغيير تقييم فقط، لا مراجعة جديدة
    const count = !(again && cur.last === today);
    save(markReviewed(review, mode, cur.seg, a, b, rating, today, count));
    setAct(null);
    say(rating);
    if (rating !== "g") setNotesOpen({ ask: cur.seg.from.surah });
  };

  const cols = R.segs.length > 60 ? "grid-cols-10" : R.segs.length > 30 ? "grid-cols-8" : "grid-cols-6";
  const ghost = "w-full rounded-xl border border-plum-200 bg-white py-2.5 font-kufi text-sm font-bold text-plum-700 transition active:scale-[0.98]";
  const rateGrid = (on: (r: Rating) => void) => (
    <div className="mt-2 grid grid-cols-3 gap-2">
      {RATINGS.map((r) => (
        <button key={r.key} type="button" onClick={() => on(r.key)} className={`rounded-2xl border px-1 py-3 font-kufi text-sm font-bold transition active:scale-95 ${r.cls}`}>
          <span className="block text-lg">{r.icon}</span>
          {r.label}
        </button>
      ))}
    </div>
  );
  const rateNote = (
    <p className="mt-3 text-center text-[11px] leading-relaxed text-silver-600">تقييمكِ لكِ وحدكِ، ولا يؤثّر في درجاتكِ ولا نقاطكِ. الأضعف يعود لكِ أولاً لتقوّيه.</p>
  );

  return (
    <>
      {/* بطاقة القوس: النسبة ثم مراجعة اليوم */}
      <div className="mb-3 rounded-b-3xl rounded-t-[120px] border border-gold/40 bg-white px-5 pb-4 pt-7 text-center shadow-sm">
        {R.segs.length > 0 && (
          <>
            <span className="relative mx-auto flex h-[88px] w-[88px] items-center justify-center">
              <svg width="88" height="88" className="absolute inset-0" aria-hidden="true">
                <circle cx="44" cy="44" r="38" fill="none" stroke="currentColor" strokeWidth="6" className="text-gold/20" />
                <circle
                  cx="44"
                  cy="44"
                  r="38"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="6"
                  strokeLinecap="round"
                  strokeDasharray={`${(2 * Math.PI * 38 * Math.min(100, Math.max(0, R.pct))) / 100} ${2 * Math.PI * 38}`}
                  transform="rotate(-90 44 44)"
                  className={R.firstPassDone ? "text-emerald-600" : "text-gold"}
                />
              </svg>
              <span className="font-kufi text-xl font-bold text-plum-800">{ar(R.pct)}٪</span>
            </span>
            <p className="mt-1.5 font-kufi text-sm font-bold text-plum-800">
              راجعتِ {ar(Math.round((R.totalFaces - R.leftFaces) * 4) / 4)} من {ar(Math.round(R.totalFaces * 4) / 4)} وجهاً
            </p>
          </>
        )}
        <p className="mt-0.5 text-xs font-bold text-gold">{pill.replace(/^[^\u0600-\u06FF]+/, "")}</p>
        {R.segs.length > 0 && <p className="mt-0.5 text-xs text-silver-600">{todayLine}</p>}
        <span className="my-2.5 flex items-center justify-center gap-2 text-gold">
          <i className="h-px w-14 bg-gold/40" />
          <Icon name="star" size={12} />
          <i className="h-px w-14 bg-gold/40" />
        </span>
        {/* مراجعة اليوم */}
        {next ? (
          <div className="mt-1">
            <p className="text-[11px] font-bold text-silver-600">
              {next.kind === "again" ? "المراجعة الثانية: الأضعف أولاً" : noDue ? "مراجعتكِ التالية" : leftToday >= 0.25 ? "مراجعة اليوم" : "تريدين الزيادة؟ هذا ما بعده"}
            </p>
            <p className="mt-1 font-kufi text-base font-bold leading-relaxed text-plum-800">{rangeLabel(next.from, next.to)}</p>
            <p className="mt-0.5 text-xs text-plum-700">
              {facesOf(next.faces)}
              {next.kind === "again" && next.rating ? ` · قيّمتِه «${RATE_LABEL[next.rating]}»` : ""}
            </p>
            <PrimaryBtn className="mt-3" onClick={() => setPAct("full")}>
              راجعتُها ✓
            </PrimaryBtn>
            {next.faces > 0.5 && (
              <button
                type="button"
                onClick={() => {
                  setPartK(Math.min(1, Math.max(0.5, next.faces - 0.5)));
                  setStopAt(null);
                  setPAct("part");
                }}
                className={`mt-2 ${ghost}`}
              >
                وقفتُ قبل نهايتها
              </button>
            )}
            {onListen && (
              <button
                type="button"
                onClick={() => {
                  const sp = mushafSpan(next.from, next.to, mode);
                  onListen(sp.from, sp.to);
                }}
                className="mt-2 w-full rounded-xl py-2 font-kufi text-sm font-bold text-plum-700 underline decoration-plum-200 underline-offset-4 transition active:scale-[0.98]"
              >
                افتحيها في مسمّعي
              </button>
            )}
          </div>
        ) : (
          R.segs.length > 0 && (
            <p className="mt-3 rounded-2xl bg-emerald-50 px-3 py-3 text-center text-sm font-bold text-emerald-800">🌟 راجعتِ مقرركِ كله اليوم. عودي غداً لمرور جديد</p>
          )
        )}
      </div>

      {R.segs.length > 0 && (
        <button type="button" onClick={() => setKhOpen(true)} className="mb-3 flex w-full items-center justify-between gap-3 rounded-2xl border border-gold/40 bg-white px-4 py-3 text-start transition active:scale-[0.99]">
          <span className="min-w-0">
            <span className="block text-[11px] font-bold text-gold">دورة المراجعة</span>
            <span className="block font-kufi text-sm font-bold text-plum-800">
              {review.kc && R.firstPassDone ? `أتممتِ ${khatmaName(Math.max(1, kh.length))}` : `${khatmaName(kh.length + 1)}: بقي لكِ ${facesOf(R.leftFaces)}`}
            </span>
          </span>
          <span className="shrink-0 rounded-full border border-gold/50 bg-amber-50 px-3 py-1 font-kufi text-xs font-bold text-amber-800">{kh.length ? khatmaCount(kh.length) : "دوراتي"}</span>
        </button>
      )}

      {offerBox}
      <p className={`mb-2 rounded-xl px-3 py-2 text-center text-xs font-bold leading-relaxed ${hintCls}`}>{hint.text}</p>
      {praise && <p className="mb-2 rounded-xl bg-plum-50 px-3 py-2 text-center text-xs font-bold text-plum-700">{praise}</p>}

      {R.segs.length > 0 && (
        <div className="mb-2 grid grid-cols-2 gap-2.5">
          <button type="button" onClick={() => setQuizOpen(true)} className="flex flex-col items-center rounded-2xl border border-gold/30 bg-white px-2 py-3 text-center transition active:scale-[0.98]">
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-gold/15 text-plum-800">
              <Icon name="quiz" size={22} />
            </span>
            <span className="mt-1.5 block font-kufi text-sm font-bold text-plum-800">اختبري نفسكِ</span>
            <span className="mt-0.5 block text-[10.5px] text-silver-600">من مقرركِ أو من أي موضع</span>
          </button>
          <button type="button" onClick={() => setNotesOpen({ ask: 0 })} className="relative flex flex-col items-center rounded-2xl border border-gold/30 bg-white px-2 py-3 text-center transition active:scale-[0.98]">
            {openNotes > 0 && (
              <span className="absolute start-2 top-2 flex h-5 min-w-5 items-center justify-center rounded-full bg-gold px-1.5 text-[11px] font-bold text-white">{ar(openNotes)}</span>
            )}
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-gold/15 text-plum-800">
              <Icon name="notes" size={22} />
            </span>
            <span className="mt-1.5 block font-kufi text-sm font-bold text-plum-800">مواضع أخطائي</span>
            <span className="mt-0.5 block text-[10.5px] text-silver-600">{openNotes > 0 ? "تحتاج مراجعة" : "دفتركِ فارغ"}</span>
          </button>
        </div>
      )}

      {(
        [
          ...(R.segs.length > 0 ? [{ icon: "reading" as IconName, label: "سوري", sub: "كل سورة ومتى راجعتِها آخر مرة", on: () => setSuwarOpen(true) }] : []),
          ...(R.segs.length > 0 ? [{ icon: "map" as IconName, label: "خريطة مقرري", sub: "ما راجعتِه وما بقي", on: () => setMapOpen((v) => !v), open: mapOpen }] : []),
          { icon: "plan" as IconName, label: noDue ? "حدّدي موعدي" : "جدولي وموعدي", sub: noDue ? "تاريخ تنتهين فيه، وجدول يومي إليه" : "أوجه كل يوم", on: () => (noDue ? setSetupOpen(true) : setPlanOpen(true)) },
          ...(R.segs.length > 0 ? [{ icon: "edit" as IconName, label: "راجعتُ موضعاً آخر", sub: "سجّلي ما راجعتِه خارج ترتيبكِ", on: () => setCustomOpen(true) }] : []),
          {
            icon: "gear" as IconName,
            label: "عدّلي ترتيبي",
            sub: R.scope ? `مقرركِ: ${rangeLabel(R.scope.from, R.scope.to)} · ${facesOf(R.totalFaces)}` : "حدّدي مقرركِ",
            on: () => setSetupOpen(true),
          },
        ] as { icon: IconName; label: string; sub: string; on: () => void; open?: boolean }[]
      ).map((x) => (
        <div key={x.label}>
          <button type="button" onClick={x.on} className="mb-2 flex w-full items-center gap-3 rounded-2xl border border-gold/30 bg-white px-3 py-2.5 text-start transition active:scale-[0.99]">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gold/15 text-plum-800">
              <Icon name={x.icon} size={20} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-kufi text-sm font-bold text-plum-800">{x.label}</span>
              <span className="block truncate text-[11px] text-silver-600">{x.sub}</span>
            </span>
            <Icon name="chev" size={17} className={`shrink-0 text-gold transition ${x.open ? "-rotate-90" : ""}`} />
          </button>
          {x.icon === "map" && (
            <>
        {/* الخريطة */}
        {R.segs.length > 0 && mapOpen && (
          <div className="mb-2 rounded-2xl border border-gold/30 bg-white p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="font-kufi text-sm font-bold text-plum-800">خريطة مقرركِ</p>
              <div className="flex gap-1 rounded-full bg-cream p-0.5">
                {MAP_UNITS.map((u) => (
                  <button
                    key={u.key}
                    type="button"
                    onClick={() => save({ ...review, mapUnit: u.key })}
                    className={`rounded-full px-2.5 py-1 font-kufi text-[11px] font-bold transition ${R.mapUnit === u.key ? "bg-white text-plum-800 shadow-sm" : "text-silver-600"}`}
                  >
                    {u.label}
                  </button>
                ))}
              </div>
            </div>
            <div className={`mt-2 grid gap-1.5 ${cols}`}>
              {R.sts.map((s) => {
                const base = "relative flex aspect-square items-center justify-center rounded-lg border text-xs font-bold transition active:scale-95";
                const dot = dots[s.seg.i] ? (
                  <span className="absolute -left-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-700 px-1 text-[9px] font-bold leading-none text-white">
                    {ar(dots[s.seg.i])}
                  </span>
                ) : null;
                if (s.state === "part") {
                  const p = Math.round((s.covered / s.total) * 100);
                  return (
                    <button
                      key={s.seg.i}
                      type="button"
                      onClick={() => open(s.seg.i, "pick")}
                      className={`${base} ${s.rating === "r" ? "border-red-200 text-red-800" : s.rating === "y" ? "border-amber-200 text-amber-800" : "border-emerald-200 text-emerald-800"}`}
                      style={{
                        background: `linear-gradient(to left, var(--color-${s.rating === "r" ? "red" : s.rating === "y" ? "amber" : "emerald"}-200) ${p}%, var(--color-cream) ${p}%)`,
                      }}
                      aria-label={`مربع ${s.seg.i + 1} راجعتِ بعضه`}
                    >
                      {ar(s.seg.i + 1)}
                      {dot}
                    </button>
                  );
                }
                return (
                  <button
                    key={s.seg.i}
                    type="button"
                    onClick={() => open(s.seg.i, "pick")}
                    className={`${base} ${s.state === "done" ? RATE_CLS[s.rating ?? "g"] : "border-dashed border-cream-dark bg-cream text-silver-500"}`}
                    aria-label={`مربع ${s.seg.i + 1}`}
                  >
                    {ar(s.seg.i + 1)}
                    {dot}
                  </button>
                );
              })}
            </div>
            <p className="mt-2 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11px] font-bold text-silver-600">
              <span><span className="text-emerald-600">●</span> متقن {ar(counts.g)}</span>
              <span><span className="text-amber-500">●</span> متوسط {ar(counts.y)}</span>
              <span><span className="text-red-600">●</span> إعادة {ar(counts.r)}</span>
              <span>⚪ باقي {ar(counts.rest)}</span>
            </p>
            <p className="mt-1 text-center text-[11px] text-silver-600">
              كل مربع {unitWord} من مقرركِ. اضغطيه لتري حدوده أو تراجعيه{openNotes ? "، والرقم الأحمر عدد مواضع أخطائكِ فيه" : ""}
            </p>
          </div>
        )}

            </>
          )}
        </div>
      ))}

      <div className="mb-4">
        {st7 >= 2 && (
          <p className="mt-3 rounded-xl bg-plum-50 px-3 py-2 text-center text-xs font-bold text-plum-700">🔥 {st7 === 2 ? "راجعتِ يومين متتاليين" : st7 <= 10 ? `راجعتِ ${ar(st7)} أيام متتالية` : `راجعتِ ${ar(st7)} يوماً متتالياً`}</p>
        )}
        <HelpLink onClick={() => setHelpOpen(true)} />
        {R.intervals.length > 0 && (
          <button type="button" onClick={() => setStartOpen(true)} className="mx-auto mt-2 block text-[11px] font-bold text-silver-600 underline decoration-cream-dark underline-offset-4">
            ابدئي دورة جديدة
          </button>
        )}
      </div>

      {notesEl}
      {planOpen && <PlanSheet plan={plan} mode={mode} today={today} doneToday={doneOn(R, today)} doneFaces={doneF} onClose={() => setPlanOpen(false)} />}
      {helpOpen && <HelpSheet onClose={() => setHelpOpen(false)} />}

      {/* 📿 إتمام ختمة المراجعة */}
      {celebrate &&
        (() => {
          const n = Math.max(1, kh.length);
          const lastK = kh[kh.length - 1];
          const d1 = lastK ? khatmaDays(lastK) : 0;
          const d0 = kh.length > 1 ? khatmaDays(kh[kh.length - 2]) : 0;
          return (
            <div className="fixed inset-0 z-[70] flex flex-col items-center overflow-y-auto px-7 pb-6 pt-10 text-center text-white" style={{ background: "linear-gradient(160deg,#3b2531,#7d5a6c)" }}>
              <p className="mt-auto text-sm font-bold text-[#e6cf9a]">ما شاء الله، تبارك الله</p>
              <div className="mt-5 w-full max-w-xs rounded-b-3xl rounded-t-[150px] border-2 border-gold bg-white px-5 pb-7 pt-12 text-plum-800 shadow-xl">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/logo.png" alt="" className="mx-auto h-14 w-auto" />
                <p className="mt-3 text-xs font-bold text-gold">أتممتِ</p>
                <p className="font-kufi text-2xl font-bold leading-relaxed">دورة المراجعة</p>
                <p className="font-kufi text-2xl font-bold leading-relaxed">{khatmaName(n).replace("الدورة ", "")}</p>
                <span className="my-3 flex items-center justify-center gap-2 text-gold">
                  <i className="h-px w-12 bg-gold/50" />
                  <Icon name="star" size={12} />
                  <i className="h-px w-12 bg-gold/50" />
                </span>
                <p className="text-sm text-plum-700">راجعتِ محفوظكِ كاملاً</p>
                <p className="mt-1 font-kufi text-base font-bold">
                  {facesOf(Math.round(R.totalFaces * 4) / 4)}
                  {d1 > 0 ? ` في ${dayText(d1)}` : ""}
                </p>
                {d1 > 0 && d0 > d1 && <p className="mt-3 text-xs font-bold text-emerald-700">أسرع من دورتكِ السابقة، فرق {dayText(d0 - d1)}</p>}
                {weak > 0 && <p className="mt-3 text-xs leading-relaxed text-silver-600">فيها {facesOf(weak)} قيّمتِها دون «متقن»، تعود لكِ أولاً في الدورة التالية</p>}
                <p className="mt-3 text-xs text-plum-700">ثبّت الله القرآن في صدركِ</p>
              </div>
              <button type="button" onClick={() => setStartOpen(true)} className="mt-6 w-full max-w-xs rounded-full bg-gold py-3 font-kufi text-base font-bold text-plum-900 transition active:scale-95">
                ابدئي {khatmaName(n + 1)}
              </button>
              <button type="button" onClick={() => setCelebrate(false)} className="mb-auto mt-3 text-sm font-bold text-white/80">
                ليس الآن
              </button>
            </div>
          );
        })()}

      {/* 📿 ختماتي */}
      <Sheet open={khOpen} onClose={() => setKhOpen(false)} title="دوراتي">
        <div>
          {kh.length === 0 ? (
            <p className="rounded-2xl bg-cream px-4 py-4 text-center text-sm leading-relaxed text-plum-700">حين تراجعين محفوظكِ كله مرة كاملة تُحسب لكِ دورة مراجعة، وتُحفظ هنا بتاريخها.</p>
          ) : (
            <div className="grid gap-2">
              {kh
                .map((k, i) => ({ k, n: i + 1 }))
                .reverse()
                .map(({ k, n }) => (
                  <div key={n} className="flex items-center gap-3 rounded-2xl border border-gold/30 bg-white px-3 py-2.5">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-gold bg-amber-50 font-kufi text-base font-bold text-amber-800">{ar(n)}</span>
                    <span className="min-w-0">
                      <span className="block font-kufi text-sm font-bold text-plum-800">{khatmaName(n)}</span>
                      <span className="block text-[11px] text-silver-600">
                        أتممتِها {dateLabel(k.d)}
                        {khatmaDays(k) > 0 ? `، في ${dayText(khatmaDays(k))}` : ""}، {facesOf(k.f)}
                      </span>
                    </span>
                  </div>
                ))}
            </div>
          )}
          {!(review.kc && R.firstPassDone) && R.segs.length > 0 && (
            <p className="mt-3 rounded-xl bg-plum-50 px-3 py-2 text-center text-xs font-bold text-plum-700">
              {khatmaName(kh.length + 1)}: راجعتِ {facesOf(Math.round((R.totalFaces - R.leftFaces) * 4) / 4)} من {facesOf(Math.round(R.totalFaces * 4) / 4)}
            </p>
          )}
          <button
            type="button"
            onClick={() => {
              setKhOpen(false);
              setStartOpen(true);
            }}
            className="mx-auto mt-4 block text-xs font-bold text-plum-700 underline decoration-plum-200 underline-offset-4"
          >
            ابدئي دورة جديدة
          </button>
        </div>
      </Sheet>

      {/* 📿 من أين تبدأ الختمة الجديدة */}
      {startOpen && (
        <div className="relative z-[80]">
          <Sheet open onClose={() => setStartOpen(false)} title="دورة جديدة">
            <div>
              {!(review.kc && R.firstPassDone) && R.intervals.length > 0 && (
                <p className="mb-3 rounded-xl bg-amber-50 px-3 py-2 text-center text-xs font-bold leading-relaxed text-amber-800">لم تُتمّي دورتكِ الحالية بعد. إن بدأتِ من جديد فلن تُحسب.</p>
              )}
              <p className="text-center font-kufi text-sm font-bold text-plum-800">من أين تبدئين؟</p>
              <div className="mt-3 grid gap-2">
                {(
                  [
                    { t: "من بداية مقرري", d: R.scope ? surahName(R.scope.from.surah) : "", on: () => begin({ rev: false }) },
                    { t: "من نهاية مقرري", d: R.scope ? `${surahName(R.scope.to.surah)}، الأقرب حفظاً` : "", on: () => begin({ rev: true }) },
                    { t: "كما في دورتي السابقة", d: "بالترتيب نفسه", on: () => begin({ keepPrio: true }) },
                    { t: "أرتّب بنفسي", d: "أختار ما أبدأ به", on: () => begin({}, true) },
                  ] as { t: string; d: string; on: () => void }[]
                ).map((x) => (
                  <button key={x.t} type="button" onClick={x.on} className="flex w-full items-center justify-between gap-3 rounded-2xl border border-gold/30 bg-white px-4 py-3 text-start transition active:scale-[0.99]">
                    <span>
                      <span className="block font-kufi text-sm font-bold text-plum-800">{x.t}</span>
                      {x.d && <span className="block text-[11px] text-silver-600">{x.d}</span>}
                    </span>
                    <Icon name="chev" size={17} className="shrink-0 text-gold" />
                  </button>
                ))}
              </div>
              <p className="mt-3 text-center text-[11px] leading-relaxed text-silver-600">خريطتكِ تبدأ فارغة، وتواريخ مراجعتكِ السابقة تبقى في «سوري»، ويبقى دفتر أخطائكِ.</p>
            </div>
          </Sheet>
        </div>
      )}

      {suwarOpen && (
        <SuwarSheet
          R={R}
          review={review}
          today={today}
          onClose={() => setSuwarOpen(false)}
          onSet={(patch) => save({ ...review, ...patch })}
          onListen={onListen}
          onMark={(pc, rating) => {
            const nx = markCustom(live.current ?? review, R, pc.from, pc.to, rating, today);
            if (!nx) return;
            save(nx);
            say(rating);
          }}
        />
      )}

      {/* تقييم مراجعة اليوم */}
      <Sheet open={!!pAct && !!next} onClose={() => setPAct(null)} title={pAct === "part" ? "وقفتُ قبل نهايتها" : "راجعتُها ✓"}>
        {next && pAct && (
          <div>
            <p className="font-kufi text-base font-bold leading-relaxed text-plum-800">{rangeLabel(next.from, next.to)}</p>
            <p className="mt-1 text-sm text-plum-700">{facesOf(next.faces)}</p>
            {pAct === "part" && (
              <div className="mt-4 rounded-2xl bg-cream p-3">
                <p className="text-center font-kufi text-sm font-bold text-plum-800">كم وجهاً راجعتِ منها؟</p>
                <div className="mt-2 flex items-center justify-center gap-3">
                  <StepBtn
                    onClick={() => {
                      setStopAt(null);
                      setPartK((k) => Math.max(0.5, k - 0.5));
                    }}
                  >
                    −
                  </StepBtn>
                  <span className={`min-w-28 text-center font-kufi text-base font-bold ${stopAt ? "text-silver-500" : "text-plum-800"}`}>
                    {facesOf(stopAt ? Math.round(rangeFaces(next.from, posAt(pHi, mode), mode) * 4) / 4 : partK)}
                  </span>
                  <StepBtn
                    onClick={() => {
                      setStopAt(null);
                      setPartK((k) => Math.min(Math.max(0.5, next.faces - 0.5), k + 0.5));
                    }}
                  >
                    +
                  </StepBtn>
                </div>
                <p className="mt-3 text-center text-xs font-bold text-plum-700">أو اختاري آخر آية راجعتِها</p>
                <div className="mt-1 grid grid-cols-2 gap-2">
                  <select
                    className={inputCls}
                    value={stopSurah}
                    onChange={(e) => {
                      const su = Number(e.target.value);
                      // أول اختيار للسورة: آخر آية منها داخل القطعة
                      setStopAt({ surah: su, ayah: su === next.to.surah ? next.to.ayah : (SURAH_AYAHS[su - 1] ?? 1) });
                    }}
                  >
                    {pSurahs.map((n) => (
                      <option key={n} value={n}>
                        {SURAHS[n - 1]}
                      </option>
                    ))}
                  </select>
                  <select
                    className={inputCls}
                    value={posAt(pHi, mode).surah === stopSurah ? posAt(pHi, mode).ayah : stopHi}
                    onChange={(e) => setStopAt({ surah: stopSurah, ayah: Number(e.target.value) })}
                  >
                    {Array.from({ length: Math.max(1, stopHi - stopLo + 1) }, (_, i) => stopLo + i).map((n) => (
                      <option key={n} value={n}>
                        آية {ar(n)}
                      </option>
                    ))}
                  </select>
                </div>
                <p className="mt-2 text-center text-xs text-plum-700">راجعتِ: {rangeLabel(next.from, posAt(pHi, mode))}</p>
              </div>
            )}
            <p className="mt-4 text-center font-kufi text-sm font-bold text-plum-800">كيف كان حفظكِ؟</p>
            {rateGrid(applyPortion)}
            {rateNote}
          </div>
        )}
      </Sheet>

      {/* مربع من الخريطة */}
      <Sheet open={!!cur} onClose={() => setAct(null)} title={cur ? `${unitWord} من مقرركِ` : ""}>
        {cur && act && (
          <div>
            <p className="font-kufi text-base font-bold leading-relaxed text-plum-800">{rangeLabel(cur.seg.from, cur.seg.to)}</p>
            <p className="mt-1 text-sm text-plum-700">
              {facesOf(cur.seg.faces)} · {subOf(cur)}
            </p>
            {cur.state === "part" && <p className="mt-2 rounded-xl bg-plum-50 px-3 py-2 text-xs font-bold text-plum-700">الباقي منه: {remOf(cur).label}</p>}

            {act.kind === "pick" && (
              <div className="mt-4 grid gap-2">
                <PrimaryBtn onClick={() => setAct({ i: act.i, kind: "full" })}>
                  {cur.state === "done" ? (cur.last === today ? "غيّري تقييمه" : "راجعتُه مرة أخرى ✓") : "راجعتُه كاملاً ✓"}
                </PrimaryBtn>
                {cur.state !== "done" && remOf(cur).faces > 0.5 && (
                  <button type="button" onClick={() => open(act.i, "part")} className={ghost}>
                    وقفتُ قبل نهايته
                  </button>
                )}
                {cur.state !== "new" && (
                  <button
                    type="button"
                    onClick={() => {
                      save(unmark(review, mode, cur.seg, today));
                      setAct(null);
                    }}
                    className="w-full rounded-xl border border-cream-dark bg-white py-2.5 font-kufi text-sm font-bold text-silver-600"
                  >
                    ↩️ لم أراجعه، أرجعيه
                  </button>
                )}
                {onListen && (
                  <button
                    type="button"
                    onClick={() => {
                      const sp = mushafSpan(cur.seg.from, cur.seg.to, mode);
                      setAct(null);
                      onListen(sp.from, sp.to);
                    }}
                    className="w-full rounded-xl py-2 font-kufi text-sm font-bold text-plum-700 underline decoration-plum-200 underline-offset-4"
                  >
                    افتحيه في مسمّعي
                  </button>
                )}
              </div>
            )}

            {act.kind === "part" && (
              <div className="mt-4 rounded-2xl bg-cream p-3">
                <p className="text-center font-kufi text-sm font-bold text-plum-800">كم وجهاً راجعتِ منه؟</p>
                <div className="mt-2 flex items-center justify-center gap-3">
                  <StepBtn onClick={() => setPartK((k) => Math.max(0.5, k - 0.5))}>−</StepBtn>
                  <span className="min-w-28 text-center font-kufi text-base font-bold text-plum-800">{facesOf(partK)}</span>
                  <StepBtn onClick={() => setPartK((k) => Math.min(Math.max(0.5, remOf(cur).faces - 0.5), k + 0.5))}>+</StepBtn>
                </div>
                <p className="mt-2 text-center text-xs text-plum-700">وقفتِ عند: {rangeLabel(remOf(cur).a, partialEnd(cur, partK, mode))}</p>
              </div>
            )}

            {(act.kind === "full" || act.kind === "part") && (
              <div className="mt-4">
                <p className="text-center font-kufi text-sm font-bold text-plum-800">كيف كان حفظكِ؟</p>
                {rateGrid(apply)}
                {rateNote}
              </div>
            )}
          </div>
        )}
      </Sheet>

      {setupOpen && <SetupSheet review={review} auto={auto} today={today} examDue={examDue} onClose={() => setSetupOpen(false)} onSave={save} />}
      {quizEl}
      {customOpen && (
        <CustomSheet
          R={R}
          start={next ? next.from : R.scope?.from}
          onClose={() => setCustomOpen(false)}
          onPick={(x, y, rating) => {
            const nx = markCustom(review, R, x, y, rating, today);
            if (!nx) return;
            save(nx);
            setCustomOpen(false);
            say(rating);
          }}
        />
      )}
    </>
  );
}

/* ================== 📖 سوري: كل سورة وآخر مراجعة لها ================== */
const TONE_DOT: Record<SurahPiece["tone"], string> = { g: "bg-emerald-600", y: "bg-gold", r: "bg-red-600", z: "bg-cream-dark" };
type SuwarFilter = "all" | "due" | "new";

function SuwarSheet({
  R,
  review,
  today,
  onClose,
  onSet,
  onMark,
  onListen,
}: {
  R: Resolved;
  review: ReviewState;
  today: string;
  onClose: () => void;
  onSet: (patch: Partial<ReviewState>) => void;
  onMark: (pc: SurahPiece, rating: Rating) => void;
  onListen?: (from: P2, to: P2) => void;
}) {
  const unit: SurahUnit = SURAH_UNITS.some((u) => u.key === review.su) ? (review.su as SurahUnit) : "hizb";
  const order: "m" | "h" = review.so === "h" ? "h" : "m";
  const [filter, setFilter] = useState<SuwarFilter>("all");
  const [openRow, setOpenRow] = useState("");
  const [pick, setPick] = useState<SurahPiece | null>(null);
  const [rate, setRate] = useState(false);
  const rows = useMemo(() => surahRows(R, review, today, unit, order), [R, review, today, unit, order]);
  const isDue = (p: SurahPiece) => p.tone === "r" || (p.tone === "y" && p.state === "done");
  const isNew = (p: SurahPiece) => p.state !== "done";
  const match = (p: SurahPiece) => (filter === "due" ? isDue(p) : filter === "new" ? isNew(p) : true);
  const shown = rows.filter((r) => (r.parts.length ? r.parts.some(match) : match(r)));
  const inTime = rows.filter((r) => r.tone === "g").length;
  const sub = (p: SurahPiece) =>
    p.state === "new"
      ? "لم تُراجَع بعد"
      : p.state === "part"
        ? `راجعتِ بعضها، آخره ${agoLabel(p.last ?? today, today)}`
        : `آخر مراجعة ${agoLabel(p.last ?? today, today)}، ${RATE_LABEL[p.rating ?? "g"]}`;
  const chip = (on: boolean) => `shrink-0 rounded-full px-3 py-1.5 font-kufi text-[11px] font-bold transition ${on ? "bg-plum-600 text-white" : "bg-cream text-plum-700"}`;
  const close = () => {
    setPick(null);
    setRate(false);
  };

  return (
    <FullSheet onClose={onClose} title="سوري" icon={<Icon name="reading" size={20} />}>
      <div className="pb-10">
        <div className="mb-3 rounded-2xl border border-gold/40 bg-white px-4 py-3 text-center">
          <p className="font-kufi text-base font-bold text-plum-800">
            {ar(inTime)} من {ar(rows.length)} {rows.length <= 10 && rows.length >= 3 ? "سور" : "سورة"} ضمن وقتها
          </p>
          <span className="mt-2 block h-2 overflow-hidden rounded-full bg-cream">
            <i className="block h-full rounded-full bg-gold" style={{ width: `${rows.length ? Math.round((inTime / rows.length) * 100) : 0}%` }} />
          </span>
          <p className="mt-2 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[10.5px] font-bold text-silver-600">
            <span><span className="text-emerald-600">●</span> خلال أسبوع</span>
            <span><span className="text-gold">●</span> إلى أسبوعين</span>
            <span><span className="text-red-600">●</span> أكثر</span>
            <span><span className="text-silver-500">●</span> لم تُراجَع</span>
          </p>
        </div>

        <div className="mb-2 flex gap-1.5 overflow-x-auto">
          {(
            [
              { k: "all", t: "الكل" },
              { k: "due", t: "حان وقتها" },
              { k: "new", t: "لم تكتمل" },
            ] as { k: SuwarFilter; t: string }[]
          ).map((f) => (
            <button key={f.k} type="button" onClick={() => setFilter(f.k)} className={chip(filter === f.k)}>
              {f.t}
            </button>
          ))}
          {R.mode !== "asc" && (
            <button type="button" onClick={() => onSet({ so: order === "m" ? "h" : "m" })} className="ms-auto shrink-0 rounded-full border border-gold/40 bg-white px-3 py-1.5 font-kufi text-[11px] font-bold text-plum-700">
              {order === "m" ? "ترتيب المصحف" : "ترتيب حفظي"} ⇅
            </button>
          )}
        </div>
        <div className="mb-3 flex items-center gap-1.5 overflow-x-auto">
          <span className="shrink-0 text-[11px] font-bold text-silver-600">تقسيم السور الطويلة:</span>
          {SURAH_UNITS.map((u) => (
            <button key={u.key} type="button" onClick={() => onSet({ su: u.key })} className={chip(unit === u.key)}>
              {u.label}
            </button>
          ))}
        </div>

        {shown.length === 0 && <p className="rounded-2xl bg-cream px-4 py-4 text-center text-xs font-bold text-silver-600">{filter === "due" ? "لا شيء حان وقته، ما شاء الله" : "لا شيء هنا"}</p>}
        <div className="grid gap-2">
          {shown.map((r) => {
            const multi = r.parts.length > 0;
            const isOpen = openRow === r.key;
            return (
              <div key={r.key}>
                <button
                  type="button"
                  onClick={() => (multi ? setOpenRow(isOpen ? "" : r.key) : setPick(r))}
                  className="flex w-full items-center gap-3 rounded-2xl border border-gold/30 bg-white px-3.5 py-2.5 text-start transition active:scale-[0.99]"
                >
                  <i className={`h-3 w-3 shrink-0 rounded-full ${TONE_DOT[r.tone]}`} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-kufi text-base font-bold text-plum-800">{r.label}</span>
                    <span className="block truncate text-[11px] text-silver-600">
                      {sub(r)}
                      {multi ? `، ${r.parts.length === 2 ? "قسمان" : r.parts.length <= 10 ? `${ar(r.parts.length)} أقسام` : `${ar(r.parts.length)} قسماً`}` : ""}
                    </span>
                  </span>
                  <span className="shrink-0 rounded-full bg-cream px-2.5 py-1 text-[10.5px] font-bold text-plum-700">{facesOf(r.faces)}</span>
                  {multi && <Icon name="chev" size={16} className={`shrink-0 text-gold transition ${isOpen ? "-rotate-90" : ""}`} />}
                </button>
                {multi && isOpen && (
                  <div className="me-3 mt-1.5 grid gap-1.5 border-s-2 border-gold/30 ps-2.5">
                    {r.parts.filter(match).map((p) => (
                      <button key={p.key} type="button" onClick={() => setPick(p)} className="flex w-full items-center gap-2.5 rounded-xl border border-gold/20 bg-white px-3 py-2 text-start transition active:scale-[0.99]">
                        <i className={`h-2.5 w-2.5 shrink-0 rounded-full ${TONE_DOT[p.tone]}`} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-kufi text-sm font-bold text-plum-800">{p.label}</span>
                          <span className="block truncate text-[10.5px] text-silver-600">{sub(p)}</span>
                        </span>
                        <span className="shrink-0 text-[10.5px] font-bold text-silver-600">{facesOf(p.faces)}</span>
                      </button>
                    ))}
                    <button type="button" onClick={() => setPick(r)} className="rounded-xl bg-cream px-3 py-2 text-center font-kufi text-xs font-bold text-plum-700">
                      راجعتُ السورة كلها
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <p className="mt-4 text-center text-[11px] leading-relaxed text-silver-600">تاريخ السورة هو يوم اكتملت مراجعتها كلها آخر مرة. وما تسجّلينه هنا يُحسب في دورتكِ وخريطتكِ.</p>
      </div>

      <Sheet open={!!pick} onClose={close} title={pick ? (pick.key.includes("-") ? surahName(pick.surah) : "سورة") : ""}>
        {pick && (
          <div>
            <p className="font-kufi text-base font-bold leading-relaxed text-plum-800">{pick.key.includes("-") ? pick.label : rangeLabel(pick.from, pick.to)}</p>
            <p className="mt-1 text-sm text-plum-700">
              {facesOf(pick.faces)}، {sub(pick)}
            </p>
            {!rate ? (
              <div className="mt-4 grid gap-2">
                <PrimaryBtn onClick={() => setRate(true)}>{pick.last === today && pick.state === "done" ? "غيّري تقييمها" : "راجعتُها ✓"}</PrimaryBtn>
                {onListen && (
                  <button
                    type="button"
                    onClick={() => {
                      const pc = pick;
                      close();
                      onClose();
                      onListen(pc.from, pc.to);
                    }}
                    className="w-full rounded-xl py-2 font-kufi text-sm font-bold text-plum-700 underline decoration-plum-200 underline-offset-4"
                  >
                    افتحيها في مسمّعي
                  </button>
                )}
              </div>
            ) : (
              <div className="mt-4">
                <p className="text-center font-kufi text-sm font-bold text-plum-800">كيف كان حفظكِ؟</p>
                <div className="mt-2 grid grid-cols-3 gap-2">
                  {RATINGS.map((x) => (
                    <button
                      key={x.key}
                      type="button"
                      onClick={() => {
                        onMark(pick, x.key);
                        close();
                      }}
                      className={`rounded-2xl border px-1 py-3 font-kufi text-sm font-bold transition active:scale-95 ${x.cls}`}
                    >
                      <span className="block text-lg">{x.icon}</span>
                      {x.label}
                    </button>
                  ))}
                </div>
                <p className="mt-3 text-center text-[11px] leading-relaxed text-silver-600">تقييمكِ لكِ وحدكِ، ولا يؤثّر في درجاتكِ ولا نقاطكِ.</p>
              </div>
            )}
          </div>
        )}
      </Sheet>
    </FullSheet>
  );
}

/* ================== 📒 مواضع أخطائي ================== */
const typeOf = (t?: NoteType) => NOTE_TYPES.find((x) => x.key === t);
function NotesSheet({
  notes,
  scope,
  today,
  ask,
  onClose,
  onAdd,
  onToggle,
  onRemove,
  onListen,
}: {
  notes: ReviewNote[];
  scope: ReviewScope;
  today: string;
  /** سورة مقترحة للإضافة (>٠ = فُتحت بعد تقييم متوسط/إعادة) */
  ask: number;
  onClose: () => void;
  onAdd: (n: { s: number; a: number; b: number; t?: NoteType; x?: string }) => void;
  onToggle: (id: string) => void;
  onRemove: (id: string) => void;
  onListen?: (n: ReviewNote) => void;
}) {
  const surahs = useMemo(() => scopeSurahs(scope), [scope]);
  const [adding, setAdding] = useState(ask > 0 || notes.length === 0);
  const [su, setSu] = useState(surahs.includes(ask) ? ask : (surahs[0] ?? 1));
  const [a, setA] = useState(1);
  const [b, setB] = useState(1);
  const [t, setT] = useState<NoteType | undefined>(undefined);
  const [x, setX] = useState("");
  const [showDone, setShowDone] = useState(false);
  const count = SURAH_AYAHS[su - 1] ?? 1;
  const open = sortNotes(notes.filter((n) => !n.ok));
  const done = sortNotes(notes.filter((n) => n.ok));
  const ayahs = (from: number) => Array.from({ length: Math.max(1, count - from + 1) }, (_, i) => from + i);

  const add = () => {
    onAdd({ s: su, a, b: Math.max(a, b), t, x: x.trim() || undefined });
    setX("");
    setT(undefined);
    // الموضع التالي غالباً بعده
    const nx = Math.min(count, Math.max(a, b) + 1);
    setA(nx);
    setB(nx);
  };
  const print = () => {
    try {
      window.sessionStorage.setItem(
        NOTES_PRINT_KEY,
        JSON.stringify({
          scope: rangeLabel(scope.from, scope.to),
          rows: open.map((n) => ({ where: noteLabel(n), type: typeOf(n.t)?.label ?? "", text: n.x ?? "" })),
        })
      );
    } catch {
      /* التخزين غير متاح — الصفحة تعرض رسالة */
    }
    window.location.assign("/review-notes");
  };

  const row = (n: ReviewNote) => {
    const ty = typeOf(n.t);
    return (
      <div key={n.id} className={`rounded-xl px-3 py-2 ${n.ok ? "bg-cream opacity-70" : "border border-red-200 bg-red-50"}`}>
        <div className="flex items-start justify-between gap-2">
          <span className="min-w-0">
            <span className={`block font-kufi text-sm font-bold ${n.ok ? "text-silver-600 line-through" : "text-red-900"}`}>{noteLabel(n)}</span>
            <span className="mt-0.5 block text-[11px] text-plum-700">
              {ty ? `${ty.icon} ${ty.label} · ` : ""}
              {agoLabel(n.d, today)}
              {n.q ? " · من «اختبري نفسكِ»" : ""}
            </span>
            {n.x && <span className="mt-0.5 block text-xs leading-relaxed text-plum-800">{n.x}</span>}
          </span>
          <button type="button" onClick={() => onRemove(n.id)} aria-label="حذف" className="shrink-0 px-1 text-sm text-silver-500">
            ✕
          </button>
        </div>
        <div className="mt-2 flex gap-2">
          <button
            type="button"
            onClick={() => onToggle(n.id)}
            className={`flex-1 rounded-lg py-1.5 font-kufi text-xs font-bold ${n.ok ? "bg-white text-plum-700" : "bg-emerald-600 text-white"}`}
          >
            {n.ok ? "↩️ لم أتقنه بعد" : "✓ أتقنتُه"}
          </button>
          {onListen && !n.ok && (
            <button type="button" onClick={() => onListen(n)} className="flex-1 rounded-lg bg-white py-1.5 font-kufi text-xs font-bold text-plum-700">
              في مسمّعي
            </button>
          )}
        </div>
      </div>
    );
  };

  // قائمة الأخطاء شاشة كاملة؛ وسؤال «أين تعثّرتِ؟» بعد التقييم يبقى ورقة سريعة
  const Wrap = ask > 0 ? AskSheet : FullNotes;
  return (
    <Wrap open onClose={onClose} title={ask > 0 ? "أين تعثّرتِ؟" : "مواضع أخطائي"} icon={<Icon name="notes" size={24} />}>
      <p className="text-xs leading-relaxed text-silver-600">
        {ask > 0
          ? "اكتبي الآيات التي تعثّرتِ فيها لتجديها في جدول واحد وتقوّيها. وإن لم تريدي فأغلقي."
          : "الآيات التي تحتاج مراجعة أو أخطأتِ فيها. هي لكِ وحدكِ."}
      </p>

      {adding ? (
        <div className="mt-3 rounded-2xl border border-cream-dark p-3">
          <p className="font-kufi text-sm font-bold text-plum-800">➕ موضع يحتاج مراجعة</p>
          <select
            className={`mt-2 ${inputCls}`}
            value={su}
            onChange={(e) => {
              setSu(Number(e.target.value));
              setA(1);
              setB(1);
            }}
          >
            {surahs.map((n) => (
              <option key={n} value={n}>
                {SURAHS[n - 1]}
              </option>
            ))}
          </select>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <select
              className={inputCls}
              value={a}
              onChange={(e) => {
                const v = Number(e.target.value);
                setA(v);
                if (b < v) setB(v);
              }}
            >
              {ayahs(1).map((n) => (
                <option key={n} value={n}>
                  من آية {ar(n)}
                </option>
              ))}
            </select>
            <select className={inputCls} value={Math.max(a, b)} onChange={(e) => setB(Number(e.target.value))}>
              {ayahs(a).map((n) => (
                <option key={n} value={n}>
                  إلى آية {ar(n)}
                </option>
              ))}
            </select>
          </div>
          <p className="mt-3 text-xs font-bold text-plum-700">نوع الخطأ (اختياري)</p>
          <div className="mt-1 grid grid-cols-4 gap-1.5">
            {NOTE_TYPES.map((y) => (
              <button
                key={y.key}
                type="button"
                onClick={() => setT(t === y.key ? undefined : y.key)}
                className={`rounded-xl border px-1 py-2 font-kufi text-xs font-bold transition ${t === y.key ? "border-plum-600 bg-plum-600 text-white" : "border-plum-200 bg-white text-plum-700"}`}
              >
                <span className="block text-base">{y.icon}</span>
                {y.label}
              </button>
            ))}
          </div>
          <input
            className={`mt-2 ${inputCls}`}
            value={x}
            maxLength={120}
            onChange={(e) => setX(e.target.value)}
            placeholder="ملاحظة قصيرة (اختياري)"
          />
          <PrimaryBtn className="mt-3" onClick={add}>
            أضيفي الموضع
          </PrimaryBtn>
        </div>
      ) : (
        <PrimaryBtn className="mt-3" onClick={() => setAdding(true)}>
          ➕ موضع يحتاج مراجعة
        </PrimaryBtn>
      )}

      {open.length > 0 ? (
        <>
          <p className="mt-4 font-kufi text-sm font-bold text-plum-800">تحتاج مراجعة ({ar(open.length)})</p>
          <div className="mt-2 grid gap-2">{open.map(row)}</div>
          <button type="button" onClick={print} className="mt-3 w-full rounded-xl border border-cream-dark bg-white py-2.5 font-kufi text-sm font-bold text-plum-700">
            ورقة مواضع أخطائي
          </button>
        </>
      ) : (
        <p className="mt-4 rounded-xl bg-emerald-50 px-3 py-3 text-center text-sm font-bold text-emerald-800">
          {done.length ? "🌟 أتقنتِ كل مواضعكِ" : "لا مواضع بعد. أضيفي ما يتعثّر فيه لسانكِ."}
        </p>
      )}

      {done.length > 0 && (
        <>
          <button type="button" onClick={() => setShowDone((v) => !v)} className="mt-4 w-full py-1 text-center font-kufi text-xs font-bold text-silver-600 underline decoration-cream-dark underline-offset-4">
            {showDone ? "أخفي ما أتقنتُه" : `ما أتقنتُه (${ar(done.length)})`}
          </button>
          {showDone && <div className="mt-2 grid gap-2">{done.map(row)}</div>}
        </>
      )}
    </Wrap>
  );
}

/* ================== 📋 خطة المراجعة ================== */
/** ما رُوجع اليوم (مدَيات على المسار) — ليظهر يوم «اليوم» من حيث بدأت لا ممّا بقي فقط */
function doneOn(R: Resolved | null, day: string): { lo: number; hi: number }[] {
  return R ? R.intervals.filter((e) => e.d === day).map((e) => ({ lo: e.lo, hi: e.hi })) : [];
}
/** وصف يوم. done: ما رُوجع فيه فعلاً (لليوم الحالي) فيُضمّ إلى ما بقي منه */
function dayWhat(d: PlanDayF | undefined, mode: "asc" | "surahDesc", done: { lo: number; hi: number }[] = []): string {
  if (!d) return "";
  const all = [...done, ...(d.goal > 0 ? d.pieces : [])].sort((x, y) => x.lo - y.lo);
  if (all.length) return piecesLabel(all, mode);
  if (d.goal <= 0) return "";
  return d.second ? "المراجعة الثانية: الأضعف أولاً" : "";
}
function PlanSheet({
  plan,
  mode,
  today,
  doneToday,
  doneFaces,
  onClose,
}: {
  plan: PlanDayF[];
  mode: "asc" | "surahDesc";
  today: string;
  doneToday: { lo: number; hi: number }[];
  doneFaces: number;
  onClose: () => void;
}) {
  return (
    <Sheet open onClose={onClose} title="خطة مراجعتي">
      <p className="text-xs leading-relaxed text-silver-600">ماذا تراجعين كل يوم من اليوم إلى موعدكِ. والخطة تتعدّل وحدها كلما راجعتِ أكثر أو أقل.</p>
      <div className="mt-3 grid gap-1.5">
        {plan.map((d) => {
          const isToday = d.iso === today;
          const label = dayWhat(d, mode, isToday ? doneToday : []);
          const what = label || (d.goal <= 0 ? "راحة" : "أتممتِ هدف هذا اليوم ✓");
          // اليوم: ما رُوجع + ما بقي
          const amount = isToday ? Math.round((doneFaces + d.faces) * 4) / 4 : d.pieces.length ? d.faces : d.goal;
          return (
            <div key={d.iso} className={`rounded-xl px-3 py-2 ${d.iso === today ? "border border-plum-200 bg-plum-50" : "bg-cream"}`}>
              <div className="flex items-center justify-between gap-2">
                <span className={`text-sm font-bold ${d.goal > 0 ? "text-plum-800" : "text-silver-500"}`}>
                  {dateLabel(d.iso)}
                  {d.iso === today && <span className="mr-1.5 rounded-full bg-white px-1.5 py-0.5 text-[10px] text-plum-700">اليوم</span>}
                </span>
                <span className="shrink-0 font-kufi text-xs font-bold text-silver-600">{amount > 0 ? facesOf(amount) : ""}</span>
              </div>
              <p className={`mt-0.5 text-xs leading-relaxed ${d.goal > 0 || label ? "text-plum-700" : "text-silver-500"}`}>{what}</p>
              {isToday && doneFaces > 0 && (
                <p className="mt-0.5 text-[11px] font-bold text-emerald-700">
                  راجعتِ منها {facesOf(doneFaces)}
                  {d.faces > 0 ? ` · بقي ${facesOf(d.faces)}` : " ✓"}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </Sheet>
  );
}

/* ================== ❓ كيف أستعملها؟ ================== */
function HelpLink({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="mt-2 w-full py-1.5 text-center font-kufi text-xs font-bold text-silver-600 underline decoration-cream-dark underline-offset-4">
      كيف أستعملها؟
    </button>
  );
}
const HELP: { i: string; t: string; d: string }[] = [
  { i: "١", t: "ابدئي", d: "اضغطي «ابدئي بالمقترح»، أو «أرتّبها بنفسي» لتحدّدي مقرركِ وكم وجهاً تراجعين كل يوم." },
  { i: "٢", t: "راجعي «مراجعة اليوم»", d: "يظهر لكِ من أين إلى أين. راجعيها ثم اضغطي «راجعتُها». وإن لم تكمليها فاضغطي «وقفتُ قبل نهايتها»." },
  { i: "٣", t: "قيّمي حفظكِ", d: "متقن، أو متوسط، أو يحتاج إعادة. والأضعف يعود لكِ أولاً لتقوّيه." },
  { i: "٤", t: "راجعتِ شيئاً آخر؟", d: "اضغطي «راجعتُ موضعاً آخر» وحدّديه، أو اضغطي مربعه في الخريطة." },
  { i: "٥", t: "اختبري نفسكِ", d: "تظهر لكِ آية من مقرركِ، فأكمليها من حفظكِ ثم اكشفي التكملة." },
  { i: "٦", t: "مواضع أخطائي", d: "اكتبي الآيات التي تتعثّرين فيها لتجديها في جدول واحد، واضغطي «أتقنتُه» حين تثبت." },
  { i: "٧", t: "أخطأتِ في الضغط؟", d: "اضغطي المربع في الخريطة ثم «لم أراجعه، أرجعيه»." },
];
function HelpSheet({ onClose }: { onClose: () => void }) {
  return (
    <Sheet open onClose={onClose} title="كيف أستعمل مراجعتي؟">
      <div className="grid gap-2">
        {HELP.map((h) => (
          <div key={h.i} className="flex gap-3 rounded-2xl bg-cream px-3 py-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-plum-600 font-kufi text-sm font-bold text-white">{h.i}</span>
            <span>
              <span className="block font-kufi text-sm font-bold text-plum-800">{h.t}</span>
              <span className="mt-0.5 block text-xs leading-relaxed text-plum-700">{h.d}</span>
            </span>
          </div>
        ))}
      </div>
      <p className="mt-3 rounded-xl bg-emerald-50 px-3 py-2 text-center text-xs font-bold leading-relaxed text-emerald-800">
        مراجعتكِ لكِ وحدكِ، ولا تؤثّر في درجاتكِ ولا نقاطكِ ولا سجلّ تسميعكِ.
      </p>
    </Sheet>
  );
}

/* ================== 🎲 اختبري نفسكِ ================== */
/* 🧠 ذاكرة اليوم: ما سُئل في كل نوع يبقى على جهازها إلى آخر اليوم، فلا يُعاد سؤال ولو أغلقت الاختبار وعادت */
type QuizSeen = { idx: number[]; notes: string[] };
type QuizMem = { d: string; m: string } & Record<QuizType, QuizSeen>;
const quizMemKey = (id: string) => `almaher-quiz-seen-${id}`;
const okSeen = (x: unknown): x is QuizSeen => !!x && Array.isArray((x as QuizSeen).idx) && Array.isArray((x as QuizSeen).notes);
function loadQuizMem(id: string, today: string, mode: string): QuizMem {
  try {
    const v = JSON.parse(localStorage.getItem(quizMemKey(id)) || "null") as QuizMem | null;
    if (v && v.d === today && v.m === mode && okSeen(v.mix) && okSeen(v.face) && okSeen(v.surah)) return v;
  } catch {}
  return { d: today, m: mode, mix: { idx: [], notes: [] }, face: { idx: [], notes: [] }, surah: { idx: [], notes: [] } };
}
function saveQuizMem(id: string, v: QuizMem) {
  try {
    localStorage.setItem(quizMemKey(id), JSON.stringify(v));
  } catch {}
}
const QUIZ_COUNTS = [5, 10, 20, 0];
/** ⁦…⁩ يعزل الوقت فيُقرأ «٠:٠٤» داخل النص العربي */
const quizClock = (sec: number) => `\u2066${ar(Math.floor(sec / 60))}:${String(Math.floor(sec % 60)).padStart(2, "0").replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[Number(d)])}\u2069`;
/* 📈 آخر نتائجها (على جهازها فقط) */
type QuizHist = { d: string; ok: number; total: number; l: string };
const quizHistKey = (id: string) => `almaher-quiz-hist-${id}`;
function loadQuizHist(id: string): QuizHist[] {
  try {
    const v = JSON.parse(localStorage.getItem(quizHistKey(id)) || "[]");
    return Array.isArray(v) ? v.filter((x) => x && typeof x.d === "string" && Number.isFinite(x.ok) && Number.isFinite(x.total) && typeof x.l === "string").slice(0, 5) : [];
  } catch {
    return [];
  }
}
/** القارئ الذي اختارته في مسمّعي */
function quizReciter(): ReciterId {
  try {
    const r = JSON.parse(localStorage.getItem("almaher-memorizer") ?? "{}").reciter;
    if (RECITERS.some((x) => x.id === r)) return r as ReciterId;
  } catch {}
  return "ar.alafasy";
}
type QuizRes = "ok" | "mid" | "no";
type QuizItem = { pick: QuizPick; res: QuizRes };
/* 💾 الاختبار الجاري: يُحفظ على جهازها بعد كل سؤال، فإن انقطع (خرجت من التطبيق أو أُغلقت النافذة)
   أكملته من حيث وقفت. يُمحى بانتهاء الاختبار أو بيوم جديد. لا يُكتب في أي سجل */
type QuizRun = {
  d: string;
  m: string;
  kind: "all" | "juz" | "surah" | "pages" | "notes";
  qtype: QuizType;
  count: number;
  juz: number;
  surah: number;
  p1: number;
  p2: number;
  wide?: boolean; // اختبار من أي موضع في القرآن (لا من المقرر)
  log: QuizItem[];
  cur: QuizPick | null; // السؤال المعروض الذي لم تُجبه بعد
  queue: QuizPick[] | null; // إعادة الأخطاء: ما بقي منها
  noteSeen: string[];
};
const quizRunKey = (id: string) => `almaher-quiz-run-${id}`;
const okPick = (x: unknown): x is QuizPick => {
  const v = x as QuizPick | null;
  return !!v && !!v.pos && Number.isFinite(v.pos.surah) && Number.isFinite(v.pos.ayah) && Number.isFinite(v.until);
};
function loadQuizRun(id: string, today: string, mode: string): QuizRun | null {
  try {
    const v = JSON.parse(localStorage.getItem(quizRunKey(id)) || "null") as QuizRun | null;
    if (
      v &&
      v.d === today &&
      v.m === mode &&
      Array.isArray(v.log) &&
      v.log.every((x) => x && okPick(x.pick) && (x.res === "ok" || x.res === "mid" || x.res === "no")) &&
      (v.cur === null || okPick(v.cur)) &&
      (v.queue === null || (Array.isArray(v.queue) && v.queue.every(okPick))) &&
      Array.isArray(v.noteSeen) &&
      (v.cur !== null || v.log.length > 0)
    )
      return v;
  } catch {}
  return null;
}
function clearQuizRun(id: string) {
  try {
    localStorage.removeItem(quizRunKey(id));
  } catch {}
}
/** موضع السؤال كما يُكتب في النتيجة */
function quizSpot(p: QuizPick): string {
  if (p.link === "face" && p.rev) return `أول الوجه ${ar((p.page ?? 0) + 1)} · ${surahName(p.rev.surah)} ${ar(p.rev.ayah)}`;
  if (p.link === "surah" && p.rev) return `أول سورة ${surahName(p.rev.surah)} بعد ${surahName(p.pos.surah)}`;
  return `${surahName(p.pos.surah)} ${ar(p.pos.ayah + 1)}`;
}

function QuizSheet({
  R: R0,
  free = false,
  studentId,
  today,
  notes,
  onClose,
  onResult,
  onMaster,
  onDone,
}: {
  R: Resolved;
  /** لم تبدأ مراجعتها بعد: اختبار حرّ، نتائجه لا تمسّ خريطة المراجعة (أخطاؤه تُضاف لدفترها فقط) */
  free?: boolean;
  studentId: string;
  today: string;
  notes: ReviewNote[];
  onClose: () => void;
  /** «أتقنتُه» لموضع خطأ أكملته صحيحاً */
  onMaster: (noteId: string) => void;
  /** انتهى اختبار أجابت فيه answered سؤالاً */
  onDone: (answered: number) => void;
  onResult: (pick: QuizPick, res: "ok" | "mid" | "no") => void;
}) {
  const [q, setQ] = useState<{ pick: QuizPick; ayahs: WardAyah[]; pre?: WardAyah } | null>(null);
  const [err, setErr] = useState(false);
  const [busy, setBusy] = useState(true);
  const [shown, setShown] = useState(false);
  // إجابات هذا الاختبار بترتيبها (منها النتيجة وقائمة الأخطاء)
  const [log, setLog] = useState<QuizItem[]>([]);
  const tally = { ok: log.filter((x) => x.res === "ok").length, total: log.length };
  const turn = useRef(0);
  // ما سُئل اليوم (فلا يتكرر السؤال ولو أغلقت الاختبار وعادت)
  const mem = useRef<QuizMem | null>(null);
  const [again, setAgain] = useState(false);
  // كم سؤالاً تريد (٠ = مفتوح)، وهل انتهى الاختبار لنفاد أسئلة اختيارها
  const [count, setCount] = useState(10);
  const [spent, setSpent] = useState(false);
  const [copied, setCopied] = useState(false);
  const [manual, setManual] = useState(false);
  // 🎯 من أين تختبر نفسها: كل مقررها · جزء · سورة · أوجه
  const [stage, setStage] = useState<"pick" | "run" | "done">("pick");
  const [kind, setKind] = useState<"all" | "juz" | "surah" | "pages" | "notes">("all");
  // 🌍 من أي موضع في القرآن: مقرر مؤقت هو المصحف كله، ولا يمسّ خريطة مراجعتها ولا نسبتها
  // بلا مقرر (لم تحدّده ولا حفظ مسجَّل): الاختبار من المصحف كله فقط
  const noScope = R0.segs.length === 0;
  const [wide, setWide] = useState(noScope);
  const RALL = useMemo(
    () => resolve({ v: 1, exam: addDays(today, 1), u: 0, done: [], log: {}, started: true, scope: { from: { surah: 1, ayah: 1 }, to: { surah: 114, ayah: 6 } } }, null, today),
    [today]
  );
  const R = wide ? RALL : R0;
  // مواضع أخطاء خارج مقررها (من اختبار «أي موضع»): تُسأل عنها من المصحف كله
  const notesOut = useMemo(
    () => notes.some((n) => !n.ok && R0.scope && customRanges(R0.scope, { surah: n.s, ayah: n.a }, { surah: n.s, ayah: n.a }).inside === 0),
    [notes, R0.scope]
  );
  // 📒 مواضع أخطائها المفتوحة داخل مقررها
  const openNotes = useMemo(() => notes.filter((n) => !n.ok).length, [notes]);
  const noteSeen = useRef<string[]>([]);
  // 🔁 إعادة أخطاء الاختبار الذي انتهى: أسئلته بترتيبها
  const queue = useRef<QuizPick[] | null>(null);
  const [redo, setRedo] = useState(false);
  const lastPick = useRef<QuizPick | null>(null);
  // 💾 الاختبار الجاري المحفوظ على جهازها (إن انقطع أكملته)
  const logRef = useRef<QuizItem[]>([]);
  const [resume, setResume] = useState<QuizRun | null>(null);
  // ✅ أكملت موضعاً من دفترها صحيحاً: نسألها أتشيله من أخطائها
  const [ask, setAsk] = useState<{ note: string; next: QuizItem[] } | null>(null);
  const [hist, setHist] = useState<QuizHist[]>(() => loadQuizHist(studentId));
  // 🔊 استماع الآية المعروضة
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const stopAudio = () => {
    const a = audio.current;
    if (a) {
      a.onended = a.onerror = null;
      a.pause();
    }
    audio.current = null;
    setPlaying(false);
  };
  useEffect(() => () => audio.current?.pause(), []);
  // 🎙️ تسجيل تسميعها للسؤال الحالي: في الذاكرة فقط، ويُمحى مع السؤال التالي
  const [rec, setRec] = useState<"idle" | "rec">("idle");
  const [recSecs, setRecSecs] = useState(0);
  const [recUrl, setRecUrl] = useState("");
  const [recErr, setRecErr] = useState("");
  const recM = useRef<MediaRecorder | null>(null);
  const recStream = useRef<MediaStream | null>(null);
  const recUrlRef = useRef("");
  const recTurn = useRef(0);
  const clearRec = () => {
    recTurn.current++;
    const m = recM.current;
    recM.current = null;
    if (m && m.state !== "inactive") {
      try {
        m.stop();
      } catch {}
    }
    recStream.current?.getTracks().forEach((t) => t.stop());
    recStream.current = null;
    if (recUrlRef.current) URL.revokeObjectURL(recUrlRef.current);
    recUrlRef.current = "";
    setRecUrl("");
    setRec("idle");
    setRecErr("");
  };
  useEffect(
    () => () => {
      recStream.current?.getTracks().forEach((t) => t.stop());
      if (recUrlRef.current) URL.revokeObjectURL(recUrlRef.current);
    },
    []
  );
  useEffect(() => {
    if (rec !== "rec") return;
    const t0 = Date.now();
    const t = window.setInterval(() => setRecSecs((Date.now() - t0) / 1000), 250);
    return () => window.clearInterval(t);
  }, [rec]);
  const startRec = async () => {
    setRecErr("");
    const type = typeof MediaRecorder === "undefined" ? "" : (["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg"].find((t) => MediaRecorder.isTypeSupported(t)) ?? "");
    if (!navigator.mediaDevices?.getUserMedia || !type) {
      setRecErr("جهازكِ لا يدعم التسجيل من المتصفح 😔");
      return;
    }
    stopAudio();
    if (recUrlRef.current) URL.revokeObjectURL(recUrlRef.current);
    recUrlRef.current = "";
    setRecUrl("");
    const mine = ++recTurn.current;
    try {
      const st = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      // انتقلت إلى سؤال آخر قبل أن يأذن الميكروفون
      if (mine !== recTurn.current) {
        st.getTracks().forEach((t) => t.stop());
        return;
      }
      recStream.current = st;
      const m = new MediaRecorder(st, { mimeType: type });
      const chunks: Blob[] = [];
      const t0 = Date.now();
      m.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      m.onstop = () => {
        st.getTracks().forEach((t) => t.stop());
        if (recStream.current === st) recStream.current = null;
        if (mine !== recTurn.current || Date.now() - t0 < 800 || !chunks.length) return;
        const url = URL.createObjectURL(new Blob(chunks, { type: m.mimeType || type }));
        recUrlRef.current = url;
        setRecUrl(url);
      };
      recM.current = m;
      m.start(1000);
      setRecSecs(0);
      setRec("rec");
    } catch {
      setRecErr("اسمحي للتطبيق باستخدام الميكروفون من إعدادات الجوال");
    }
  };
  /** تُنهي التسجيل وتكشف التكملة لتسمع نفسها وتقارن */
  const stopRec = () => {
    const m = recM.current;
    recM.current = null;
    if (m && m.state !== "inactive") m.stop();
    setRec("idle");
    setShown(true);
  };
  // 👂 اختبار سمعي: يُخفى نص الآية وتسمعها فقط كما في الاختبار. peek: أظهرت النص لهذا السؤال
  const [ear, setEar] = useState(() => {
    try {
      return localStorage.getItem("almaher-quiz-ear") === "1";
    } catch {
      return false;
    }
  });
  const [peek, setPeek] = useState(false);
  const [earErr, setEarErr] = useState(false);
  const pickEar = (v: boolean) => {
    setEar(v);
    try {
      localStorage.setItem("almaher-quiz-ear", v ? "1" : "0");
    } catch {}
  };
  /** يشغّل الآيات بصوت قارئها. تعذّر الصوت في الاختبار السمعي يُظهر النص */
  const playList = (list: WardAyah[]) => {
    stopAudio();
    if (!list.length) return;
    const rc = quizReciter();
    let k = 0;
    const play = (fallback: boolean) => {
      const w = list[k];
      const a = new Audio(fallback ? audioUrlFallback(rc, w.n) : audioUrl(rc, w.surah, w.ayah));
      audio.current = a;
      a.onended = () => {
        k++;
        if (k < list.length) play(false);
        else stopAudio();
      };
      a.onerror = () => {
        if (!fallback) return play(true);
        stopAudio();
        setEarErr(true);
      };
      // منع المتصفح التشغيل التلقائي: يبقى الزر لتضغطه
      a.play().catch(() => stopAudio());
    };
    setPlaying(true);
    play(false);
  };
  const listen = () => {
    if (playing) return stopAudio();
    if (!q) return;
    // الآية المكررة تُسمع معها التي قبلها كما تُعرض
    playList([...(q.pre ? [q.pre] : []), q.ayahs[0]]);
  };
  // 🔗 نوع الأسئلة: منوّع · ربط الأوجه · ربط السور
  const [qtype, setQtype] = useState<QuizType>("mix");
  const juzList = useMemo(() => (R.scope ? scopeJuz(R.scope) : []), [R.scope]);
  const surahList = useMemo(() => (R.scope ? scopeSurahs(R.scope) : []), [R.scope]);
  const pages = useMemo<[number, number]>(() => (R.scope ? scopePages(R.scope) : [1, 1]), [R.scope]);
  const [juz, setJuz] = useState(0);
  const [surah, setSurah] = useState(0);
  const [p1, setP1] = useState(0);
  const [p2, setP2] = useState(0);
  const J = juzList.includes(juz) ? juz : (juzList[0] ?? 1);
  const SU = surahList.includes(surah) ? surah : (surahList[0] ?? 1);
  const P1 = p1 >= pages[0] && p1 <= pages[1] ? p1 : pages[0];
  const P2 = p2 >= P1 && p2 <= pages[1] ? p2 : Math.min(pages[1], P1 + 1);
  const only: QuizOnly | null =
    kind === "juz"
      ? juzRange(J)
      : kind === "surah"
        ? { a: { surah: SU, ayah: 1 }, b: { surah: SU, ayah: SURAH_AYAHS[SU - 1] ?? 1 } }
        : kind === "pages"
          ? pagesRange(P1, P2)
          : null;
  const onlyLabel = kind === "juz" ? `الجزء ${ar(J)}` : kind === "surah" ? `سورة ${SURAHS[SU - 1]}` : kind === "pages" ? `الأوجه من ${ar(P1)} إلى ${ar(P2)}` : wide ? "القرآن كله" : "كل مقرركِ";

  const typeLabel = QUIZ_TYPES.find((o) => o.k === qtype)?.l ?? "";
  const runLabel = redo ? "إعادة الأخطاء" : kind === "notes" ? "مواضع أخطائي" : qtype === "mix" ? onlyLabel : `${onlyLabel} · ${typeLabel}`;
  /** ينهي الاختبار بنتيجته ويحفظها في «آخر نتائجكِ» */
  /** يحفظ الاختبار الجاري: إجاباتها والسؤال المعروض واختيارها */
  const persist = (cur: QuizPick | null) => {
    const run: QuizRun = { d: today, m: R.mode, kind, qtype, count, juz: J, surah: SU, p1: P1, p2: P2, wide, log: logRef.current, cur, queue: queue.current ? [...queue.current] : null, noteSeen: [...noteSeen.current] };
    try {
      localStorage.setItem(quizRunKey(studentId), JSON.stringify(run));
    } catch {}
  };
  const end = (items: QuizItem[]) => {
    clearQuizRun(studentId);
    turn.current++;
    stopAudio();
    clearRec();
    setAsk(null);
    if (items.length) {
      onDone(items.length);
      const h: QuizHist[] = [{ d: today, ok: items.filter((x) => x.res === "ok").length, total: items.length, l: runLabel }, ...loadQuizHist(studentId)].slice(0, 5);
      try {
        localStorage.setItem(quizHistKey(studentId), JSON.stringify(h));
      } catch {}
      setHist(h);
    }
    setStage("done");
  };
  /** يختار السؤال التالي. cur: ما أجابته في هذا الاختبار حتى الآن */
  const load = (cur: QuizItem[]) => {
    let pick: QuizPick | null;
    if (queue.current) {
      // إعادة الأخطاء: أسئلتها بعينها ثم النتيجة
      pick = queue.current.shift() ?? null;
      if (!pick) return end(cur);
      setAgain(false);
    } else if (kind === "notes") {
      pick = pickNoteQuestion(notesOut ? RALL : R, Math.random, 5, notes, noteSeen.current);
      if (pick?.note) {
        const rep = noteSeen.current.includes(pick.note);
        // مرّت على مواضعها كلها: النتيجة
        if (rep && cur.length > 0) {
          setSpent(true);
          return end(cur);
        }
        setAgain(rep);
        noteSeen.current.push(pick.note);
      }
    } else {
      const all = (mem.current ??= loadQuizMem(studentId, today, R.mode));
      const seen = all[qtype];
      pick = qtype === "mix" ? pickQuestion(R, Math.random, 5, notes, only, seen) : pickLink(R, qtype, Math.random, 3, only, seen);
      if (pick) {
        const rep = seen.idx.includes(pidx(pick.pos, R.mode));
        // اختبار بعدد محدّد ونفدت أسئلة اختيارها الجديدة: ننهيه بنتيجتها بدل أن نعيد عليها
        if (rep && count > 0 && cur.length > 0) {
          setSpent(true);
          return end(cur);
        }
        // لم يبقَ في اختيارها سؤال جديد: نخبرها أن الأسئلة تُعاد
        setAgain(rep);
        seen.idx.push(pidx(pick.pos, R.mode));
        if (pick.note) seen.notes.push(pick.note);
        saveQuizMem(studentId, all);
      }
    }
    show(pick);
  };
  /** يعرض السؤال: يجلب نص آياته */
  const show = (pick: QuizPick | null) => {
    lastPick.current = pick;
    stopAudio();
    clearRec();
    setPeek(false);
    setEarErr(false);
    const mine = ++turn.current;
    setShown(false);
    setErr(false);
    if (!pick) {
      clearQuizRun(studentId);
      setQ(null);
      setBusy(false);
      return;
    }
    persist(pick);
    setBusy(true);
    // سؤال الربط: الآية المعروضة ثم أول آيات ما بعدها (قد تكون في سورة أخرى)
    const rev = pick.rev;
    (rev
      ? Promise.all([
          fetchWardAyahs({ surah: pick.pos.surah, ayah: 1 }, { surah: pick.pos.surah, ayah: SURAH_AYAHS[pick.pos.surah - 1] ?? pick.pos.ayah }),
          fetchWardAyahs(rev, { surah: rev.surah, ayah: pick.until }),
        ]).then(([x, y]) => {
          const cur = x.find((a) => a.ayah === pick.pos.ayah);
          if (!cur) return { ayahs: y, pre: undefined };
          // آية تتكرر في سورتها (مثل «فبأي آلاء ربكما تكذبان»): تُعرض التي قبلها معها ليتّضح الموضع. وغير المكررة تظهر وحدها
          const twice = x.some((a) => a.ayah !== cur.ayah && plainAyah(a) === plainAyah(cur));
          return { ayahs: [cur, ...y], pre: twice ? x.find((a) => a.ayah === cur.ayah - 1) : undefined };
        })
      : fetchWardAyahs(pick.pos, { surah: pick.pos.surah, ayah: pick.until }).then((ayahs) => ({ ayahs, pre: undefined }))
    )
      .then(({ ayahs, pre }) => {
        if (mine !== turn.current) return;
        if (ayahs.length < 2) throw new Error("short");
        setQ({ pick, ayahs, pre });
        setBusy(false);
        // الاختبار السمعي: تُسمع الآية فور ظهور السؤال
        if (ear) playList([...(pre ? [pre] : []), ayahs[0]]);
      })
      .catch(() => {
        if (mine !== turn.current) return;
        setErr(true);
        setBusy(false);
      });
  };
  const begin = () => {
    clearQuizRun(studentId);
    logRef.current = [];
    setLog([]);
    setSpent(false);
    setCopied(false);
    setManual(false);
    setAsk(null);
    noteSeen.current = [];
    setStage("run");
    load([]);
  };
  const start = () => {
    queue.current = null;
    setRedo(false);
    begin();
  };
  /** 🔁 تعيد ما أخطأت فيه في هذا الاختبار */
  const retry = () => {
    queue.current = log.filter((x) => x.res !== "ok").map((x) => x.pick);
    setRedo(true);
    begin();
  };

  /** ⏯️ تكمل اختباراً انقطع: نعيد اختيارها وإجاباتها ثم نعرض سؤالها بعد أن تثبت القيم */
  const saved = stage === "pick" ? (loadQuizRun(studentId, today, R0.mode) ?? loadQuizRun(studentId, today, "asc")) : null;
  const continueRun = (v: QuizRun) => {
    setWide(!!v.wide || noScope);
    mem.current = null;
    setKind(v.kind);
    setQtype(v.qtype);
    setCount(v.count);
    setJuz(v.juz);
    setSurah(v.surah);
    setP1(v.p1);
    setP2(v.p2);
    queue.current = v.queue ? [...v.queue] : null;
    setRedo(!!v.queue);
    noteSeen.current = [...v.noteSeen];
    logRef.current = v.log;
    setLog(v.log);
    setSpent(false);
    setCopied(false);
    setManual(false);
    setAsk(null);
    setAgain(false);
    setStage("run");
    setResume(v);
  };
  useEffect(() => {
    if (!resume) return;
    setResume(null);
    if (resume.cur) show(resume.cur);
    else advance(resume.log);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resume]);
  const advance = (items: QuizItem[]) => {
    if (!queue.current && count > 0 && items.length >= count) end(items);
    else load(items);
  };
  const answer = (res: QuizRes) => {
    if (!q) return;
    const items = [...log, { pick: q.pick, res }];
    logRef.current = items;
    setLog(items);
    persist(null);
    // من خارج المقرر: لا يمسّ خريطة المراجعة (الموضع يُضاف إلى أخطائها فقط)
    onResult(wide || free ? { ...q.pick, seg: -1 } : q.pick, res);
    stopAudio();
    // موضع من دفترها أكملته صحيحاً: نسألها قبل الانتقال
    if (res === "ok" && q.pick.note) setAsk({ note: q.pick.note, next: items });
    else advance(items);
  };
  const answerAsk = (yes: boolean) => {
    if (!ask) return;
    if (yes) onMaster(ask.note);
    const items = ask.next;
    setAsk(null);
    advance(items);
  };

  const mid = log.filter((x) => x.res === "mid");
  const no = log.filter((x) => x.res === "no");
  const shareText = () =>
    [
      "🎲 نتيجة «اختبري نفسكِ»",
      `📅 ${dateLabel(today)}`,
      `🎯 ${runLabel}`,
      `النتيجة: ${ar(tally.ok)} من ${ar(tally.total)}`,
      `✅ أكملتُها ${ar(tally.ok)} · 🟡 تعثّرتُ ${ar(mid.length)} · 🔴 لم أتذكّر ${ar(no.length)}`,
      ...(no.length || mid.length ? ["", "مواضع تحتاج مراجعة:", ...no.map((x) => `🔴 ${quizSpot(x.pick)}`), ...mid.map((x) => `🟡 ${quizSpot(x.pick)}`)] : ["", "ما شاء الله، بلا أخطاء 🌟"]),
    ].join("\n");
  const share = async () => {
    const text = shareText();
    try {
      if (typeof navigator.share === "function") {
        await navigator.share({ text });
        return;
      }
    } catch (e) {
      // أغلقت نافذة الإرسال بنفسها
      if ((e as Error)?.name === "AbortError") return;
    }
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      // لا مشاركة ولا نسخ في هذا المتصفح: نعرض النص لتنسخه بيدها، ومعه رابط واتساب
      setManual(true);
    }
  };

  return (
    <FullSheet onClose={onClose} title="اختبري نفسكِ" icon={<Icon name="quiz" size={24} />}>
      {stage === "pick" ? (
        <div>
          {saved && (
            <div className="mb-4 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3">
              <p className="font-kufi text-sm font-bold text-emerald-800">لديكِ اختبار لم يكتمل</p>
              <p className="mt-1 text-xs font-bold text-plum-700">
                {saved.log.length > 0 ? `أجبتِ ${ar(saved.log.length)}${!saved.queue && saved.count > 0 ? ` من ${ar(saved.count)}` : ""}، والصحيح ${ar(saved.log.filter((x) => x.res === "ok").length)}` : "توقفتِ عند السؤال الأول"}
              </p>
              <button type="button" onClick={() => continueRun(saved)} className="mt-3 w-full rounded-xl bg-emerald-600 py-3 font-kufi text-sm font-bold text-white active:scale-[0.98]">
                أكملي اختباركِ
              </button>
              <p className="mt-2 text-center text-[11px] text-silver-600">أو ابدئي اختباراً جديداً من الأسفل</p>
            </div>
          )}
          <p className="font-kufi text-sm font-bold text-plum-800">من أين تختبرين نفسكِ؟</p>
          <div className={`mt-2 grid-cols-2 gap-1 rounded-2xl bg-cream p-1 ${noScope ? "hidden" : "grid"}`}>
            {[
              { w: false, l: "من مقرري" },
              { w: true, l: "من أي موضع في القرآن" },
            ].map((o) => (
              <button
                key={o.l}
                type="button"
                onClick={() => {
                  setWide(o.w);
                  mem.current = null;
                  if (o.w && kind === "notes") setKind("all");
                }}
                className={`rounded-xl py-2 font-kufi text-xs font-bold transition ${wide === o.w ? "bg-white text-plum-800 shadow-sm" : "text-silver-600"}`}
              >
                {o.l}
              </button>
            ))}
          </div>
          {wide && <p className="mt-2 text-center text-[11px] leading-relaxed text-silver-600">اختبار حرّ من المصحف كله. لا يغيّر خريطة مراجعتكِ ولا نسبتها، وما تتعثّرين فيه يُضاف إلى مواضع أخطائكِ.</p>}
          <div className="mt-2 grid grid-cols-5 gap-1">
            {(
              [
                { k: "all", i: "📚", l: wide ? "القرآن كله" : "كل مقرري" },
                { k: "juz", i: "📗", l: "جزء" },
                { k: "surah", i: "📄", l: "سورة" },
                { k: "pages", i: "📑", l: "أوجه" },
                { k: "notes", i: "📒", l: "أخطائي" },
              ] as { k: typeof kind; i: string; l: string }[]
            ).map((o) => (
              <button
                key={o.k}
                type="button"
                onClick={() => setKind(o.k)}
                className={`rounded-xl border px-0.5 py-2.5 font-kufi text-[11px] font-bold transition ${kind === o.k ? "border-plum-600 bg-plum-600 text-white" : "border-plum-200 bg-white text-plum-700"}`}
              >
                {o.l}
              </button>
            ))}
          </div>
          {kind === "notes" && (
            <p className={`mt-3 rounded-xl px-3 py-2 text-center text-xs font-bold leading-relaxed ${openNotes ? "bg-plum-50 text-plum-700" : "bg-amber-50 text-amber-800"}`}>
              {openNotes ? `في دفتركِ ${ar(openNotes)} ${openNotes === 1 ? "موضع" : openNotes === 2 ? "موضعان" : openNotes <= 10 ? "مواضع" : "موضعاً"} لم تُتقَن، وتُسألين منها فقط.` : "دفتر أخطائكِ فارغ. اختاري مصدراً آخر."}
            </p>
          )}
          {kind === "juz" && (
            <select className={`mt-3 ${inputCls}`} value={J} onChange={(e) => setJuz(Number(e.target.value))}>
              {juzList.map((n) => (
                <option key={n} value={n}>
                  الجزء {ar(n)}
                </option>
              ))}
            </select>
          )}
          {kind === "surah" && (
            <select className={`mt-3 ${inputCls}`} value={SU} onChange={(e) => setSurah(Number(e.target.value))}>
              {surahList.map((n) => (
                <option key={n} value={n}>
                  سورة {SURAHS[n - 1]}
                </option>
              ))}
            </select>
          )}
          {kind === "pages" && (
            <>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <select
                  className={inputCls}
                  value={P1}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setP1(v);
                    if (P2 < v) setP2(v);
                  }}
                >
                  {Array.from({ length: pages[1] - pages[0] + 1 }, (_, i) => pages[0] + i).map((n) => (
                    <option key={n} value={n}>
                      من وجه {ar(n)}
                    </option>
                  ))}
                </select>
                <select className={inputCls} value={P2} onChange={(e) => setP2(Number(e.target.value))}>
                  {Array.from({ length: pages[1] - P1 + 1 }, (_, i) => P1 + i).map((n) => (
                    <option key={n} value={n}>
                      إلى وجه {ar(n)}
                    </option>
                  ))}
                </select>
              </div>
              <p className="mt-1 text-[11px] text-silver-600">الرقم هو رقم الصفحة في مصحف المدينة.</p>
            </>
          )}
          {kind !== "surah" && kind !== "notes" && (
            <p className="mt-3 rounded-xl bg-plum-50 px-3 py-2 text-center text-xs font-bold leading-relaxed text-plum-700">
              {only ? rangeLabel(only.a, only.b) : R.scope ? rangeLabel(R.scope.from, R.scope.to) : ""}
            </p>
          )}
          <p className={`mt-4 font-kufi text-sm font-bold text-plum-800 ${kind === "notes" ? "hidden" : ""}`}>نوع الأسئلة</p>
          <div className={`mt-2 grid grid-cols-3 gap-1.5 ${kind === "notes" ? "hidden" : ""}`}>
            {QUIZ_TYPES.map((o) => (
              <button
                key={o.k}
                type="button"
                onClick={() => setQtype(o.k)}
                className={`rounded-xl border px-1 py-2.5 font-kufi text-xs font-bold transition ${qtype === o.k ? "border-plum-600 bg-plum-600 text-white" : "border-plum-200 bg-white text-plum-700"}`}
              >
                {o.l}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => pickEar(!ear)}
            className={`mt-4 flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-right transition ${ear ? "border-plum-600 bg-plum-50" : "border-plum-200 bg-white"}`}
          >
            <Icon name="listen" size={22} className="shrink-0 text-gold" />
            <span className="min-w-0 flex-1">
              <span className="block font-kufi text-sm font-bold text-plum-800">اختبار سمعي</span>
              <span className="block text-[11px] leading-relaxed text-silver-600">يُخفى نص الآية وتسمعينها فقط، كما تقرؤها المعلمة في الاختبار.</span>
            </span>
            <span className={`flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition ${ear ? "justify-end bg-plum-600" : "justify-start bg-silver-400"}`}>
              <span className="h-5 w-5 rounded-full bg-white shadow" />
            </span>
          </button>
          <p className="mt-4 font-kufi text-sm font-bold text-plum-800">كم سؤالاً؟</p>
          <div className="mt-2 grid grid-cols-4 gap-1.5">
            {QUIZ_COUNTS.map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setCount(n)}
                className={`rounded-xl border px-1 py-2.5 font-kufi text-sm font-bold transition ${count === n ? "border-plum-600 bg-plum-600 text-white" : "border-plum-200 bg-white text-plum-700"}`}
              >
                {n ? ar(n) : "مفتوح"}
              </button>
            ))}
          </div>
          <PrimaryBtn className={`mt-3 ${kind === "notes" && !openNotes ? "opacity-40" : ""}`} onClick={() => (kind === "notes" && !openNotes ? undefined : start())}>
            ابدئي الاختبار
          </PrimaryBtn>
          <p className="mt-2 text-center text-[11px] leading-relaxed text-silver-600">
            {kind === "notes"
              ? "تُعرض لكِ الآية التي قبل موضع خطئكِ فتكملين منها، وإن أكملتِه صحيحاً سألناكِ أتشيلينه من دفتركِ."
              : qtype === "face"
              ? "تظهر لكِ آخر آية في الوجه فتقرئين أول الوجه الذي بعده من حفظكِ، ثم تكشفينه وتقارنين. والأوجه بحسب مصحف المدينة."
              : qtype === "surah"
                ? "تظهر لكِ آخر آية في السورة فتقرئين أول السورة التي بعدها في حفظكِ، ثم تكشفينه وتقارنين."
                : "تظهر لكِ آية فتكملين ما بعدها من حفظكِ، ثم تكشفين التكملة وتقارنين."}
          </p>
          {hist.length > 0 && (
            <div className="mt-4 border-t border-plum-100 pt-3">
              <p className="font-kufi text-sm font-bold text-plum-800">آخر نتائجكِ</p>
              <ul className="mt-2 space-y-1">
                {hist.map((h, i) => (
                  <li key={i} className="flex items-center gap-2 rounded-xl bg-cream px-3 py-2 text-xs font-bold text-plum-700">
                    <span className="shrink-0 font-kufi text-sm text-plum-800">
                      {ar(h.ok)} من {ar(h.total)}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{h.l}</span>
                    <span className="shrink-0 text-silver-600">{agoLabel(h.d, today)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      ) : stage === "done" ? (
        <div>
          <div className="rounded-2xl bg-plum-50 px-4 py-5 text-center">
            <p className="text-xs font-bold text-plum-700">
              {runLabel}
            </p>
            <p className="mt-2 font-kufi text-4xl font-bold text-plum-800">
              {ar(tally.ok)} <span className="text-lg text-plum-700">من {ar(tally.total)}</span>
            </p>
            <p className="mt-1 text-sm font-bold text-plum-700">{tally.total && tally.ok === tally.total ? "ما شاء الله، بلا أخطاء 🌟" : tally.ok * 2 >= tally.total ? "أحسنتِ، وقوّي ما تعثّرتِ فيه 💪" : "لا بأس، راجعي مواضعكِ وأعيدي المحاولة 💪"}</p>
          </div>
          <div className="mt-2 grid grid-cols-3 gap-2 text-center font-kufi text-xs font-bold">
            <p className="rounded-xl border border-emerald-200 bg-emerald-50 py-2 text-emerald-800">✓ أكملتُها {ar(tally.ok)}</p>
            <p className="rounded-xl border border-amber-200 bg-amber-50 py-2 text-amber-800">● تعثّرتُ {ar(mid.length)}</p>
            <p className="rounded-xl border border-red-200 bg-red-50 py-2 text-red-800">● لم أتذكّر {ar(no.length)}</p>
          </div>
          {spent && <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-center text-[11px] font-bold leading-relaxed text-amber-800">{kind === "notes" && !redo ? `مررتِ على مواضع أخطائكِ كلها، وهي ${ar(tally.total)}.` : `انتهت أسئلة هذا الاختيار الجديدة لليوم، فتوقّف الاختبار عند ${ar(tally.total)}.`}</p>}
          {(no.length > 0 || mid.length > 0) && (
            <>
              <p className="mt-4 font-kufi text-sm font-bold text-plum-800">مواضع تحتاج مراجعة</p>
              <ul className="mt-2 space-y-1.5">
                {[...no, ...mid].map((x, i) => (
                  <li key={i} className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-bold ${x.res === "no" ? "border-red-200 bg-red-50 text-red-800" : "border-amber-200 bg-amber-50 text-amber-800"}`}>
                    <span>●</span>
                    <span className="min-w-0 flex-1">{quizSpot(x.pick)}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-center text-[11px] leading-relaxed text-silver-600">أُضيفت هذه المواضع إلى «مواضع أخطائي».</p>
            </>
          )}
          {(no.length > 0 || mid.length > 0) && (
            <button type="button" onClick={retry} className="mt-4 w-full rounded-xl border border-amber-200 bg-amber-50 py-3 font-kufi text-sm font-bold text-amber-800 active:scale-[0.98]">
              أعيدي أخطاء هذا الاختبار ({ar(no.length + mid.length)})
            </button>
          )}
          <PrimaryBtn className="mt-2" onClick={share}>
            أرسلي النتيجة
          </PrimaryBtn>
          {copied && <p className="mt-2 text-center text-xs font-bold text-emerald-800">نُسخت النتيجة، الصقيها حيث تريدين.</p>}
          {manual && (
            <div className="mt-2">
              <textarea readOnly dir="rtl" rows={6} value={shareText()} onFocus={(e) => e.currentTarget.select()} className={`${inputCls} text-xs leading-relaxed`} />
              <a href={`https://wa.me/?text=${encodeURIComponent(shareText())}`} target="_blank" rel="noopener noreferrer" className="mt-2 block w-full rounded-xl border border-emerald-200 bg-emerald-50 py-3 text-center font-kufi text-sm font-bold text-emerald-800">
                أرسليها بالواتساب
              </a>
            </div>
          )}
          <button type="button" onClick={() => setStage("pick")} className="mt-2 w-full rounded-xl border border-plum-200 bg-white py-3 font-kufi text-sm font-bold text-plum-700">
            اختبار جديد
          </button>
        </div>
      ) : (
        <>
          <div className="mb-3 flex items-center justify-between gap-2 rounded-xl bg-cream px-3 py-2">
            <span className="min-w-0 truncate text-xs font-bold text-plum-700">
              {runLabel}
            </span>
            <button type="button" onClick={() => setStage("pick")} className="shrink-0 font-kufi text-xs font-bold text-plum-700 underline decoration-plum-200 underline-offset-4">
              غيّري
            </button>
          </div>
      <div className="mb-3 flex items-center justify-between gap-2 rounded-xl bg-plum-50 px-3 py-2 text-xs font-bold text-plum-700">
        <span>{redo ? `أجبتِ ${ar(tally.total)} · بقي ${ar((queue.current?.length ?? 0) + (ask ? 0 : 1))}` : count > 0 ? `السؤال ${ar(Math.min(count, tally.total + 1))} من ${ar(count)}` : `أجبتِ ${ar(tally.total)}`}{tally.total > 0 && ` · الصحيح ${ar(tally.ok)}`}</span>
        {tally.total > 0 && (
          <button type="button" onClick={() => end(log)} className="shrink-0 font-kufi text-xs font-bold text-plum-700 underline decoration-plum-200 underline-offset-4">
            إنهاء وعرض النتيجة
          </button>
        )}
      </div>
      {ask ? (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-6 text-center">
          <p className="text-2xl">🌟</p>
          <p className="mt-1 font-kufi text-base font-bold text-emerald-800">أكملتِ موضعاً من أخطائكِ صحيحاً</p>
          <p className="mt-1 text-sm font-bold text-emerald-800">{(() => { const n = notes.find((x) => x.id === ask.note); return n ? noteLabel(n) : ""; })()}</p>
          <p className="mt-3 text-xs leading-relaxed text-plum-700">هل أتقنتِه فنشيله من «مواضع أخطائي»؟</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button type="button" onClick={() => answerAsk(true)} className="rounded-xl bg-emerald-600 py-3 font-kufi text-sm font-bold text-white active:scale-95">
              نعم، أتقنتُه
            </button>
            <button type="button" onClick={() => answerAsk(false)} className="rounded-xl border border-plum-200 bg-white py-3 font-kufi text-sm font-bold text-plum-700 active:scale-95">
              لا، أبقيه
            </button>
          </div>
        </div>
      ) : busy ? (
        <p className="py-10 text-center text-sm font-bold text-silver-600">جارٍ تجهيز السؤال…</p>
      ) : err ? (
        <div className="py-6 text-center">
          <p className="text-sm font-bold text-amber-800">تعذّر تحميل الآيات. تأكدي من اتصالكِ بالإنترنت.</p>
          <PrimaryBtn className="mt-3" onClick={() => (lastPick.current ? show(lastPick.current) : load(log))}>
            حاولي مرة أخرى
          </PrimaryBtn>
        </div>
      ) : !q ? (
        <p className="py-8 text-center text-sm font-bold text-silver-600">{qtype === "face" ? "لا يوجد فيما اخترتِه انتقال من وجه إلى وجه. جرّبي اختياراً أوسع." : qtype === "surah" ? "لا يوجد فيما اخترتِه انتقال من سورة إلى سورة. جرّبي اختياراً أوسع." : "لا يوجد فيما اخترتِه ما يكفي لسؤال. جرّبي اختياراً آخر."}</p>
      ) : (
        <div>
          {again && (
            <p className="mb-2 rounded-xl bg-amber-50 px-3 py-2 text-center text-[11px] font-bold leading-relaxed text-amber-800">
              مررتِ على أسئلة هذا الاختيار كلها، وهذه إعادة. اضغطي «غيّري» لاختيار آخر.
            </p>
          )}
          {q.pick.note && <p className="mb-1.5 text-center text-[11px] font-bold text-red-800">من مواضع أخطائكِ</p>}
          <p className="text-center text-xs font-bold text-silver-600">
            {q.pick.link === "face"
              ? `آخر الوجه ${ar(q.pick.page ?? 0)} · سورة ${surahName(q.pick.pos.surah)}`
              : q.pick.link === "surah"
                ? `آخر سورة ${surahName(q.pick.pos.surah)}`
                : `سورة ${surahName(q.pick.pos.surah)} · أكملي من قوله تعالى`}
          </p>
          {ear && !shown && !peek && !earErr ? (
            <div className="mt-2 rounded-2xl bg-cream px-4 py-5 text-center">
              <button type="button" onClick={listen} className={`mx-auto flex h-20 w-20 items-center justify-center rounded-full text-3xl shadow transition active:scale-95 ${playing ? "bg-plum-600 text-white" : "bg-white text-plum-700"}`} aria-label={playing ? "إيقاف" : "استمعي للآية"}>
                <Icon name={playing ? "stop" : "speaker"} size={34} />
              </button>
              <p className="mt-3 font-kufi text-sm font-bold text-plum-800">{playing ? "استمعي للآية…" : "اضغطي لتسمعي الآية"}</p>
              <button type="button" onClick={() => setPeek(true)} className="mt-2 font-kufi text-xs font-bold text-silver-600 underline decoration-silver-400 underline-offset-4">
                👁 أظهري النص
              </button>
            </div>
          ) : (
          <p className="mt-2 rounded-2xl bg-cream px-4 py-4 text-center font-body text-2xl font-medium leading-[2.2] text-ink" dir="rtl">
            {q.pre && (
              <span className="text-xl text-silver-600">
                {plainAyah(q.pre)} <span className="mx-1 inline-flex h-6 min-w-6 items-center justify-center rounded-full border border-plum-100 bg-white px-1 align-middle font-kufi text-[10px] font-bold text-silver-600">{ar(q.pre.ayah)}</span>{" "}
              </span>
            )}
            {plainAyah(q.ayahs[0])} <span className="mx-1 inline-flex h-7 min-w-7 items-center justify-center rounded-full border border-plum-200 bg-white px-1 align-middle font-kufi text-xs font-bold text-plum-700">{ar(q.ayahs[0].ayah)}</span>
          </p>
          )}
          {earErr && <p className="mt-2 text-center text-xs font-bold text-amber-800">تعذّر تشغيل الصوت، فأظهرنا لكِ النص.</p>}
          {rec !== "rec" && (
            <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
              {!(ear && !shown && !peek && !earErr) && (
              <button type="button" onClick={listen} className={`flex items-center gap-1.5 rounded-full border px-4 py-1.5 font-kufi text-xs font-bold transition ${playing ? "border-plum-600 bg-plum-600 text-white" : "border-plum-200 bg-white text-plum-700"}`}>
                {playing ? "⏹ إيقاف" : "استمعي للآية"}
              </button>
              )}
              {!shown && (
                <button type="button" onClick={startRec} className="flex items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-4 py-1.5 font-kufi text-xs font-bold text-red-800">
                  سجّلي تسميعكِ
                </button>
              )}
            </div>
          )}
          {recErr && <p className="mt-2 text-center text-xs font-bold text-red-700">{recErr}</p>}
          {rec === "rec" ? (
            <div className="mt-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-4 text-center">
              <p className="flex items-center justify-center gap-2 font-kufi text-sm font-bold text-red-800">
                <span className="h-3 w-3 animate-pulse rounded-full bg-red-600" />
                جارٍ التسجيل {quizClock(recSecs)}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-red-800">اقرئي من حفظكِ بصوتكِ، وحين تنتهين اضغطي الزر.</p>
              <button type="button" onClick={stopRec} className="mt-3 w-full rounded-xl bg-red-600 py-3 font-kufi text-base font-bold text-white active:scale-[0.98]">
                ⏹ أنهيتُ، اكشفي وقارني
              </button>
              <button type="button" onClick={clearRec} className="mt-2 w-full rounded-xl py-1.5 font-kufi text-xs font-bold text-red-800">
                إلغاء التسجيل
              </button>
            </div>
          ) : !shown ? (
            <>
              <p className="mt-3 text-center text-xs leading-relaxed text-plum-700">
                {q.pick.link === "face"
                  ? "بمَ يبدأ الوجه الذي بعده؟ اقرئيه من حفظكِ، ثم اكشفي وقارني."
                  : q.pick.link === "surah"
                    ? `بمَ تبدأ سورة ${surahName(q.pick.rev?.surah ?? 1)}؟ اقرئيها من حفظكِ، ثم اكشفي وقارني.`
                    : "سمّعي ما بعدها من حفظكِ، ثم اكشفي التكملة وقارني."}
              </p>
              <PrimaryBtn className="mt-3" onClick={() => setShown(true)}>
                {q.pick.link === "face" ? "اكشفي أول الوجه" : q.pick.link === "surah" ? "اكشفي أول السورة" : "اكشفي التكملة"}
              </PrimaryBtn>
              <button type="button" onClick={() => load(log)} className="mt-2 w-full rounded-xl py-2 font-kufi text-sm font-bold text-silver-600">
                سؤال آخر
              </button>
            </>
          ) : (
            <>
              {recUrl && (
                <div className="mt-3 rounded-2xl border border-plum-200 bg-plum-50 px-3 py-3">
                  <p className="mb-2 text-center font-kufi text-xs font-bold text-plum-800">استمعي لتسجيلكِ وقارنيه بالآيات</p>
                  <audio controls src={recUrl} className="w-full" />
                  <p className="mt-1.5 text-center text-[10px] font-bold text-silver-600">🔒 التسجيل في جوالكِ فقط، ويُمحى مع السؤال التالي</p>
                </div>
              )}
              {q.pick.link && q.pick.rev && (
                <p className="mt-3 text-center text-xs font-bold text-emerald-800">
                  {q.pick.link === "face" ? `أول الوجه ${ar((q.pick.page ?? 0) + 1)} · سورة ${surahName(q.pick.rev.surah)}` : `أول سورة ${surahName(q.pick.rev.surah)}`}
                </p>
              )}
              <p className={`${q.pick.link ? "mt-1.5" : "mt-3"} rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-4 font-body text-xl font-medium leading-[2.2] text-ink`} dir="rtl">
                {q.ayahs.slice(1).map((a) => (
                  <span key={`${a.surah}:${a.ayah}`}>
                    {plainAyah(a)} <span className="mx-1 inline-flex h-7 min-w-7 items-center justify-center rounded-full border border-plum-200 bg-white px-1 align-middle font-kufi text-xs font-bold text-plum-700">{ar(a.ayah)}</span>{" "}
                  </span>
                ))}
              </p>
              <p className="mt-4 text-center font-kufi text-sm font-bold text-plum-800">كيف كانت تكملتكِ؟</p>
              <div className="mt-2 grid grid-cols-3 gap-2">
                <button type="button" onClick={() => answer("ok")} className="rounded-2xl border border-emerald-200 bg-emerald-50 px-1 py-3 font-kufi text-sm font-bold text-emerald-800 active:scale-95">
                  <span className="block text-lg text-emerald-600">✓</span>أكملتُها
                </button>
                <button type="button" onClick={() => answer("mid")} className="rounded-2xl border border-amber-200 bg-amber-50 px-1 py-3 font-kufi text-sm font-bold text-amber-800 active:scale-95">
                  <span className="block text-lg text-amber-500">●</span>تعثّرتُ
                </button>
                <button type="button" onClick={() => answer("no")} className="rounded-2xl border border-red-200 bg-red-50 px-1 py-3 font-kufi text-sm font-bold text-red-800 active:scale-95">
                  <span className="block text-lg text-red-600">●</span>لم أتذكّر
                </button>
              </div>
              <p className="mt-3 text-center text-[11px] leading-relaxed text-silver-600">
                إن تعثّرتِ أو لم تتذكّري، يُضاف الموضع إلى «مواضع أخطائي» ويعود لكِ لتقوّيه. ولا يؤثّر ذلك في درجاتكِ ولا نقاطكِ.
              </p>
            </>
          )}
        </div>
      )}
        </>
      )}
    </FullSheet>
  );
}

const QUIZ_TYPES: { k: QuizType; i: string; l: string }[] = [
  { k: "mix", i: "🎲", l: "منوّع" },
  { k: "face", i: "🔗", l: "ربط الأوجه" },
  { k: "surah", i: "📖", l: "ربط السور" },
];
/** نص الآية بلا البسملة التي يُلحقها المصدر بأول كل سورة (غير الفاتحة) */
function plainAyah(a: WardAyah): string {
  if (a.ayah !== 1 || a.surah === 1 || a.surah === 9) return a.text;
  const w = a.text.trim().split(/\s+/);
  return w.length > 4 && w[0].startsWith("بِسْمِ") ? w.slice(4).join(" ") : a.text;
}

/* ================== 📝 موضع من اختياري ================== */
type P2 = { surah: number; ayah: number };
function CustomSheet({
  R,
  start,
  onClose,
  onPick,
}: {
  R: Resolved;
  start: P2 | undefined;
  onClose: () => void;
  onPick: (x: P2, y: P2, rating: Rating) => void;
}) {
  const [fs, setFs] = useState(start?.surah ?? 0);
  const [fa, setFa] = useState(start?.ayah ?? 1);
  const [ts, setTs] = useState(start?.surah ?? 0);
  const [ta, setTa] = useState(start ? (SURAH_AYAHS[start.surah - 1] ?? 1) : 1);
  const picked = fs > 0 && ts > 0;
  const x = { surah: fs, ayah: fa };
  const y = { surah: ts, ayah: ta };
  const c = useMemo(
    () => (picked && R.scope ? customRanges(R.scope, { surah: fs, ayah: fa }, { surah: ts, ayah: ta }) : null),
    [picked, R.scope, fs, fa, ts, ta]
  );
  const faces = c && R.scope ? customFaces(R.scope, c.ranges) : 0;
  const ok = !!c && c.inside > 0;
  // بترتيب المصحف للعرض
  const [a, b] = fs < ts || (fs === ts && fa <= ta) ? [x, y] : [y, x];
  const sel = (v: number, on: (n: number) => void) => (
    <select className={inputCls} value={v} onChange={(e) => on(Number(e.target.value))}>
      <option value={0}>السورة…</option>
      {SURAHS.map((s, i) => (
        <option key={s} value={i + 1}>
          {s}
        </option>
      ))}
    </select>
  );
  const aySel = (surah: number, v: number, on: (n: number) => void) => (
    <select className={inputCls} value={v} onChange={(e) => on(Number(e.target.value))} disabled={!surah}>
      {Array.from({ length: Math.max(1, SURAH_AYAHS[surah - 1] ?? 1) }, (_, i) => i + 1).map((n) => (
        <option key={n} value={n}>
          آية {ar(n)}
        </option>
      ))}
    </select>
  );
  return (
    <Sheet open onClose={onClose} title="موضع من اختياري">
      <p className="text-xs leading-relaxed text-silver-600">حدّدي ما راجعتِه من أي موضع في مقرركِ: سورة كاملة، أو من آية إلى آية.</p>
      <p className="mt-3 text-xs font-bold text-plum-700">من</p>
      <div className="mt-1 grid grid-cols-2 gap-2">
        {sel(fs, (n) => {
          setFs(n);
          setFa(1);
        })}
        {aySel(fs, fa, setFa)}
      </div>
      <p className="mt-2 text-xs font-bold text-plum-700">إلى</p>
      <div className="mt-1 grid grid-cols-2 gap-2">
        {sel(ts, (n) => {
          setTs(n);
          setTa(SURAH_AYAHS[n - 1] ?? 1);
        })}
        {aySel(ts, ta, setTa)}
      </div>
      {picked && c && (
        <p className={`mt-3 rounded-xl px-3 py-2 text-center text-xs font-bold leading-relaxed ${ok ? "bg-plum-50 text-plum-700" : "bg-amber-50 text-amber-800"}`}>
          {!ok
            ? "هذا الموضع خارج مقرركِ. عدّلي مقرركِ من «عدّلي ترتيبي» إن أردتِ إضافته"
            : c.inside < c.picked
              ? `${rangeLabel(a, b)} · يُحسب منه ما في مقرركِ فقط: ${facesOf(faces)}`
              : `${rangeLabel(a, b)} · ${facesOf(faces)}`}
        </p>
      )}
      <p className="mt-4 text-center font-kufi text-sm font-bold text-plum-800">كيف كان حفظكِ؟</p>
      <div className="mt-2 grid grid-cols-3 gap-2">
        {RATINGS.map((r) => (
          <button
            key={r.key}
            type="button"
            disabled={!ok}
            onClick={() => onPick(x, y, r.key)}
            className={`rounded-2xl border px-1 py-3 font-kufi text-sm font-bold transition active:scale-95 disabled:opacity-40 ${r.cls}`}
          >
            <span className="block text-lg">{r.icon}</span>
            {r.label}
          </button>
        ))}
      </div>
      <p className="mt-3 text-center text-[11px] leading-relaxed text-silver-600">يتلوّن في خريطتكِ ما غطّاه اختياركِ، ويُحسب في نسبتكِ وهدف يومكِ.</p>
    </Sheet>
  );
}

function StepBtn({ children, onClick, disabled }: { children: React.ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex h-9 w-9 items-center justify-center rounded-full border border-plum-200 bg-white font-kufi text-lg font-bold text-plum-700 transition active:scale-90 disabled:opacity-40"
    >
      {children}
    </button>
  );
}

/* ================== رتّبي مراجعتكِ ================== */
function SetupSheet({
  review,
  auto,
  today,
  examDue,
  onClose,
  onSave,
}: {
  review: ReviewState;
  auto: ReviewScope | null;
  today: string;
  /** يوم الاختبار إن لم يمضِ، وإلا فارغ */
  examDue: string;
  onClose: () => void;
  onSave: (st: ReviewState) => void;
}) {
  // 📅 تاريخ تنتهي فيه مراجعتها (تختاره هي). فارغ = إلى يوم الاختبار
  const maxEnd = addDays(today, MAX_END_DAYS);
  const [endD, setEndD] = useState(() => (reviewDue(review, "", today)?.own ? (review.end ?? "") : ""));
  const endOk = /^\d{4}-\d{2}-\d{2}$/.test(endD) && endD >= today && endD <= maxEnd;
  // الموعد الذي يُبنى عليه الجدول (آخر يوم مراجعة قبله بيوم)
  const exam = endOk ? addDays(endD, 1) : examDue;
  const beforeTxt = endOk ? "قبل موعدكِ" : "قبل الاختبار";
  const init = validScope(review.scope) ? review.scope : auto;
  const [fs, setFs] = useState(init?.from.surah ?? 0);
  const [fa, setFa] = useState(init?.from.ayah ?? 1);
  const [ts, setTs] = useState(init?.to.surah ?? 0);
  const [ta, setTa] = useState(init?.to.ayah ?? 1);
  // ↕️ من أين تبدأ: بداية المقرر أو نهايته
  const [rev, setRev] = useState(review.rev === true);
  // ↕️ ترتيبها بالسهمين: مدَيات على المسار بالترتيب الذي تريده
  const [prio, setPrio] = useState<[number, number][]>(() => (Array.isArray(review.prio) ? review.prio : []));
  const list = useMemo(() => reviewDates(today, exam), [today, exam]);
  // أوجه كل يوم بتاريخه — null = المقترح
  const [vals, setVals] = useState<Record<string, number> | null>(() => {
    const fd = review.fdates;
    if (!fd || !Object.keys(fd).length) return null;
    const m: Record<string, number> = {};
    for (const iso of Object.keys(fd)) if (iso >= today && typeof fd[iso] === "number") m[iso] = fd[iso];
    return m;
  });

  const scope: ReviewScope | null = useMemo(() => {
    const sc = { from: { surah: fs, ayah: fa }, to: { surah: ts, ayah: ta } };
    return validScope(sc) ? sc : null;
  }, [fs, fa, ts, ta]);
  // تغيير المقرر يُبطل الترتيب اليدوي (بُني على المقرر السابق)
  const scopeKey = `${fs}:${fa}:${ts}:${ta}`;
  const lastScope = useRef(scopeKey);
  useEffect(() => {
    if (lastScope.current === scopeKey) return;
    lastScope.current = scopeKey;
    setPrio([]);
  }, [scopeKey]);
  const faces = scope ? scopeFaces(scope) : 0;
  // حالة المسوّدة: المقرر المختار مع ما رُوجع (لحساب ما بقي والمقترح)
  const RD = useMemo(
    () => (scope ? resolve({ ...review, exam: exam || addDays(today, 1), scope, fdates: undefined, rev, prio, m: review.m ?? scopeMode(scope) }, auto, today) : null),
    [scope, review, auto, today, rev, prio, exam]
  );
  const sug = RD?.autoF ?? 1;
  const goalOf = (iso: string) => {
    const v = vals?.[iso];
    return typeof v === "number" && v >= 0 ? v : sug;
  };
  const doneToday = todayFaces(review, today);
  const plan = RD ? planFaces(RD, goalOf, today, exam, Math.min(goalOf(today), doneToday)) : [];
  const planOf = new Map(plan.map((d) => [d.iso, d]));
  const fc = RD ? forecastF(plan, RD, exam, today) : null;

  // الأيام التي فيها مراجعة (تُرتَّب بالسهمين)
  const movable = plan.filter((d) => d.pieces.length > 0);
  /** تبديل مراجعة يومين: يتبادلان ما يُراجَع ومقداره، وتبقى التواريخ */
  const swapDays = (isoA: string, isoB: string) => {
    const A = planOf.get(isoA);
    const B = planOf.get(isoB);
    if (!A || !B || !A.pieces.length || !B.pieces.length) return;
    const order = movable.map((d) => (d.iso === isoA ? B : d.iso === isoB ? A : d));
    setPrio(order.flatMap((d) => d.pieces.map((p) => [p.lo, p.hi] as [number, number])));
    const base = (iso: string) => (iso === today ? Math.min(goalOf(today), doneToday) : 0);
    setVals((prev) => {
      const m: Record<string, number> = {};
      for (const iso of list) m[iso] = typeof prev?.[iso] === "number" && prev[iso] >= 0 ? prev[iso] : sug;
      m[isoA] = Math.round((base(isoA) + B.faces) * 4) / 4;
      m[isoB] = Math.round((base(isoB) + A.faces) * 4) / 4;
      return m;
    });
  };

  const setDay = (iso: string, delta: number) => {
    setVals((prev) => {
      const cur = prev?.[iso];
      const base = typeof cur === "number" && cur >= 0 ? cur : sug;
      // بعد التبديل قد يكون المقدار بكسر: الزيادة والنقص إلى وجه كامل
      const nextV = delta > 0 ? Math.floor(base + delta + 1e-6) : Math.ceil(base + delta - 1e-6);
      return { ...(prev ?? {}), [iso]: Math.max(0, Math.min(200, nextV)) };
    });
  };
  const isAuto =
    !!auto && !!scope && auto.from.surah === scope.from.surah && auto.from.ayah === scope.from.ayah && auto.to.surah === scope.to.surah && auto.to.ayah === scope.to.ayah;
  const ok = !!scope && !!exam && list.some((iso) => goalOf(iso) > 0);

  const submit = () => {
    if (!scope || !ok) return;
    const mode = scopeMode(scope);
    const flip = !!review.m && review.m !== mode;
    onSave({
      ...review,
      started: true,
      scope: isAuto ? undefined : scope,
      fdates: Object.fromEntries(list.map((iso) => [iso, goalOf(iso)])),
      end: endOk ? endD : undefined,
      exam: !endOk && examDue ? examDue : review.exam,
      m: mode,
      rev,
      prio: flip ? [] : prio,
      done: flip ? [] : review.done,
    });
    onClose();
  };

  const surahSel = (v: number, on: (n: number) => void) => (
    <select className={inputCls} value={v} onChange={(e) => on(Number(e.target.value))}>
      <option value={0}>السورة…</option>
      {SURAHS.map((s, i) => (
        <option key={s} value={i + 1}>
          {s}
        </option>
      ))}
    </select>
  );
  const ayahSel = (surah: number, v: number, on: (n: number) => void) => (
    <select className={inputCls} value={v} onChange={(e) => on(Number(e.target.value))} disabled={!surah}>
      {Array.from({ length: Math.max(1, SURAH_AYAHS[surah - 1] ?? 1) }, (_, i) => i + 1).map((n) => (
        <option key={n} value={n}>
          آية {ar(n)}
        </option>
      ))}
    </select>
  );

  return (
    <Sheet open onClose={onClose} title="رتّبي مراجعتكِ">
      {/* ٠) موعد الانتهاء */}
      <div className="mb-3 rounded-2xl border border-cream-dark p-3">
        <p className="font-kufi text-sm font-bold text-plum-800">متى تنتهين من مراجعتكِ؟</p>
        <p className="mt-1 text-[11px] leading-relaxed text-silver-600">
          {examDue
            ? `جدولكِ الآن إلى ما قبل اختباركِ (${dateLabel(examDue)}). وإن أردتِ موعداً آخر فاختاريه.`
            : "اختاري التاريخ الذي تريدين أن تُتمّي فيه مراجعة مقرركِ، ونرتّب لكِ جدولاً يومياً يوصلكِ إليه."}
        </p>
        <input type="date" className={`mt-2 ${inputCls}`} value={endD} min={today} max={maxEnd} onChange={(e) => setEndD(e.target.value)} />
        {endD && !endOk && <p className="mt-2 text-xs font-bold text-amber-800">اختاري تاريخاً من اليوم إلى {dateLabel(maxEnd)}</p>}
        {endOk && (
          <p className="mt-2 text-xs font-bold text-plum-700">
            آخر يوم في جدولكِ: {dateLabel(endD)} · {dayText(list.length)}
          </p>
        )}
        {endD && examDue && (
          <button type="button" onClick={() => setEndD("")} className="mt-2 rounded-full bg-cream px-3 py-1 text-[11px] font-bold text-plum-700">
            ↺ ارجعي إلى يوم الاختبار
          </button>
        )}
      </div>

      {/* ١) المقرر */}
      <div className="rounded-2xl border border-cream-dark p-3">
        <p className="font-kufi text-sm font-bold text-plum-800">مقرر مراجعتكِ</p>
        <p className="mt-1 text-[11px] leading-relaxed text-silver-600">كل محفوظكِ: من حيث بدأتِ إلى آخر ما سمّعتِه. إن أردتِ أقلّ من هذا أو أكثر فعدّليه.</p>
        <p className="mt-2 text-xs font-bold text-plum-700">من</p>
        <div className="mt-1 grid grid-cols-2 gap-2">
          {surahSel(fs, (n) => {
            setFs(n);
            setFa(1);
          })}
          {ayahSel(fs, fa, setFa)}
        </div>
        <p className="mt-2 text-xs font-bold text-plum-700">إلى</p>
        <div className="mt-1 grid grid-cols-2 gap-2">
          {surahSel(ts, (n) => {
            setTs(n);
            setTa(SURAH_AYAHS[n - 1] ?? 1);
          })}
          {ayahSel(ts, ta, setTa)}
        </div>
        <p className={`mt-2 text-xs font-bold ${scope ? "text-plum-700" : "text-amber-800"}`}>
          {scope
            ? `${rangeLabel(scope.from, scope.to)} · ${facesOf(faces)}${RD && RD.leftFaces < RD.totalFaces - 0.01 ? ` · بقي منها ${facesOf(RD.leftFaces)}` : ""}`
            : "اختاري البداية والنهاية (النهاية بعد البداية في السورة نفسها)"}
        </p>
        {auto && !isAuto && (
          <button
            type="button"
            onClick={() => {
              setFs(auto.from.surah);
              setFa(auto.from.ayah);
              setTs(auto.to.surah);
              setTa(auto.to.ayah);
            }}
            className="mt-2 rounded-full bg-cream px-3 py-1 text-[11px] font-bold text-plum-700"
          >
            ↺ ارجعي للمقترح: {rangeLabel(auto.from, auto.to)}
          </button>
        )}
      </div>

      {/* ٢) من أين تبدأ */}
      <div className="mt-3 rounded-2xl border border-cream-dark p-3">
        <p className="font-kufi text-sm font-bold text-plum-800">↕️ من أين تبدئين؟</p>
        <div className="mt-2 grid grid-cols-2 gap-2">
          {[
            { v: false, t: "من بداية مقرري", d: scope ? surahName(scope.from.surah) : "" },
            { v: true, t: "من نهايته", d: scope ? surahName(scope.to.surah) : "" },
          ].map((o) => (
            <button
              key={String(o.v)}
              type="button"
              onClick={() => {
                setRev(o.v);
                setPrio([]);
              }}
              className={`rounded-xl border px-2 py-2 text-center transition ${rev === o.v ? "border-plum-600 bg-plum-600 text-white" : "border-plum-200 bg-white text-plum-700"}`}
            >
              <span className="block font-kufi text-sm font-bold">{o.t}</span>
              {o.d && <span className={`mt-0.5 block text-[11px] ${rev === o.v ? "text-white/85" : "text-silver-600"}`}>تبدئين من سورة {o.d}</span>}
            </button>
          ))}
        </div>
        <p className="mt-2 text-[11px] leading-relaxed text-silver-600">نهاية مقرركِ هي آخر ما حفظتِه، ويحسن أن تبدئي به إن كان أضعف عندكِ.</p>
      </div>

      {/* ٣) أوجه كل يوم */}
      <div className="mt-3 rounded-2xl border border-cream-dark p-3">
        <div className="flex items-center justify-between gap-2">
          <p className="font-kufi text-sm font-bold text-plum-800">كم وجهاً تراجعين كل يوم؟</p>
          {(vals || prio.length > 0) && (
            <button
              type="button"
              onClick={() => {
                setVals(null);
                setPrio([]);
              }}
              className="shrink-0 rounded-full bg-cream px-2.5 py-1 text-[11px] font-bold text-plum-700"
            >
              ↺ المقترح
            </button>
          )}
        </div>
        <p className="mt-1 text-[11px] leading-relaxed text-silver-600">
          {endOk ? "من اليوم إلى موعدكِ" : "من اليوم إلى ما قبل الاختبار"}. زيدي أو أنقصي لكل يوم ما يناسبه، وصفراً ليوم الراحة. وبالسهمين ▲▼ قدّمي مراجعة يوم أو أخّريها.
        </p>
        <div className="mt-2 divide-y divide-cream">
          {list.map((iso) => {
            const v = goalOf(iso);
            const what = dayWhat(planOf.get(iso), RD?.mode ?? "asc", iso === today ? doneOn(RD, today) : []);
            return (
              <div key={iso} className="py-2">
               <div className="flex items-center justify-between gap-2">
                {(() => {
                  const k = movable.findIndex((d) => d.iso === iso);
                  if (k < 0 || movable.length < 2) return <span className="w-6 shrink-0" />;
                  const arrow = "flex h-5 w-6 items-center justify-center rounded-md bg-cream text-[10px] text-plum-700 transition active:scale-90 disabled:opacity-25";
                  return (
                    <span className="flex shrink-0 flex-col gap-1">
                      <button type="button" aria-label="قدّمي مراجعة هذا اليوم" disabled={k === 0} onClick={() => swapDays(iso, movable[k - 1].iso)} className={arrow}>
                        ▲
                      </button>
                      <button
                        type="button"
                        aria-label="أخّري مراجعة هذا اليوم"
                        disabled={k === movable.length - 1}
                        onClick={() => swapDays(iso, movable[k + 1].iso)}
                        className={arrow}
                      >
                        ▼
                      </button>
                    </span>
                  );
                })()}
                <span className="min-w-0 flex-1">
                  <span className={`block text-sm font-bold ${v > 0 ? "text-plum-800" : "text-silver-500"}`}>
                    {dateLabel(iso)}
                    {iso === today && <span className="mr-1.5 rounded-full bg-plum-50 px-1.5 py-0.5 text-[10px] text-plum-700">اليوم</span>}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-1.5">
                  <StepBtn onClick={() => setDay(iso, -1)} disabled={v <= 0}>
                    −
                  </StepBtn>
                  <span className={`min-w-12 text-center font-kufi text-base font-bold ${v > 0 ? "text-plum-800" : "text-sm text-silver-500"}`}>
                    {v > 0 ? ar(v) : "راحة"}
                  </span>
                  <StepBtn onClick={() => setDay(iso, 1)}>+</StepBtn>
                </span>
               </div>
               {what && <p className="mt-1 pr-8 text-[11px] leading-relaxed text-plum-700">{what}</p>}
               {iso === today && doneToday > 0 && <p className="pr-8 text-[11px] font-bold text-emerald-700">راجعتِ منها {facesOf(doneToday)}</p>}
              </div>
            );
          })}
        </div>
        {scope && fc && (
          <p
            className={`mt-2 rounded-xl px-3 py-2 text-center text-xs font-bold leading-relaxed ${
              fc.finish ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800"
            }`}
          >
            {fc.left <= 0
              ? "🌟 راجعتِ مقرركِ كاملاً، وهذا ترتيب مراجعتكِ الثانية"
              : fc.finish
                ? fc.spare > 0
                  ? `✓ بهذا الترتيب تُتمّين مقرركِ ويبقى ${dayText(fc.spare)} ${beforeTxt} للمراجعة الثانية`
                  : endOk
                    ? "✓ بهذا الترتيب تُتمّين مقرركِ في موعدكِ"
                    : "✓ بهذا الترتيب تُتمّين مقرركِ قبل الاختبار بيوم"
                : `بهذا الترتيب تراجعين ${facesOf(fc.planned)} من ${facesOf(fc.left)}. زيدي أوجه أحد أيامكِ لتُتمّي مقرركِ`}
          </p>
        )}
      </div>

      <PrimaryBtn className="mt-4" onClick={submit}>
        {review.started ? "حفظ الترتيب" : "ابدئي"}
      </PrimaryBtn>
      {!ok && <p className="mt-2 text-center text-xs font-bold text-amber-800">{exam ? "حدّدي المقرر ويوماً واحداً على الأقل" : "اختاري أولاً التاريخ الذي تنتهين فيه"}</p>}
      <p className="mt-2 text-center text-[11px] leading-relaxed text-silver-600">
        هذا الترتيب لمراجعتكِ أنتِ فقط، ولا يغيّر سجلّ تسميعكِ ولا خطتكِ. وتعدّلينه متى شئتِ دون أن يضيع ما راجعتِه.
      </p>
    </Sheet>
  );
}


type WrapProps = { open: boolean; onClose: () => void; title: string; icon?: React.ReactNode; children: React.ReactNode };
function AskSheet({ onClose, title, children }: WrapProps) {
  return (
    <Sheet open onClose={onClose} title={title}>
      {children}
    </Sheet>
  );
}
function FullNotes({ onClose, title, icon, children }: WrapProps) {
  return (
    <FullSheet onClose={onClose} title={title} icon={icon}>
      {children}
    </FullSheet>
  );
}
