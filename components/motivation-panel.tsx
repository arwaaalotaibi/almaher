"use client";

import { useEffect, useState } from "react";
import { computeProgress, juzLabel } from "@/lib/progress";
import {
  byFaces,
  facesAcc,
  facesLabel,
  facesPlain,
  meetingsLabel,
} from "@/lib/arabic";
import {
  buildSchedule,
  starAllowed,
  termMilestones,
  useApp,
  type Halaqa,
  type Student,
} from "@/lib/store";
import { TermTrack } from "./term-track";
import { ladderPos, SurahLadder, surahCountLabel, useSeen } from "./surah-ladder";

const ar = (n: number) => n.toLocaleString("ar-EG");

/** ملخّص تقدّم مصغّر للإدارة/المعلّمة داخل بيانات الطالبة */
export function ProgressSummary({
  student,
  halaqa,
}: {
  student: Student;
  halaqa?: Halaqa;
}) {
  const { recitations } = useApp();
  const p = computeProgress(student, recitations, halaqa);

  if (!p.hasData) {
    return (
      <p className="rounded-xl bg-cream/60 px-3 py-3 text-center text-xs text-silver-600">
        لم يُسجَّل لها تسميع بعد
      </p>
    );
  }

  return (
    <div className="grid gap-2">
      <div className="rounded-xl bg-plum-50 px-3 py-2.5">
        <div className="flex items-center justify-between">
          <span className="text-sm font-bold text-plum-800">
            {juzLabel(p.juz)}
          </span>
          <span className="text-sm font-bold text-plum-700">
            {ar(p.juzPct)}٪
          </span>
        </div>
        <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-white">
          <div
            className="h-full rounded-full bg-plum-600"
            style={{ width: `${p.juzPct}%` }}
          />
        </div>
        <p className="mt-1.5 text-[11px] font-bold text-silver-600">
          {p.desc
            ? `من الناس نزولاً · قطعت ${ar(p.pagesReached)} من ${ar(604)} صفحة`
            : `صفحة ${ar(p.currentPage)} من ${ar(604)}`}{" "}
          · المصحف {ar(p.mushafPct)}٪
        </p>
      </div>

      {p.expectedPage > 0 && (
        <div
          className={`rounded-xl px-3 py-2 text-xs font-bold ${
            p.aheadPages >= 0
              ? "bg-emerald-50 text-emerald-700"
              : "bg-amber-50 text-amber-700"
          }`}
        >
          {p.aheadPages > 0
            ? `🌟 الحفظ متقدّم ${byFaces(p.aheadPages)} عن الخطة`
            : p.aheadPages === 0
              ? "✅ الحفظ على الخطة تماماً"
              : `الحفظ متأخّر ${byFaces(-p.aheadPages)}`}
        </div>
      )}

      {p.hasMurPlan && (
        <div
          className={`rounded-xl px-3 py-2 text-xs font-bold ${
            p.aheadMurPages >= 0
              ? "bg-emerald-50 text-emerald-700"
              : "bg-amber-50 text-amber-700"
          }`}
        >
          {p.aheadMurPages > 0
            ? `🌟 المراجعة متقدّمة ${byFaces(p.aheadMurPages)} عن الخطة`
            : p.aheadMurPages === 0
              ? "✅ المراجعة على الخطة تماماً"
              : `المراجعة متأخّرة ${byFaces(-p.aheadMurPages)}`}
        </div>
      )}

      <div className="grid grid-cols-3 gap-2 text-center">
        {[
          { l: "🔥 سلسلة", v: meetingsLabel(p.streak) },
          { l: "🏅 أفضل", v: facesLabel(p.personalBest) },
          { l: "🎖️ أجزاء", v: ar(p.completedJuz) },
        ].map((x) => (
          <div key={x.l} className="rounded-xl bg-cream px-1 py-2">
            <p className="text-[11px] font-bold text-plum-800">{x.v}</p>
            <p className="text-[10px] text-silver-600">{x.l}</p>
          </div>
        ))}
      </div>

      <p
        className={`rounded-xl px-3 py-2 text-[11px] font-bold ${
          p.nearJuzEnd ? "bg-plum-100 text-plum-800" : "bg-cream/60 text-plum-700"
        }`}
      >
        {p.pagesToJuzEnd === 0
          ? `🎉 أتمّت ${juzLabel(p.juz)}`
          : p.nearJuzEnd
            ? `على وشك ختم ${juzLabel(p.juz)} — باقي ${facesPlain(
                p.pagesToJuzEnd
              )} فقط!`
            : `باقي ${facesPlain(p.pagesToJuzEnd)} لإتمام ${juzLabel(p.juz)}`}
        {p.termSessionsLeft > 0
          ? ` · ${meetingsLabel(p.termSessionsLeft)} على نهاية الفصل`
          : ""}
        {p.termPlan
          ? ` · أُنجز ${p.termPlan.pct.toLocaleString("ar-EG")}٪ من خطة الفصل`
          : ""}
      </p>
    </div>
  );
}

