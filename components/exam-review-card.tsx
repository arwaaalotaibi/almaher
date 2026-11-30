"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { loadStudentBlob, saveStudentBlob } from "@/lib/store";
import type { Halaqa } from "@/lib/store";
import type { Progress } from "@/lib/progress";
import { SURAHS, SURAH_AYAHS } from "@/lib/surahs";
import {
  MAX_SEGMENTS,
  SHOW_DAYS_BEFORE,
  SIZES,
  autoDays,
  autoScope,
  autoSize,
  buildSegments,
  customFaces,
  customRanges,
  dateLabel,
  dayText,
  daysBetween,
  downgrade,
  emptyReview,
  examReviewActive,
  facesOf,
  forecast,
  isoOf,
  markCustom,
  markReviewed,
  mushafSpan,
  partialEnd,
  pickQuestion,
  posAt,
  queue,
  rangeLabel,
  resolve,
  reviewDates,
  scopeFaces,
  scopeMode,
  segStatus,
  segText,
  streak,
  unmark,
  validScope,
  weekdayOf,
  type QuizPick,
  type Rating,
  type Resolved,
  type ReviewScope,
  type ReviewState,
  type SegStatus,
  type SizeKey,
} from "@/lib/exam-review";
import { fetchWardAyahs, type WardAyah } from "@/lib/quran-audio";
import { surahName } from "@/lib/mushaf";
import { PrimaryBtn, Sheet, inputCls } from "./ui";

const ar = (n: number) => n.toLocaleString("ar-EG", { maximumFractionDigits: 2 });
const BLOB_KEY = "exam-review";
const localKey = (id: string) => `almaher-exam-review-${id}`;

const RATINGS: { key: Rating; icon: string; label: string; cls: string }[] = [
  { key: "g", icon: "🟢", label: "متقن", cls: "border-emerald-200 bg-emerald-50 text-emerald-800" },
  { key: "y", icon: "🟡", label: "متوسط", cls: "border-amber-200 bg-amber-50 text-amber-800" },
  { key: "r", icon: "🔴", label: "يحتاج إعادة", cls: "border-red-200 bg-red-50 text-red-800" },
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
    const v = sane(readLocal(studentId));
    setReview(v && v.exam === exam ? v : null);
  }, [studentId, exam]);
  if (!examReviewActive(exam, today)) return null;
  const left = daysBetween(today, exam);
  let line = "رتّبي مراجعتكِ للاختبار";
  if (left === 0) line = "اليوم اختباركِ، وفّقكِ الله";
  else if (review?.started) {
    const R = resolve(review, autoScope(prog.desc, prog.nextHifzFrom, prog.hasData), today);
    const goal = R.goalOf(today);
    const doneN = Math.floor((review.log[today]?.n ?? 0) + 1e-6);
    line =
      goal <= 0
        ? `راجعتِ ${ar(R.pct)}٪ من مقرركِ`
        : doneN >= goal
          ? "أتممتِ هدف اليوم ✅"
          : `هدف اليوم ${segText(goal)} · أتممتِ ${ar(doneN)}`;
  }
  return (
    <button
      type="button"
      onClick={onOpen}
      className="card mb-4 flex w-full items-center justify-between gap-2 rounded-2xl px-4 py-3 text-right transition active:scale-[0.99]"
    >
      <span className="min-w-0">
        <span className="block font-kufi text-sm font-bold text-plum-800">🏁 مراجعة الاختبار{left > 0 ? ` · باقي ${dayText(left)}` : ""}</span>
        <span className="mt-0.5 block text-xs font-bold text-plum-700">{line}</span>
      </span>
      <span className="shrink-0 rounded-full bg-plum-600 px-3 py-1.5 font-kufi text-xs font-bold text-white">افتحي</span>
    </button>
  );
}