/** بطاقة «سباق خطة الفصل»: نسبة إنجاز الخطة كاملة + وصفة كل لقاء متبقٍّ */
function TermRaceCard({
  tp,
}: {
  tp: NonNullable<ReturnType<typeof computeProgress>["termPlan"]>;
}) {
  if (tp.status === "done") {
    return (
      <div className="rounded-2xl p-5 text-center text-white" style={{ background: "linear-gradient(140deg,#3b2531,#7d5a6c)" }}>
        <p className="font-kufi text-lg font-bold text-[#e6cf9a]">أتممتِ خطة الفصل كاملة!</p>
        <p className="mt-1 text-sm text-white/90">ما شاء الله تبارك الله، حفظاً ومراجعةً أنجزتِها كلها</p>
      </div>
    );
  }

  const recipe: string[] = [];
  if (tp.remHifz > 0) recipe.push(`${facesPlain(tp.needHifz)} حفظاً`);
  if (tp.remMur > 0) recipe.push(`${facesPlain(tp.needMur)} مراجعةً`);

  return (
    <div className="card rounded-2xl px-4 py-3.5">
      <div className="h-2.5 overflow-hidden rounded-full bg-gold/15">
        <div className="rj-grow h-full rounded-full bg-gold" style={{ width: `${Math.max(3, tp.pct)}%` }} />
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <span className="rounded-full bg-gold/15 px-3 py-1 text-xs font-bold text-plum-700">
          حفظ: {tp.remHifz > 0 ? `باقي ${facesPlain(tp.remHifz)}` : "اكتمل"}
        </span>
        <span className="rounded-full bg-gold/15 px-3 py-1 text-xs font-bold text-plum-700">
          مراجعة: {tp.remMur > 0 ? `باقي ${facesPlain(tp.remMur)}` : "اكتمل"}
        </span>
      </div>
      {tp.status === "ended" ? (
        <p className="mt-3 text-sm font-bold leading-relaxed text-plum-700">
          انتهى الفصل، أنجزتِ {tp.pct.toLocaleString("ar-EG")}٪ من الخطة، وكل وجه حفظتِه باقٍ لكِ بإذن الله
        </p>
      ) : tp.status === "onTrack" ? (
        <p className="mt-3 text-sm font-bold leading-relaxed text-plum-700">
          أنتِ على المسار، واصلي بوتيرتكِ وستُتمّين الخطة كاملة بنهاية الفصل
        </p>
      ) : (
        <div className="mt-3">
          <p className="text-sm font-bold leading-relaxed text-plum-800">
            لإتمام الخطة كاملة: {recipe.join(" و")}{" "}
            {tp.meetingsLeft === 1
              ? "في اللقاء الأخير"
              : tp.meetingsLeft === 2
                ? "في كلٍّ من اللقاءين الباقيين"
                : `في كل لقاء من اللقاءات الباقية (${tp.meetingsLeft.toLocaleString("ar-EG")})`}
          </p>
          {tp.extraHifz > 0 && tp.extraHifz <= 3 && (
            <p className="mt-1 text-xs leading-relaxed text-silver-600">
              بزيادة {facesLabel(tp.extraHifz)} فقط عن وتيرتكِ في الحفظ تُغلقين الخطة
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/** رقم يعدّ من الصفر إلى قيمته عند فتح الشاشة (ثابت لمن فعّلت «تقليل الحركة») */
function CountUp({ to }: { to: number }) {
  const [v, setV] = useState(0);
  useEffect(() => {
    if (to <= 0 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setV(to);
      return;
    }
    let raf = 0;
    const t0 = performance.now();
    const dur = Math.min(1400, 600 + to * 40);
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / dur);
      setV(Math.round(to * (1 - Math.pow(1 - k, 3))));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [to]);
  return <>{ar(v)}</>;
}

/** لوحة «رحلتي مع القرآن» — تقدّم الطالبة وتحفيزها بتنافس مع نفسها */
export function MotivationPanel({
  student,
  halaqa,
}: {
  student: Student;
  halaqa?: Halaqa;
}) {
  const { recitations, settings } = useApp();
  const dots = useSeen<HTMLDivElement>();
  const p = computeProgress(student, recitations, halaqa);

  // مسار الفصل: نقاط اللقاءات + المحطتان الذهبيتان (السرد والاختبار)
  const schedule = halaqa ? buildSchedule(halaqa, student.plan) : null;
  const passed = schedule ? schedule.length - p.termSessionsLeft : 0;
  const track = (
    <TermTrack
      schedule={schedule}
      passed={passed}
      milestones={termMilestones(halaqa)}
    />
  );

  if (!p.hasData) {
    return (
      <div className="card mb-4 overflow-hidden rounded-2xl">
        <div className="p-5 text-center">
          <p className="text-2xl">🌱</p>
          <p className="mt-1 font-kufi text-sm font-bold text-plum-800">
            {settings.studentRecite
              ? "ابدئي بتسجيل تسميعكِ"
              : "لم يُسجَّل لكِ تسميع بعد"}
          </p>
          <p className="mt-1 text-xs text-silver-600">
            {settings.studentRecite
              ? "فور أول تسجيل تظهر لكِ رحلتكِ وتقدّمكِ"
              : "بعد أول لقاء تُسجّله معلّمتكِ تظهر لكِ رحلتكِ وتقدّمكِ"}
          </p>
        </div>
        {track}
      </div>
    );
  }

  const jl = juzLabel(p.juz);
  const firstName = student.name.split(" ")[0];
  // ⭐ النجوم تُحسب لكل فصل وحده: من بداية فصل الحلقة (ومن اللقاء الرابع كما في لوحة الماهرات)
  const termStart = halaqa?.termStart ?? "";
  const stars = recitations.filter(
    (r) => r.studentId === student.id && r.star && r.attended && (!termStart || r.date >= termStart) && starAllowed(halaqa, r.date)
  ).length;

  // انتهى الفصل (لا لقاء قادم): لا نذكر للطالبة كم تأخّرت، لا في الحفظ ولا في المراجعة
  const termOver = !!schedule && p.termSessionsLeft === 0;

  // 💬 رسالة اليوم: أهم ما تحتاج سماعه الآن (رسالة واحدة واضحة)
  const msg: { title: string; body: string } =
    p.pagesToJuzEnd === 0
      ? { title: `أتممتِ ${jl}!`, body: "ما شاء الله تبارك الله، انطلقي للجزء التالي بإذن الله" }
      : p.nearJuzEnd
        ? {
            title: `على وشك ختم ${jl}!`,
            body: `باقي ${facesPlain(p.pagesToJuzEnd)} فقط${p.sessionsToJuzEnd <= 1 ? "، أنجزيها في اللقاء القادم!" : `، بينكِ وبين الختم ${meetingsLabel(p.sessionsToJuzEnd)}`}`,
          }
        : p.expectedPage > 0 && p.aheadPages > 0
          ? { title: `متقدّمة ${byFaces(p.aheadPages)} عن خطتكِ!`, body: `أحسنتِ يا ${firstName}، باقي ${facesPlain(p.pagesToJuzEnd)} لإتمام ${jl}` }
          : p.expectedPage > 0 && p.aheadPages < 0 && !termOver
            ? {
                title: `أضيفي ${facesAcc(-p.aheadPages)} وتعودين للمقدّمة`,
                body: p.sessionsToJuzEndBoost < p.sessionsToJuzEnd ? `ولو زدتِ وجهين كل لقاء تختمين ${jl} في ${meetingsLabel(p.sessionsToJuzEndBoost)}` : `باقي ${facesPlain(p.pagesToJuzEnd)} لإتمام ${jl}`,
              }
            : termOver
              ? { title: "بارك الله في سعيكِ هذا الفصل", body: `باقي ${facesPlain(p.pagesToJuzEnd)} لإتمام ${jl}، وكل وجه حفظتِه باقٍ لكِ بإذن الله` }
              : {
                title: "أنتِ على الخطة تماماً، واصلي!",
                body: `باقي ${facesPlain(p.pagesToJuzEnd)} لإتمام ${jl}، يكفيكِ ${meetingsLabel(p.sessionsToJuzEnd)}`,
              };

  // 🕌 القوس: ما أتمّته من الأجزاء رقماً واحداً كبيراً (في اتجاه حفظها)
  const j = Math.min(Math.max(1, p.juz), 30);
  const doneJuz = Math.min(30, (p.desc ? 30 - j : j - 1) + (p.pagesToJuzEnd === 0 ? 1 : 0));
  const juzWord = doneJuz <= 10 ? "أجزاء" : "جزءاً";
  const lpos = ladderPos(p.nextHifzFrom, p.desc);
  const surahsDone = Math.min(lpos.curK, 114);

  const heading = (title: string, side?: string) => (
    <h2 className="mb-2 mt-4 flex items-center gap-2 px-1 font-kufi text-[13px] font-bold text-plum-700">
      <span className="h-1.5 w-1.5 rotate-45 bg-gold" />
      {title}
      <span className="h-px flex-1 bg-gold/35" />
      {side && <span className="text-[11px] font-bold text-gold">{side}</span>}
    </h2>
  );

  return (
    <div className="mb-4">
      {/* ① القوس: كم حفظتِ وأين أنتِ الآن */}
      <div className="rj-arch card mx-auto w-[88%] max-w-sm rounded-b-3xl rounded-t-[140px] px-6 pb-4 pt-9 text-center">
        {doneJuz > 0 ? (
          <>
            <p className="font-kufi text-6xl font-bold leading-none text-plum-800"><CountUp to={doneJuz} /></p>
            <p className="mt-1.5 font-kufi text-base font-bold text-gold">{doneJuz === 1 ? "جزء أتممتِه" : doneJuz === 2 ? "جزءان أتممتِهما" : `${juzWord} أتممتِها`}</p>
          </>
        ) : (
          <>
            <p className="font-kufi text-6xl font-bold leading-none text-plum-800"><CountUp to={p.juzPct} />٪</p>
            <p className="mt-1.5 font-kufi text-base font-bold text-gold">من {jl}</p>
          </>
        )}
        <p className="mt-2 text-[13px] font-bold text-plum-700">
          {doneJuz > 0 ? `أنتِ الآن في ${jl}، قطعتِ منه ${ar(p.juzPct)}٪` : `بداية رحلتكِ يا ${firstName}`}
        </p>
        <span className="my-2 flex items-center justify-center gap-2 text-[10px] text-gold">
          <i className="h-px w-14 bg-gold/40" />
          ✦
          <i className="h-px w-14 bg-gold/40" />
        </span>
        <p className="text-[11px] text-silver-600">
          {surahsDone > 0 ? `${surahCountLabel(surahsDone)} · ` : ""}
          {p.desc ? `${ar(p.pagesReached)} صفحة` : `صفحة ${ar(p.currentPage)}`} من ٦٠٤
        </p>
      </div>

      {/* ② رسالة اليوم */}
      <div className="card mt-3 rounded-2xl px-4 py-3 text-center">
        <p className="font-kufi text-sm font-bold leading-snug text-plum-800">{msg.title}</p>
        <p className="mt-1 text-xs leading-relaxed text-silver-600">{msg.body}</p>
        {((p.hasMurPlan && !(termOver && p.aheadMurPages < 0)) || p.termSessionsLeft > 0) && (
          <div className="mt-2 flex flex-wrap justify-center gap-1.5">
            {p.hasMurPlan && !(termOver && p.aheadMurPages < 0) && (
              <span className="rounded-full bg-gold/15 px-2.5 py-0.5 text-[11px] font-bold text-plum-700">
                المراجعة:{" "}
                {p.aheadMurPages > 0 ? `متقدّمة ${byFaces(p.aheadMurPages)}` : p.aheadMurPages === 0 ? "على الخطة" : `متأخّرة ${byFaces(-p.aheadMurPages)}`}
              </span>
            )}
            {p.termSessionsLeft > 0 && (
              <span className="rounded-full bg-gold/15 px-2.5 py-0.5 text-[11px] font-bold text-plum-700">باقي {meetingsLabel(p.termSessionsLeft)}</span>
            )}
          </div>
        )}
      </div>

      {/* ③ خريطة الأجزاء: ثلاثون دائرة في اتجاه حفظها */}
      {heading("خريطة الأجزاء", `${ar(doneJuz)} من ٣٠`)}
      <div className="card rounded-2xl px-3 py-3">
        <div ref={dots.ref} className="grid grid-cols-10 gap-1.5">
          {Array.from({ length: 30 }, (_, i) => {
            const n = p.desc ? 30 - i : i + 1;
            const done = i < doneJuz;
            const cur = !done && n === j;
            const goal = !done && !cur && n === p.termGoalJuz;
            return (
              <span
                key={n}
                title={juzLabel(n)}
                className={`flex aspect-square items-center justify-center rounded-full border text-[9px] font-bold ${
                  done ? "rj-dot border-gold bg-gold text-white" : cur ? "rj-dot rj-juz-cur border-gold text-plum-800" : goal ? "border-plum-600 text-plum-700" : "border-cream-dark text-silver-500"
                }`}
                style={
                  done || cur
                    ? {
                        // تضيء بالترتيب، وجزؤها الحالي آخرها
                        animationPlayState: dots.play,
                        animationDelay: `${0.25 + i * Math.min(0.07, 1.4 / Math.max(1, doneJuz))}s`,
                        ...(cur ? { ["--rj-p" as string]: `${Math.max(8, p.juzPct)}%` } : {}),
                      }
                    : undefined
                }
              >
                {ar(n)}
              </span>
            );
          })}
        </div>
        <p className="mt-2.5 text-center text-[11px] text-silver-600">
          الذهبي ما أتممتِه، والمحاط بالذهب جزؤكِ الآن{p.termGoalJuz > 0 && p.termGoalJuz !== j ? "، والمحاط بالبرقوقي هدف الفصل" : ""}
        </p>
      </div>

      {/* ④ سُلّم حفظي + مسار الفصل */}
      {heading("سُلّم حفظي", surahsDone > 0 ? surahCountLabel(surahsDone) : undefined)}
      <div className="card overflow-hidden rounded-3xl">
        <SurahLadder pos={lpos} goalSurah={p.termGoalSurah} studentId={student.id} />
        {track}
      </div>

      {/* ⑤ خطة الفصل */}
      {p.termPlan && (
        <>
          {heading("خطة الفصل", p.termPlan.status === "done" ? undefined : `${ar(p.termPlan.pct)}٪`)}
          <TermRaceCard tp={p.termPlan} />
        </>
      )}

      {/* ⑥ أرقامي */}
      {heading("أرقامي")}
      <div className="grid grid-cols-3 gap-2">
        {[
          { v: ar(p.streak), l: "لقاءات متتالية" },
          { v: ar(p.personalBest), l: "أفضل لقاء بالأوجه" },
          { v: ar(stars), l: "نجوم هذا الفصل" },
        ].map((x) => (
          <div key={x.l} className="card rounded-2xl px-1 py-3 text-center">
            <p className="font-kufi text-2xl font-bold leading-none text-plum-800">{x.v}</p>
            <p className="mt-1.5 text-[10px] font-bold text-silver-600">{x.l}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