/** 🧭 مراجعة الاختبار — للطالبة فقط */
export function ExamReviewCard({
  studentId,
  halaqa,
  prog,
  onListen,
}: {
  studentId: string;
  halaqa: Halaqa | undefined;
  prog: Pick<Progress, "desc" | "nextHifzFrom" | "hasData">;
  /** 🎧 فتح مقطع في «مسمّعي» (بترتيب المصحف) */
  onListen?: (from: P2, to: P2) => void;
}) {
  const exam = halaqa?.examDate ?? "";
  const [today, setToday] = useState("");
  const [review, setReview] = useState<ReviewState | null>(null);
  const [quizOpen, setQuizOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [celebrate, setCelebrate] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const [act, setAct] = useState<{ i: number; kind: "pick" | "full" | "part" } | null>(null);
  const [partK, setPartK] = useState(1);
  const [praise, setPraise] = useState("");
  const [customOpen, setCustomOpen] = useState(false);
  const timer = useRef<number | null>(null);

  useEffect(() => {
    setToday(isoOf(new Date()));
  }, []);

  // التحميل: الجهاز أولاً (فوري) ثم الخادم — والأحدث يغلب. تاريخ اختبار مختلف = بداية جديدة
  useEffect(() => {
    if (!exam || !studentId) return;
    let alive = true;
    const fit = (v: ReviewState | null) => (v && v.exam === exam ? v : null);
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

  const save = (next: ReviewState) => {
    const st = { ...next, u: Date.now() };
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
  const R = useMemo(() => (review && today ? resolve(review, auto, today) : null), [review, auto, today]);

  // 🌟 أول مرة يكتمل فيها المقرر: احتفال (ويُسجَّل كي لا يتكرر)
  const allDone = !!R?.firstPassDone && !!review?.started;
  useEffect(() => {
    if (allDone && review && !review.cel) {
      setCelebrate(true);
      save({ ...review, cel: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allDone]);

  if (!exam || !today || !review || !R) return null;
  const left = daysBetween(today, exam);
  if (left < 0 || left > SHOW_DAYS_BEFORE) return null;

  /* ===== يوم الاختبار ===== */
  if (left === 0) {
    return (
      <div className="card mb-4 rounded-2xl p-4 text-center">
        <p className="text-2xl">🏁</p>
        <p className="mt-1 font-kufi text-base font-bold text-plum-800">اليوم اختباركِ</p>
        <p className="mt-1 text-sm text-plum-700">استعيني بالله واقرئي بهدوء وثقة. وفّقكِ الله وثبّت القرآن في صدركِ 🤍</p>
      </div>
    );
  }

  /* ===== قبل البدء ===== */
  if (!review.started) {
    return (
      <>
        <div className="card mb-4 rounded-2xl p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="font-kufi text-base font-bold text-plum-800">🏁 مراجعة الاختبار</span>
            <span className="rounded-full bg-cream px-2.5 py-0.5 font-kufi text-xs font-bold text-plum-700">⏳ باقي {dayText(left)}</span>
          </div>
          <p className="mt-2 text-sm leading-relaxed text-plum-700">
            رتّبي مراجعتكِ للاختبار كما يناسبكِ: مقرركِ، وحجم المقطع، ومقدار كل يوم. والبرنامج يدلّكِ كل مرة على الأنسب أن تراجعيه.
          </p>
          {R.scope && (
            <p className="mt-2 rounded-xl bg-plum-50 px-3 py-2 text-xs font-bold text-plum-700">
              مقرركِ: {rangeLabel(R.scope.from, R.scope.to)} · {facesOf(R.totalFaces)}
            </p>
          )}
          {R.scope ? (
            <>
              <PrimaryBtn
                className="mt-3"
                onClick={() =>
                  // المقترح يُثبَّت بتواريخه (ليعرف التذكير اليومي هدف كل يوم)
                  save({ ...review, started: true, dates: Object.fromEntries(reviewDates(today, exam).map((iso) => [iso, R.goalOf(iso)])) })
                }
              >
                ابدئي بالمقترح
              </PrimaryBtn>
              <button
                type="button"
                onClick={() => setSetupOpen(true)}
                className="mt-2 w-full rounded-xl border border-plum-200 bg-white py-2.5 font-kufi text-sm font-bold text-plum-700 transition active:scale-[0.98]"
              >
                أرتّبها بنفسي
              </button>
              <p className="mt-2 text-center text-[11px] text-silver-600">تستطيعين تعديل كل شيء لاحقاً من «عدّلي ترتيبي»</p>
            </>
          ) : (
            <PrimaryBtn className="mt-3" onClick={() => setSetupOpen(true)}>
              رتّبي مراجعتكِ
            </PrimaryBtn>
          )}
          <HelpLink onClick={() => setHelpOpen(true)} />
        </div>
        {setupOpen && (
          <SetupSheet review={review} auto={auto} today={today} exam={exam} onClose={() => setSetupOpen(false)} onSave={save} />
        )}
        {helpOpen && <HelpSheet onClose={() => setHelpOpen(false)} />}
      </>
    );
  }

  /* ===== البطاقة ===== */
  const mode = R.mode;
  const q = queue(R.sts, today);
  const next = q[0];
  const goal = R.goalOf(today);
  const doneN = Math.floor((review.log[today]?.n ?? 0) + 1e-6);
  const doneF = review.log[today]?.f ?? 0;
  const fc = forecast(R.goalOf, R.remaining, today, exam, Math.min(goal, doneN));
  const st7 = streak(review.log, today);
  const counts = {
    g: R.sts.filter((s) => s.state === "done" && s.rating === "g").length,
    y: R.sts.filter((s) => s.state === "done" && s.rating === "y").length,
    r: R.sts.filter((s) => s.state === "done" && s.rating === "r").length,
    rest: R.remaining,
  };
  const weak = counts.r + counts.y;

  let hint: { text: string; tone: "ok" | "warn" | "plain" };
  if (!R.segs.length) hint = { text: "حدّدي مقرركِ من «عدّلي ترتيبي» لتبدئي", tone: "warn" };
  else if (R.firstPassDone)
    hint = weak
      ? { text: `🌟 أتممتِ مقرركِ كاملاً! الآن المراجعة الثانية: ${segText(weak)} للتقوية`, tone: "ok" }
      : { text: "🌟 أتممتِ مقرركِ كاملاً وكله متقن، ما شاء الله! مرّي عليه مرة أخرى قبل الاختبار", tone: "ok" };
  else if (fc.finish)
    hint =
      fc.spare > 0
        ? { text: `✅ على ترتيبكِ تُتمّين مقرركِ ويبقى ${dayText(fc.spare)} للمراجعة الثانية`, tone: "ok" }
        : { text: "على ترتيبكِ تُتمّين مقرركِ قبل الاختبار بيوم، حاولي أن تتقدّمي قليلاً", tone: "plain" };
  else
    hint = {
      text: `⏱️ ترتيبكِ يتّسع لـ ${segText(Math.floor(fc.capacity))} من ${segText(R.remaining)} باقية. زيدي في أحد أيامكِ لتُتمّي مقرركِ`,
      tone: "warn",
    };
  const hintCls = hint.tone === "ok" ? "bg-emerald-50 text-emerald-800" : hint.tone === "warn" ? "bg-amber-50 text-amber-800" : "bg-cream text-plum-700";

  const todayLine =
    goal <= 0
      ? doneF > 0
        ? `اليوم راحة في ترتيبكِ، وراجعتِ ${facesOf(doneF)} زيادةً 🌟`
        : "اليوم راحة في ترتيبكِ"
      : doneN >= goal
        ? doneN > goal
          ? "أتممتِ هدف اليوم ✅ وزدتِ عليه 🌟"
          : "أتممتِ هدف اليوم ✅"
        : `هدف اليوم ${segText(goal)} · أتممتِ ${ar(doneN)}`;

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
    // مقطع رُوجع اليوم كاملاً: تغيير تقييم فقط، لا مراجعة جديدة
    const count = !(again && cur.last === today);
    save(markReviewed(review, mode, cur.seg, a, b, rating, today, count));
    setAct(null);
    setPraise(rating === "g" ? "ما شاء الله، ثبّتكِ الله 🌟" : rating === "y" ? "أحسنتِ، وسيعود لكِ لتقوّيه 💪" : "لا بأس، سيعود لكِ قريباً لتعيديه 🤍");
    window.setTimeout(() => setPraise(""), 3500);
  };

  const cols = R.segs.length > 60 ? "grid-cols-10" : R.segs.length > 30 ? "grid-cols-8" : "grid-cols-6";

  return (
    <>
      <div className="card mb-4 rounded-2xl p-4">
        <div className="flex items-center justify-between gap-2">
          <span className="font-kufi text-base font-bold text-plum-800">🏁 مراجعة الاختبار</span>
          <span className="rounded-full bg-cream px-2.5 py-0.5 font-kufi text-xs font-bold text-plum-700">⏳ باقي {dayText(left)}</span>
        </div>
        {R.scope && (
          <p className="mt-1 text-xs text-silver-600">
            مقرركِ: {rangeLabel(R.scope.from, R.scope.to)} · {facesOf(R.totalFaces)} · {segText(R.segs.length)}
          </p>
        )}

        {R.segs.length > 0 && (
          <>
            <div className="mt-3 flex items-end gap-2">
              <span className="font-kufi text-3xl font-bold leading-none text-plum-800">{ar(R.pct)}٪</span>
              <span className="pb-0.5 text-xs font-bold text-plum-700">
                راجعتِ {ar(Math.round(R.doneFaces * 4) / 4)} من {ar(Math.round(R.totalFaces * 4) / 4)} وجهاً
              </span>
            </div>
            <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-plum-50">
              <div className={`h-full rounded-full ${R.firstPassDone ? "bg-emerald-600" : "bg-plum-600"}`} style={{ width: `${R.pct}%` }} />
            </div>
            <p className="mt-2 text-center text-xs font-bold text-plum-700">{todayLine}</p>
          </>
        )}
        <p className={`mt-2 rounded-xl px-3 py-2 text-center text-xs font-bold leading-relaxed ${hintCls}`}>{hint.text}</p>
        {praise && <p className="mt-2 rounded-xl bg-plum-50 px-3 py-2 text-center text-xs font-bold text-plum-700">{praise}</p>}

        {/* الأنسب الآن */}
        {next ? (
          <div className="mt-3 rounded-2xl border border-plum-200 bg-plum-50 p-3">
            <p className="text-[11px] font-bold text-silver-600">
              {next.state === "part" ? "أكملي ما بدأتِه" : next.state === "new" ? "الأنسب أن تراجعيه الآن" : "المراجعة الثانية: الأضعف أولاً"}
            </p>
            <p className="mt-1 font-kufi text-sm font-bold leading-relaxed text-plum-800">
              📖 المقطع {ar(next.seg.i + 1)} · {remOf(next).label}
            </p>
            <p className="mt-0.5 text-xs text-plum-700">
              {facesOf(remOf(next).faces)} · {subOf(next)}
            </p>
            <PrimaryBtn className="mt-3" onClick={() => open(next.seg.i, "full")}>
              راجعتُه كاملاً ✓
            </PrimaryBtn>
            {remOf(next).faces > 0.5 && (
              <button
                type="button"
                onClick={() => open(next.seg.i, "part")}
                className="mt-2 w-full rounded-xl border border-plum-200 bg-white py-2.5 font-kufi text-sm font-bold text-plum-700 transition active:scale-[0.98]"
              >
                وقفتُ قبل نهايته
              </button>
            )}
            {onListen && (
              <button
                type="button"
                onClick={() => {
                  const sp = mushafSpan(remOf(next).a, next.seg.to, mode);
                  onListen(sp.from, sp.to);
                }}
                className="mt-2 w-full rounded-xl py-2 font-kufi text-sm font-bold text-plum-700 underline decoration-plum-200 underline-offset-4 transition active:scale-[0.98]"
              >
                🎧 افتحيه في مسمّعي
              </button>
            )}
          </div>
        ) : (
          R.segs.length > 0 && (
            <p className="mt-3 rounded-2xl bg-emerald-50 px-3 py-3 text-center text-sm font-bold text-emerald-800">
              🌟 راجعتِ كل مقاطعكِ اليوم. عودي غداً لمرور جديد
            </p>
          )
        )}

        {R.segs.length > 0 && (
          <button
            type="button"
            onClick={() => setCustomOpen(true)}
            className="mt-2 w-full rounded-xl border border-dashed border-plum-200 bg-white py-2.5 font-kufi text-sm font-bold text-plum-700 transition active:scale-[0.98]"
          >
            📝 راجعتُ مقطعاً من اختياري
          </button>
        )}
        {R.segs.length > 0 && (
          <button
            type="button"
            onClick={() => setQuizOpen(true)}
            className="mt-2 w-full rounded-xl border border-amber-200 bg-amber-50 py-2.5 font-kufi text-sm font-bold text-amber-800 transition active:scale-[0.98]"
          >
            🎲 اختبري نفسكِ
          </button>
        )}

        {/* الخريطة */}
        {R.segs.length > 0 && (
          <div className="mt-4">
            <p className="font-kufi text-sm font-bold text-plum-800">🗺️ خريطة مقرركِ</p>
            <div className={`mt-2 grid gap-1.5 ${cols}`}>
              {R.sts.map((s) => {
                const base = "flex aspect-square items-center justify-center rounded-lg border text-xs font-bold transition active:scale-95";
                if (s.state === "part") {
                  const p = Math.round((s.covered / s.total) * 100);
                  return (
                    <button
                      key={s.seg.i}
                      type="button"
                      onClick={() => open(s.seg.i, "pick")}
                      className={`${base} border-emerald-200 text-emerald-800`}
                      style={{ background: `linear-gradient(to left, var(--color-emerald-200) ${p}%, var(--color-cream) ${p}%)` }}
                      aria-label={`المقطع ${s.seg.i + 1} راجعتِ بعضه`}
                    >
                      {ar(s.seg.i + 1)}
                    </button>
                  );
                }
                return (
                  <button
                    key={s.seg.i}
                    type="button"
                    onClick={() => open(s.seg.i, "pick")}
                    className={`${base} ${s.state === "done" ? RATE_CLS[s.rating ?? "g"] : "border-dashed border-cream-dark bg-cream text-silver-500"}`}
                    aria-label={`المقطع ${s.seg.i + 1}`}
                  >
                    {ar(s.seg.i + 1)}
                  </button>
                );
              })}
            </div>
            <p className="mt-2 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11px] font-bold text-silver-600">
              <span>🟢 متقن {ar(counts.g)}</span>
              <span>🟡 متوسط {ar(counts.y)}</span>
              <span>🔴 إعادة {ar(counts.r)}</span>
              <span>⚪ باقي {ar(counts.rest)}</span>
            </p>
            <p className="mt-1 text-center text-[11px] text-silver-600">اضغطي أي مربع لتراجعيه ولو لم يكن دوره</p>
          </div>
        )}

        {st7 >= 2 && (
          <p className="mt-3 rounded-xl bg-plum-50 px-3 py-2 text-center text-xs font-bold text-plum-700">🔥 راجعتِ {dayText(st7)} متتالية</p>
        )}
        <button
          type="button"
          onClick={() => setSetupOpen(true)}
          className="mt-3 w-full rounded-xl border border-cream-dark bg-white py-2.5 font-kufi text-sm font-bold text-plum-700 transition active:scale-[0.98]"
        >
          ⚙️ عدّلي ترتيبي
        </button>
        <HelpLink onClick={() => setHelpOpen(true)} />
      </div>
      {helpOpen && <HelpSheet onClose={() => setHelpOpen(false)} />}
      <Sheet open={celebrate} onClose={() => setCelebrate(false)}>
        <div className="pb-2 text-center">
          <p className="text-6xl">🌟</p>
          <p className="mt-3 font-kufi text-2xl font-bold text-plum-800">أتممتِ مقرركِ كاملاً!</p>
          <p className="mt-2 text-sm leading-relaxed text-plum-700">
            ما شاء الله تبارك الله. راجعتِ {facesOf(Math.round(R.totalFaces * 4) / 4)} في {segText(R.segs.length)}.
          </p>
          <p className="mt-3 rounded-2xl bg-emerald-50 px-4 py-3 text-sm font-bold leading-relaxed text-emerald-800">
            {weak ? `بقي ${segText(weak)} للتقوية قبل الاختبار، وهو أول ما يظهر لكِ` : "وكله متقن! مرّي عليه مرة أخرى قبل الاختبار ليثبت"}
          </p>
          <p className="mt-3 text-sm text-plum-700">ثبّت الله القرآن في صدركِ 🤍</p>
          <PrimaryBtn className="mt-4" onClick={() => setCelebrate(false)}>
            الحمد لله
          </PrimaryBtn>
        </div>
      </Sheet>

      {/* مقطع من الخريطة / التقييم */}
      <Sheet open={!!cur} onClose={() => setAct(null)} title={cur ? `المقطع ${ar(cur.seg.i + 1)}` : ""}>
        {cur && act && (
          <div>
            <p className="font-kufi text-base font-bold leading-relaxed text-plum-800">📖 {rangeLabel(cur.seg.from, cur.seg.to)}</p>
            <p className="mt-1 text-sm text-plum-700">
              {facesOf(cur.seg.faces)} · {subOf(cur)}
            </p>
            {cur.state === "part" && (
              <p className="mt-2 rounded-xl bg-plum-50 px-3 py-2 text-xs font-bold text-plum-700">الباقي منه: {remOf(cur).label}</p>
            )}

            {act.kind === "pick" && (
              <div className="mt-4 grid gap-2">
                <PrimaryBtn onClick={() => setAct({ i: act.i, kind: "full" })}>
                  {cur.state === "done" ? (cur.last === today ? "غيّري تقييمه" : "راجعتُه مرة أخرى ✓") : "راجعتُه كاملاً ✓"}
                </PrimaryBtn>
                {cur.state !== "done" && remOf(cur).faces > 0.5 && (
                  <button
                    type="button"
                    onClick={() => open(act.i, "part")}
                    className="w-full rounded-xl border border-plum-200 bg-white py-2.5 font-kufi text-sm font-bold text-plum-700"
                  >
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
                    🎧 افتحيه في مسمّعي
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
                <div className="mt-2 grid grid-cols-3 gap-2">
                  {RATINGS.map((r) => (
                    <button
                      key={r.key}
                      type="button"
                      onClick={() => apply(r.key)}
                      className={`rounded-2xl border px-1 py-3 font-kufi text-sm font-bold transition active:scale-95 ${r.cls}`}
                    >
                      <span className="block text-lg">{r.icon}</span>
                      {r.label}
                    </button>
                  ))}
                </div>
                <p className="mt-3 text-center text-[11px] leading-relaxed text-silver-600">
                  تقييمكِ لكِ وحدكِ، ولا يؤثّر في درجاتكِ ولا نقاطكِ. الأضعف يعود لكِ أولاً لتقوّيه.
                </p>
              </div>
            )}
          </div>
        )}
      </Sheet>

      {setupOpen && <SetupSheet review={review} auto={auto} today={today} exam={exam} onClose={() => setSetupOpen(false)} onSave={save} />}
      {quizOpen && (
        <QuizSheet
          R={R}
          onClose={() => setQuizOpen(false)}
          onResult={(segI, res) => {
            const seg = R.segs[segI];
            if (seg && res !== "ok") save(downgrade(review, mode, seg, res === "no" ? "r" : "y"));
          }}
        />
      )}
      {customOpen && (
        <CustomSheet
          R={R}
          start={next ? remOf(next).a : R.scope?.from}
          onClose={() => setCustomOpen(false)}
          onPick={(x, y, rating) => {
            const nx = markCustom(review, R, x, y, rating, today);
            if (!nx) return;
            save(nx);
            setCustomOpen(false);
            setPraise(rating === "g" ? "ما شاء الله، ثبّتكِ الله 🌟" : rating === "y" ? "أحسنتِ، وسيعود لكِ لتقوّيه 💪" : "لا بأس، سيعود لكِ قريباً لتعيديه 🤍");
            window.setTimeout(() => setPraise(""), 3500);
          }}
        />
      )}
    </>
  );
}

/* ================== ❓ كيف أستعملها؟ ================== */
function HelpLink({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="mt-2 w-full py-1.5 text-center font-kufi text-xs font-bold text-silver-600 underline decoration-cream-dark underline-offset-4">
      ❓ كيف أستعملها؟
    </button>
  );
}
const HELP: { i: string; t: string; d: string }[] = [
  { i: "١", t: "ابدئي", d: "اضغطي «ابدئي بالمقترح»، أو «أرتّبها بنفسي» لتحدّدي مقرركِ وحجم المقطع ومقدار كل يوم." },
  { i: "٢", t: "راجعي المقطع الذي يظهر لكِ", d: "ثم اضغطي «راجعتُه كاملاً». وإن لم تكمليه فاضغطي «وقفتُ قبل نهايته»." },
  { i: "٣", t: "قيّمي حفظكِ", d: "🟢 متقن · 🟡 متوسط · 🔴 يحتاج إعادة. والأضعف يعود لكِ أولاً لتقوّيه." },
  { i: "٤", t: "راجعتِ شيئاً آخر؟", d: "اضغطي «راجعتُ مقطعاً من اختياري» وحدّديه، أو اضغطي مربعه في الخريطة." },
  { i: "٥", t: "اختبري نفسكِ", d: "تظهر لكِ آية من مقرركِ، فأكمليها من حفظكِ ثم اكشفي التكملة." },
  { i: "٦", t: "أخطأتِ في الضغط؟", d: "اضغطي مربع المقطع في الخريطة ثم «لم أراجعه، أرجعيه»." },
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
function QuizSheet({
  R,
  onClose,
  onResult,
}: {
  R: Resolved;
  onClose: () => void;
  onResult: (seg: number, res: "ok" | "mid" | "no") => void;
}) {
  const [q, setQ] = useState<{ pick: QuizPick; ayahs: WardAyah[] } | null>(null);
  const [err, setErr] = useState(false);
  const [busy, setBusy] = useState(true);
  const [shown, setShown] = useState(false);
  const [tally, setTally] = useState({ ok: 0, total: 0 });
  const turn = useRef(0);

  const load = () => {
    const pick = pickQuestion(R);
    const mine = ++turn.current;
    setShown(false);
    setErr(false);
    if (!pick) {
      setQ(null);
      setBusy(false);
      return;
    }
    setBusy(true);
    fetchWardAyahs(pick.pos, { surah: pick.pos.surah, ayah: pick.until })
      .then((ayahs) => {
        if (mine !== turn.current) return;
        if (ayahs.length < 2) throw new Error("short");
        setQ({ pick, ayahs });
        setBusy(false);
      })
      .catch(() => {
        if (mine !== turn.current) return;
        setErr(true);
        setBusy(false);
      });
  };
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const answer = (res: "ok" | "mid" | "no") => {
    if (!q) return;
    setTally((t) => ({ ok: t.ok + (res === "ok" ? 1 : 0), total: t.total + 1 }));
    onResult(q.pick.seg, res);
    load();
  };

  return (
    <Sheet open onClose={onClose} title="🎲 اختبري نفسكِ">
      {tally.total > 0 && (
        <p className="mb-3 rounded-xl bg-plum-50 px-3 py-2 text-center text-xs font-bold text-plum-700">
          أجبتِ {ar(tally.total)} · الصحيح منها {ar(tally.ok)}
        </p>
      )}
      {busy ? (
        <p className="py-10 text-center text-sm font-bold text-silver-600">جارٍ تجهيز السؤال…</p>
      ) : err ? (
        <div className="py-6 text-center">
          <p className="text-sm font-bold text-amber-800">تعذّر تحميل الآيات. تأكدي من اتصالكِ بالإنترنت.</p>
          <PrimaryBtn className="mt-3" onClick={load}>
            حاولي مرة أخرى
          </PrimaryBtn>
        </div>
      ) : !q ? (
        <p className="py-8 text-center text-sm font-bold text-silver-600">لا يوجد في مقرركِ ما يكفي لسؤال.</p>
      ) : (
        <div>
          <p className="text-center text-xs font-bold text-silver-600">
            سورة {surahName(q.pick.pos.surah)} · أكملي من قوله تعالى
          </p>
          <p className="mt-2 rounded-2xl bg-cream px-4 py-4 text-center font-body text-2xl font-medium leading-[2.2] text-ink" dir="rtl">
            {q.ayahs[0].text} <span className="mx-1 inline-flex h-7 min-w-7 items-center justify-center rounded-full border border-plum-200 bg-white px-1 align-middle font-kufi text-xs font-bold text-plum-700">{ar(q.ayahs[0].ayah)}</span>
          </p>
          {!shown ? (
            <>
              <p className="mt-3 text-center text-xs leading-relaxed text-plum-700">سمّعي ما بعدها من حفظكِ، ثم اكشفي التكملة وقارني.</p>
              <PrimaryBtn className="mt-3" onClick={() => setShown(true)}>
                اكشفي التكملة
              </PrimaryBtn>
              <button type="button" onClick={load} className="mt-2 w-full rounded-xl py-2 font-kufi text-sm font-bold text-silver-600">
                سؤال آخر
              </button>
            </>
          ) : (
            <>
              <p className="mt-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-4 font-body text-xl font-medium leading-[2.2] text-ink" dir="rtl">
                {q.ayahs.slice(1).map((a) => (
                  <span key={a.ayah}>
                    {a.text} <span className="mx-1 inline-flex h-7 min-w-7 items-center justify-center rounded-full border border-plum-200 bg-white px-1 align-middle font-kufi text-xs font-bold text-plum-700">{ar(a.ayah)}</span>{" "}
                  </span>
                ))}
              </p>
              <p className="mt-4 text-center font-kufi text-sm font-bold text-plum-800">كيف كانت تكملتكِ؟</p>
              <div className="mt-2 grid grid-cols-3 gap-2">
                <button type="button" onClick={() => answer("ok")} className="rounded-2xl border border-emerald-200 bg-emerald-50 px-1 py-3 font-kufi text-sm font-bold text-emerald-800 active:scale-95">
                  <span className="block text-lg">✅</span>أكملتُها
                </button>
                <button type="button" onClick={() => answer("mid")} className="rounded-2xl border border-amber-200 bg-amber-50 px-1 py-3 font-kufi text-sm font-bold text-amber-800 active:scale-95">
                  <span className="block text-lg">🟡</span>تعثّرتُ
                </button>
                <button type="button" onClick={() => answer("no")} className="rounded-2xl border border-red-200 bg-red-50 px-1 py-3 font-kufi text-sm font-bold text-red-800 active:scale-95">
                  <span className="block text-lg">🔴</span>لم أتذكّر
                </button>
              </div>
              <p className="mt-3 text-center text-[11px] leading-relaxed text-silver-600">
                إن تعثّرتِ أو لم تتذكّري، يعود مقطعها لكِ في مراجعتكِ لتقوّيه. ولا يؤثّر ذلك في درجاتكِ ولا نقاطكِ.
              </p>
            </>
          )}
        </div>
      )}
    </Sheet>
  );
}

/* ================== 📝 مقطع من اختياري ================== */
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
    <Sheet open onClose={onClose} title="مقطع من اختياري">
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
  exam,
  onClose,
  onSave,
}: {
  review: ReviewState;
  auto: ReviewScope | null;
  today: string;
  exam: string;
  onClose: () => void;
  onSave: (st: ReviewState) => void;
}) {
  const init = validScope(review.scope) ? review.scope : auto;
  const [fs, setFs] = useState(init?.from.surah ?? 0);
  const [fa, setFa] = useState(init?.from.ayah ?? 1);
  const [ts, setTs] = useState(init?.to.surah ?? 0);
  const [ta, setTa] = useState(init?.to.ayah ?? 1);
  const [size, setSize] = useState<SizeKey | null>(review.size ?? null);
  const list = useMemo(() => reviewDates(today, exam), [today, exam]);
  // مقدار كل يوم بتاريخه — null = المقترح
  const [vals, setVals] = useState<Record<string, number> | null>(() => {
    const hasDates = !!review.dates && Object.keys(review.dates).length > 0;
    const wk = Array.isArray(review.days) && review.days.length === 7 && review.days.some((x) => x > 0) ? review.days : null;
    if (!hasDates && !wk) return null;
    const m: Record<string, number> = {};
    for (const iso of reviewDates(today, exam)) {
      const v = review.dates?.[iso];
      m[iso] = typeof v === "number" ? v : wk ? (wk[weekdayOf(iso)] ?? 0) : -1;
    }
    return m;
  });

  const scope: ReviewScope | null = useMemo(() => {
    const sc = { from: { surah: fs, ayah: fa }, to: { surah: ts, ayah: ta } };
    return validScope(sc) ? sc : null;
  }, [fs, fa, ts, ta]);
  const faces = scope ? scopeFaces(scope) : 0;
  const suggested = autoSize(faces);
  const counts = useMemo(() => {
    const m = {} as Record<SizeKey, number>;
    for (const z of SIZES) m[z.key] = scope ? buildSegments(scope, z.key).length : 0;
    return m;
  }, [scope]);
  const chosen: SizeKey = size && counts[size] <= MAX_SEGMENTS ? size : suggested;
  const segs = useMemo(() => (scope ? buildSegments(scope, chosen) : []), [scope, chosen]);
  const sugDays = useMemo(() => autoDays(segs.length, today, exam), [segs.length, today, exam]);
  const eff = useMemo(() => {
    const m: Record<string, number> = {};
    for (const iso of list) {
      const v = vals?.[iso];
      m[iso] = typeof v === "number" && v >= 0 ? v : (sugDays[weekdayOf(iso)] ?? 0);
    }
    return m;
  }, [list, vals, sugDays]);
  const goalOf = (iso: string) => eff[iso] ?? 0;
  const remaining = useMemo(() => {
    if (!scope) return 0;
    const mode = scopeMode(scope);
    const done = review.m && review.m !== mode ? [] : review.done;
    return segs.filter((s) => segStatus(s, done, mode).state !== "done").length;
  }, [scope, segs, review.done, review.m]);
  const doneToday = Math.floor((review.log[today]?.n ?? 0) + 1e-6);
  const fc = forecast(goalOf, remaining, today, exam, Math.min(goalOf(today), doneToday));
  const avg = segs.length ? faces / segs.length : 0;

  const setDay = (iso: string, delta: number) => {
    setVals((prev) => {
      const cur = prev?.[iso];
      const base = typeof cur === "number" && cur >= 0 ? cur : (sugDays[weekdayOf(iso)] ?? 0);
      return { ...(prev ?? {}), [iso]: Math.max(0, Math.min(40, base + delta)) };
    });
  };
  const isAuto =
    !!auto && !!scope && auto.from.surah === scope.from.surah && auto.from.ayah === scope.from.ayah && auto.to.surah === scope.to.surah && auto.to.ayah === scope.to.ayah;
  const ok = !!scope && segs.length > 0 && list.some((iso) => goalOf(iso) > 0);

  const submit = () => {
    if (!scope || !ok) return;
    const mode = scopeMode(scope);
    const flip = !!review.m && review.m !== mode;
    onSave({
      ...review,
      started: true,
      scope: isAuto ? undefined : scope,
      size: chosen,
      dates: eff,
      days: undefined,
      m: mode,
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
      {/* ١) المقرر */}
      <div className="rounded-2xl border border-cream-dark p-3">
        <p className="font-kufi text-sm font-bold text-plum-800">📖 مقرركِ</p>
        <p className="mt-1 text-[11px] text-silver-600">من حيث بدأتِ حفظكِ إلى آخر ما سمّعتِه. عدّليه إن لم يكن صحيحاً.</p>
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
          {scope ? `${rangeLabel(scope.from, scope.to)} · ${facesOf(faces)}` : "اختاري البداية والنهاية (النهاية بعد البداية في السورة نفسها)"}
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

      {/* ٢) حجم المقطع */}
      <div className="mt-3 rounded-2xl border border-cream-dark p-3">
        <p className="font-kufi text-sm font-bold text-plum-800">✂️ حجم المقطع</p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {SIZES.map((z) => {
            const off = !scope || counts[z.key] > MAX_SEGMENTS;
            const on = chosen === z.key;
            return (
              <button
                key={z.key}
                type="button"
                disabled={off}
                onClick={() => setSize(z.key)}
                className={`rounded-full border px-3 py-1.5 font-kufi text-xs font-bold transition disabled:opacity-35 ${
                  on ? "border-plum-600 bg-plum-600 text-white" : "border-plum-200 bg-white text-plum-700"
                }`}
              >
                {z.label}
                {scope && z.key === suggested && (
                  <span className={`mr-1.5 rounded-full px-1.5 py-0.5 text-[9px] ${on ? "bg-white/25 text-white" : "bg-cream text-plum-700"}`}>مقترح لكِ</span>
                )}
              </button>
            );
          })}
        </div>
        {scope && (
          <p className="mt-2 text-xs font-bold text-plum-700">
            مقرركِ يصير {segText(segs.length)}، كل مقطع نحو {facesOf(Math.round(avg * 2) / 2)}
          </p>
        )}
      </div>

      {/* ٣) الأيام */}
      <div className="mt-3 rounded-2xl border border-cream-dark p-3">
        <div className="flex items-center justify-between gap-2">
          <p className="font-kufi text-sm font-bold text-plum-800">🗓️ أيامكِ ومقدار كل يوم</p>
          {vals && (
            <button type="button" onClick={() => setVals(null)} className="rounded-full bg-cream px-2.5 py-1 text-[11px] font-bold text-plum-700">
              ↺ المقترح
            </button>
          )}
        </div>
        <p className="mt-1 text-[11px] text-silver-600">من اليوم إلى ما قبل الاختبار. اجعلي لكل يوم ما يناسبه: يوماً ثقيلاً ويوماً خفيفاً، وصفراً ليوم الراحة.</p>
        <div className="mt-2 divide-y divide-cream">
          {list.map((iso) => {
            const v = goalOf(iso);
            return (
              <div key={iso} className="flex items-center justify-between gap-2 py-1.5">
                <span className={`text-sm font-bold ${v > 0 ? "text-plum-800" : "text-silver-500"}`}>
                  {dateLabel(iso)}
                  {iso === today && <span className="mr-1.5 rounded-full bg-plum-50 px-1.5 py-0.5 text-[10px] text-plum-700">اليوم</span>}
                </span>
                <span className="flex shrink-0 items-center gap-1.5">
                  <StepBtn onClick={() => setDay(iso, -1)} disabled={v <= 0}>
                    −
                  </StepBtn>
                  <span className={`min-w-20 text-center font-kufi text-sm font-bold ${v > 0 ? "text-plum-800" : "text-silver-500"}`}>
                    {v > 0 ? segText(v) : "راحة"}
                  </span>
                  <StepBtn onClick={() => setDay(iso, 1)}>+</StepBtn>
                </span>
              </div>
            );
          })}
        </div>
        {scope && (
          <p
            className={`mt-2 rounded-xl px-3 py-2 text-center text-xs font-bold leading-relaxed ${
              remaining === 0 || fc.finish ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800"
            }`}
          >
            {remaining === 0
              ? "🌟 راجعتِ مقرركِ كاملاً، وهذا ترتيب مراجعتكِ الثانية"
              : fc.finish
                ? fc.spare > 0
                  ? `✅ بهذا الترتيب تُتمّين مقرركِ ويبقى ${dayText(fc.spare)} قبل الاختبار للمراجعة الثانية`
                  : "✅ بهذا الترتيب تُتمّين مقرركِ قبل الاختبار بيوم"
                : `⏱️ بهذا الترتيب تراجعين ${segText(Math.floor(fc.capacity))} من ${segText(remaining)}. زيدي يوماً أو مقطعاً لتُتمّي مقرركِ`}
          </p>
        )}
      </div>

      <PrimaryBtn className="mt-4" onClick={submit}>
        {review.started ? "حفظ الترتيب" : "ابدئي"}
      </PrimaryBtn>
      {!ok && <p className="mt-2 text-center text-xs font-bold text-amber-800">حدّدي المقرر ويوماً واحداً على الأقل</p>}
      <p className="mt-2 text-center text-[11px] leading-relaxed text-silver-600">
        هذا الترتيب لمراجعتكِ أنتِ فقط، ولا يغيّر سجلّ تسميعكِ ولا خطتكِ. وتعدّلينه متى شئتِ دون أن يضيع ما راجعتِه.
      </p>
    </Sheet>
  );
}
