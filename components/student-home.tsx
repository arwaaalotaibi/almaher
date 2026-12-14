"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { sinceDays } from "@/lib/points";
import {
  starAllowed,
  actions,
  autoNotifsFor,
  buildSchedule,
  countUnread,
  currentSessionIndex,
  dateKey,
  formatSchedDate,
  getReadIds,
  isDesc,
  isMurDesc,
  recitePartLabel,
  murajaLabel,
  halaqaTitle,
  hifzStartLabel,
  PLAN_FIELDS,
  partOn,
  segDateLabel,
  STUDENT_PICK_KEY,
  termMilestones,
  todaySegment,
  useApp,
  needsPlanConfirm,
  visibleAnnouncements,
  type Student,
} from "@/lib/store";
import {
  APP_NOTICE,
  TERMS,
  TERMS_SUBTITLE,
  TERMS_TITLE,
  TERMS_VERSION,
} from "@/lib/terms";
import { printHifzSchedule } from "@/lib/print-schedule";

const ar = (n: number) => n.toLocaleString("ar-EG");
import Link from "next/link";
import { PrimaryBtn, Ribbon, Sheet } from "./ui";
import { TajweedQuiz } from "./tajweed-quiz";
import { ReadingWards } from "./reading-wards";
import { RaceAndStars, termWindow } from "./race-board";
import { SupportBox } from "./support-box";
import { NotificationsCenter, PinnedNotice } from "./notifications-card";
import { PushToggle } from "./push-toggle";
import { PushPrompt } from "./push-prompt";
import { StarMoment, loadSeenStars, saveSeenStars } from "./star-moment";
import { ThemeToggle } from "./theme-toggle";
import { AppTour, hasSeenTour } from "./app-tour";
import { BookQuotes } from "./book-quotes";
import { PlanConfirmGate } from "./plan-confirm";
import { MemorizePanel } from "./memorize-panel";
import { ReciteLogger, SessionVerdictChip, VerdictChip } from "./recite-log";
import { MotivationPanel } from "./motivation-panel";
import { computeProgress, murajaVerdict, partVerdict, sessionVerdict, withActualTathbit } from "@/lib/progress";
import { amountLabel, PLAN_UNITS, unitOf } from "@/lib/units";
import { facesLabel } from "@/lib/arabic";
import { TermPlanCard } from "./term-plan-card";
import { ExamReviewCard, ExamReviewStrip, useReviewBrief } from "./exam-review-card";
import { Icon, type IconName } from "./icons";
import { Membership } from "./membership";

/** شاشة الطالبة: تدخل برمزها فتُعرض أهدافها مباشرة (قراءة فقط) */
// تبويبات صفحة الطالبة
const STUDENT_TABS = [
  { key: "reading", icon: "📚", label: "القراءة" },
  { key: "quran", icon: "📖", label: "القرآن" },
  { key: "tajweed", icon: "📿", label: "التجويد" },
  { key: "race", icon: "🏆", label: "السباق" },
] as const;
// الإشعارات شاشة يفتحها جرس أعلى الصفحة (ليست في الشريط)
type StudentTab = (typeof STUDENT_TABS)[number]["key"] | "notifications";

// أقسام تبويب القرآن — كل شاشة خفيفة ومريحة
const QURAN_SECTIONS = [
  { key: "plan", icon: "📅", label: "خطتي" },
  { key: "listen", icon: "🎧", label: "مسمّعي" },
  { key: "journey", icon: "🧭", label: "رحلتي" },
  // 🏁 مراجعة المحفوظ: دائمة، والاختبار القريب يضيف عدّاداً واقتراح جدول
  { key: "review", icon: "🏁", label: "مراجعتي" },
] as const;
type QuranSec = (typeof QURAN_SECTIONS)[number]["key"];

export function StudentHome() {
  const {
    halaqas,
    teachers,
    students,
    books,
    announcements,
    recitations,
    terms,
    tajweed,
    tajweedResults,
    settings,
    support,
  } = useApp();
  const [myId, setMyId] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [tab, setTab] = useState<StudentTab>("quran");
  const [quranSec, setQuranSec] = useState<QuranSec>("plan");
  // 🏠 الرئيسية شبكة أقسام، وكل قسم يفتح في شاشة لها سهم رجوع
  const [home, setHome] = useState(true);
  const [openOn, setOpenOn] = useState<"quiz" | "notes" | null>(null);
  useEffect(() => {
    // زر الرجوع في الجهاز يعيد إلى الرئيسية بدل الخروج من التطبيق
    if (window.location.hash === "#sec") window.history.replaceState(null, "", window.location.pathname + window.location.search);
    const onPop = () => setHome(window.location.hash !== "#sec");
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const go = (t: StudentTab, sec?: QuranSec, on?: "quiz" | "notes") => {
    setTab(t);
    if (sec) setQuranSec(sec);
    setOpenOn(on ?? null);
    setHome(false);
    if (window.location.hash !== "#sec") window.history.pushState(null, "", "#sec");
    window.scrollTo({ top: 0 });
  };
  const goHome = () => {
    if (window.location.hash === "#sec") window.history.back();
    else setHome(true);
    window.scrollTo({ top: 0 });
  };
  // 🏁 مقطع من «مراجعتي» يُفتح في «مسمّعي»
  const [listenRange, setListenRange] = useState<{ from: { surah: number; ayah: number }; to: { surah: number; ayah: number }; n: number } | null>(null);
  const [readIds, setReadIds] = useState<Set<string>>(new Set());
  const [quizFor, setQuizFor] = useState<string | null>(null); // درس الأسئلة المفتوح
  const [settingsOpen, setSettingsOpen] = useState(false); // ورقة الإعدادات
  const [greet] = useState(() => greeting(new Date())); // تحية الرأس وجملة اليوم
  const [tourOpen, setTourOpen] = useState(false); // شرح البرنامج
  const [cardCodeOpen, setCardCodeOpen] = useState(false); // 💎 عندي بطاقة عضوية
  // ⭐ لحظة النجمة: ما احتُفل به على هذا الجهاز، وتأخير بعد شاشة الترحيب، ونبضة العدّاد
  const [seenStars, setSeenStars] = useState<Set<string> | null | undefined>(undefined);
  const [starReady, setStarReady] = useState(false);
  const [starBump, setStarBump] = useState(false);
  useEffect(() => {
    setSeenStars(loadSeenStars());
    const t = window.setTimeout(() => setStarReady(true), 3000);
    return () => window.clearTimeout(t);
  }, []);

  useEffect(() => {
    setMyId(window.localStorage.getItem(STUDENT_PICK_KEY));
    setReadIds(getReadIds());
    setReady(true);
  }, []);

  // تحديث «آخر ظهور» عند فتح التطبيق
  useEffect(() => {
    if (myId) actions.touchSeen(myId);
  }, [myId]);

  // الإدارة قد تخفي القراءة/التجويد مؤقتاً
  const tabHidden =
    (tab === "reading" && settings.hideReading) ||
    (tab === "tajweed" && settings.hideTajweed);
  useEffect(() => {
    if (tabHidden) {
      setTab("quran");
      setHome(true);
    }
  }, [tabHidden]);

  // شرح البرنامج يظهر تلقائياً أول مرة على هذا الجهاز — بعد إقرار اللائحة
  const agreed =
    students.find((s) => s.id === myId)?.agreedVersion === TERMS_VERSION;
  useEffect(() => {
    if (ready && agreed && !hasSeenTour()) setTourOpen(true);
  }, [ready, agreed]);

  if (!ready) return <main className="mx-auto max-w-2xl px-4 pt-10" />;

  const me = students.find((s) => s.id === myId);

  const logout = async () => {
    window.localStorage.removeItem("almaher-login-link"); // الأيقونة لا تُدخل أحداً بعد الخروج
    window.localStorage.removeItem(STUDENT_PICK_KEY);
    // فكّ ربط هذا الجهاز بالطالبة قبل إنهاء الجلسة
    try {
      await supabase.rpc("almaher_unclaim");
    } catch {
      /* بدون إنترنت — الجلسة تنتهي محلياً على كل حال */
    }
    await supabase.auth.signOut();
    window.location.reload();
  };

  // رمز لم يعد له بيانات (حُذفت الطالبة مثلاً)
  if (!me) {
    return (
      <main className="mx-auto max-w-2xl px-4 pb-16 pt-10">
        <div className="card mx-auto max-w-sm rounded-3xl p-6 text-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.png" alt="الماهر" className="mx-auto mb-3 h-16 w-auto" />
          <p className="text-3xl">🔑</p>
          <p className="mt-2 font-kufi font-bold text-plum-800">
            لم نجد بياناتك
          </p>
          <p className="mt-1 text-sm text-silver-600">
            تواصلي مع الإدارة للحصول على رمزك، ثم أدخليه من جديد
          </p>
          <button
            type="button"
            onClick={logout}
            className="mt-5 text-sm font-bold text-plum-700 underline"
          >
            الدخول برمز آخر
          </button>
        </div>
      </main>
    );
  }

  // 🚪 منسحبة: شاشة توضيح فقط
  if (me.plan?.withdrawnAt) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-2xl flex-col items-center justify-center px-4 py-10 text-center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.png" alt="الماهر" className="mb-4 h-16 w-auto" />
        <h1 className="font-kufi text-xl font-bold text-plum-800">{me.name} 🌸</h1>
        <p className="mt-3 rounded-2xl bg-cream px-5 py-4 text-sm font-bold text-plum-700">
          تم تسجيل انسحابكِ من الحلقة. نسأل الله أن يبارك فيكِ وييسّر لكِ العودة.
          <span className="mt-1 block text-xs font-medium text-silver-600">للعودة تواصلي مع الإدارة</span>
        </p>
        <button type="button" onClick={logout} className="mt-5 text-sm font-bold text-plum-700 underline">
          الدخول برمز آخر
        </button>
      </main>
    );
  }

  // إقرار اللائحة: لا تدخل الطالبة قبل أن تقرّ بجميع البنود
  if (me.agreedVersion !== TERMS_VERSION) {
    return <TermsGate student={me} onLogout={logout} />;
  }

  const halaqa = halaqas.find((h) => h.id === me.halaqaId);
  const teacher = teachers.find((t) => t.id === me.teacherId);

  // تأكيد خطة الفصل: مرة في بداية كل فصل (بعد اللائحة وقبل الدخول)
  // الإدارة قد تخفيها من الإعدادات (👀 تبويبات الطالبة)
  if (!settings.hidePlanConfirm && halaqa && needsPlanConfirm(me, halaqa, support)) {
    return <PlanConfirmGate student={me} halaqa={halaqa} onLogout={logout} />;
  }
  const schedule = halaqa ? buildSchedule(halaqa, me.plan) : null;
  const prog = computeProgress(me, recitations, halaqa);
  // 🏁 «مراجعتي» قسم دائم طوال السنة (لا يتوقف على تاريخ الاختبار)
  const reviewOn = true;
  const myRecs = recitations.filter((r) => r.studentId === me.id);
  const logFor = (d: Date) =>
    recitations.find((r) => r.studentId === me.id && r.date === dateKey(d));

  const myHalaqaIds = me.halaqaId ? [me.halaqaId] : [];
  const notifList = visibleAnnouncements(announcements, myHalaqaIds);
  const smartNotifs = autoNotifsFor(me, halaqa, books, recitations);
  const unreadNotifs =
    countUnread(notifList, readIds) +
    smartNotifs.filter((s) => !readIds.has(s.id)).length;
  const curIdx = schedule
    ? currentSessionIndex(
        schedule,
        recitations.filter((r) => r.studentId === me.id)
      )
    : 0;
  const passed = schedule ? (curIdx > 0 ? curIdx - 1 : schedule.length) : 0;
  const totalFaces =
    (partOn(me.plan, "hifz") ? (me.plan?.hifz ?? 0) : 0) +
    (me.plan?.tathbit ?? 0) +
    (partOn(me.plan, "murajaah") ? (me.plan?.murajaah ?? 0) : 0);
  const updatedLabel = me.updatedAt
    ? new Date(me.updatedAt).toLocaleDateString("ar-u-ca-gregory-nu-arab", {
        day: "numeric",
        month: "long",
      })
    : null;

  // ⭐ نجومي (من اللقاء الرابع) وما لم يُحتفل به بعد
  const myStars = recitations
    .filter((r) => r.studentId === me.id && r.attended && r.star && starAllowed(halaqa, r.date))
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  const unseenStars = seenStars ? myStars.filter((r) => !seenStars.has(r.id)) : [];
  const showStar =
    starReady && unseenStars.length > 0 && agreed && !tourOpen && hasSeenTour();
  const starCount = myStars.length - (unseenStars.length > 0 ? unseenStars.length : 0);
  const starDone = () => {
    const next = new Set(seenStars ?? []);
    unseenStars.forEach((r) => next.add(r.id));
    saveSeenStars(next);
    setSeenStars(next);
    setStarBump(true);
    window.setTimeout(() => setStarBump(false), 800);
  };

  return (
    <main className={`student-ui relative mx-auto max-w-2xl px-4 pb-16 ${home ? "" : "pt-6"}`}>
      <WelcomeSplash name={me.name} />

      {/* ⭐ لحظة النجمة — مرة واحدة بعد كل لقاء متقن */}
      {showStar && (
        <StarMoment
          record={unseenStars[unseenStars.length - 1]}
          extra={unseenStars.length - 1}
          chipId="my-star-chip"
          onDone={starDone}
        />
      )}

      {/* 🔔 دعوة لتفعيل الإشعارات — بعد اللائحة وجولة الشرح */}
      <PushPrompt
        owner={{ studentId: me.id, halaqaId: me.halaqaId }}
        enabled={agreed && !tourOpen && hasSeenTour() && unseenStars.length === 0}
      />

      {/* 🎓 شرح البرنامج — أول مرة تلقائياً، ثم من الإعدادات */}
      <AppTour
        open={tourOpen}
        onClose={() => setTourOpen(false)}
        hidden={{ reading: settings.hideReading, tajweed: settings.hideTajweed }}
      />

      <Sheet
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        title="الإعدادات"
      >
        <div className="grid gap-2">
          <button
            type="button"
            onClick={() => {
              setSettingsOpen(false);
              setTourOpen(true);
            }}
            className="card flex items-center gap-3 rounded-2xl px-4 py-3.5 text-start transition active:scale-[0.99]"
          >
            <Icon name="tour" size={24} className="shrink-0 text-gold" />
            <span>
              <span className="block font-kufi font-bold text-plum-800">
                شرح البرنامج
              </span>
              <span className="block text-xs text-silver-600">
                جولة سريعة في شاشات التطبيق وما يقدّمه لكِ
              </span>
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              setSettingsOpen(false);
              go("notifications");
            }}
            className="card flex items-center gap-3 rounded-2xl px-4 py-3.5 text-start transition active:scale-[0.99]"
          >
            <Icon name="bell" size={24} className="shrink-0 text-gold" />
            <span>
              <span className="block font-kufi font-bold text-plum-800">
                إشعارات الجهاز
              </span>
              <span className="block text-xs text-silver-600">
                تفعيلها أو إيقافها من شاشة الإشعارات
              </span>
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              setSettingsOpen(false);
              setCardCodeOpen(true);
            }}
            className="card flex items-center gap-3 rounded-2xl px-4 py-3.5 text-start transition active:scale-[0.99]"
          >
            <span className="text-2xl">💎</span>
            <span>
              <span className="block font-kufi font-bold text-plum-800">
                عندي بطاقة عضوية
              </span>
              <span className="block text-xs text-silver-600">
                صوّري باركود بطاقتكِ أو اكتبي رمزها
              </span>
            </span>
          </button>
          <ThemeToggle />
          <button
            type="button"
            onClick={logout}
            className="mt-2 w-full rounded-xl border border-red-200 bg-red-50 py-2.5 text-sm font-bold text-red-700 transition active:scale-[0.98]"
          >
            تسجيل الخروج من هذا الجهاز
          </button>
        </div>
      </Sheet>

      {(() => {
        const pattern = (
          <svg className="absolute inset-0 h-full w-full" aria-hidden="true">
            <defs>
              <pattern id="home-pat" width="44" height="44" patternUnits="userSpaceOnUse">
                <g fill="none" stroke="#e6cf9a" strokeWidth="1" opacity=".22">
                  <rect x="10" y="10" width="24" height="24" />
                  <rect x="10" y="10" width="24" height="24" transform="rotate(45 22 22)" />
                </g>
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill="url(#home-pat)" />
          </svg>
        );
        const starChip = myStars.length > 0 && (
          <span
            id="my-star-chip"
            title="نجومي — «ماهرة اليوم»"
            className={`flex h-9 items-center gap-1 rounded-full px-2.5 text-xs font-bold ${
              "bg-white/15 text-white"
            } ${starBump ? "sm-bump" : ""}`}
          >
            <Icon name="star" size={17} className="text-gold" />
            {starCount > 0 ? ar(starCount) : ""}
          </span>
        );
        const bell = (
          <button
            type="button"
            onClick={() => go("notifications")}
            aria-label="الإشعارات"
            className="relative flex h-9 w-9 items-center justify-center rounded-full bg-white/15 text-[#e6cf9a] transition active:scale-95"
          >
            <Icon name="bell" size={18} />
            {unreadNotifs > 0 && (
              <span className="absolute -end-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">
                {ar(unreadNotifs)}
              </span>
            )}
          </button>
        );
        if (!home) {
          const k: IconName = tab === "quran" ? quranSec : tab === "notifications" ? "bell" : tab;
          const title =
            tab === "quran"
              ? QURAN_SECTIONS.find((x) => x.key === quranSec)?.label
              : tab === "notifications"
                ? "الإشعارات"
                : STUDENT_TABS.find((x) => x.key === tab)?.label;
          return (
            <div
              className="relative -mx-4 -mt-6 mb-4 overflow-hidden rounded-b-[26px] px-4 pb-4 pt-7 text-white"
              style={{ background: "linear-gradient(140deg,#3b2531,#7d5a6c)" }}
            >
              {pattern}
              <div className="relative flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={goHome}
                  aria-label="رجوع إلى الرئيسية"
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-white/15 text-[#e6cf9a] transition active:scale-95"
                >
                  <Icon name="back" size={20} />
                </button>
                <Icon name={k} size={21} className="text-[#e6cf9a]" />
                <h1 className="font-kufi text-xl font-bold">{title}</h1>
                <span className="ms-auto flex items-center gap-1.5">
                  {starChip}
                  {tab !== "notifications" && bell}
                </span>
              </div>
            </div>
          );
        }
        const next = schedule && curIdx > 0 ? schedule[curIdx - 1] : null;
        // بعد آخر لقاء: محطة قادمة (السرد أو الاختبار) إن بقيت واحدة لم تحن
        const upcoming = (() => {
          const m = termMilestones(halaqa).find((x) => dayNo(x.date) >= dayNo(new Date()));
          if (!m) return null;
          const d = dayNo(m.date) - dayNo(new Date());
          return d === 0 ? `${m.label} اليوم` : d === 1 ? `${m.label} غداً` : `${m.label} بعد ${d === 2 ? "يومين" : d <= 10 ? `${ar(d)} أيام` : `${ar(d)} يوماً`}`;
        })();
        return (
          <>
            {/* رأس برقوقي بزخرفة ذهبية */}
            <div
              className="relative -mx-4 overflow-hidden rounded-b-[30px] px-5 pb-40 pt-9 text-white"
              style={{ background: "linear-gradient(140deg,#3b2531,#7d5a6c)" }}
            >
              {pattern}
              <div className="relative flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs text-white/80">{greet.hello}</p>
                  <h1 className="truncate font-kufi text-2xl font-bold">{me.name}</h1>
                  <p className="mt-0.5 truncate text-[11px] text-white/75">
                    {[halaqa && halaqaTitle(halaqa), teacher && `المعلّمة ${teacher.name}`].filter(Boolean).join("، ")}
                  </p>
                  <p className="mt-2 text-[12.5px] font-bold leading-relaxed text-[#e6cf9a]">{meetLine(next?.date) ?? greet.line}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {starChip}
                  {bell}
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(true)}
                    aria-label="الإعدادات"
                    className="flex h-9 w-9 items-center justify-center rounded-full bg-white/15 text-[#e6cf9a] transition active:scale-95"
                  >
                    <Icon name="gear" size={18} />
                  </button>
                </div>
              </div>
            </div>

            {/* بطاقة القوس: مطلوب اللقاء القادم */}
            <button
              type="button"
              onClick={() => go("quran", "plan")}
              className="relative mx-auto -mt-32 mb-3 block w-[88%] max-w-sm rounded-b-3xl rounded-t-[140px] border border-gold/40 bg-white px-6 pb-4 pt-6 text-center shadow-lg transition active:scale-[0.99]"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/logo.png" alt="الماهر" className="mx-auto mb-1.5 h-14 w-auto" />
              {next ? (
                <>
                  <span className="block text-xs font-bold text-gold">{meetWhen(next.date)}</span>
                  {partOn(me.plan, "hifz") && (
                    <span className="mt-1 block font-kufi text-lg font-bold leading-snug text-plum-800">
                      {prog.nextHifzLabel || next.hifzLabel || (next.hifzQty ? amountLabel(next.hifzQty, next.hifzUnit) : "—")}
                    </span>
                  )}
                  {partOn(me.plan, "murajaah") && (
                    <span className={partOn(me.plan, "hifz") ? "mt-0.5 block text-xs text-silver-600" : "mt-1 block font-kufi text-lg font-bold leading-snug text-plum-800"}>
                      {partOn(me.plan, "hifz") ? "مراجعة: " : ""}
                      {prog.nextMurLabel || next.murajaahLabel || (next.murajaahQty ? amountLabel(next.murajaahQty, next.murUnit) : "—")}
                    </span>
                  )}
                  <span className="my-2.5 flex items-center justify-center gap-2 text-gold">
                    <i className="h-px w-14 bg-gold/40" />
                    <Icon name="star" size={12} />
                    <i className="h-px w-14 bg-gold/40" />
                  </span>
                  <span className="block text-[11px] text-silver-600">
                    اللقاء {ar(next.n)} من {ar(schedule!.length)}
                  </span>
                  <span className="mt-1.5 block h-2 overflow-hidden rounded-full bg-gold/15">
                    <span className="block h-full rounded-full bg-gold" style={{ width: `${Math.round((passed / schedule!.length) * 100)}%` }} />
                  </span>
                </>
              ) : (
                <>
                  <span className="block text-xs font-bold text-gold">{schedule ? (upcoming ?? "إجازة موفّقة") : "أهلاً بكِ"}</span>
                  <span className="mt-1 block font-kufi text-lg font-bold text-plum-800">{schedule ? "أتممتِ الفصل" : "خطتي"}</span>
                  <span className="mt-0.5 block text-xs leading-relaxed text-silver-600">
                    {schedule ? "بارك الله في سعيكِ، وموعدنا الفصل القادم بإذن الله" : "افتحي خطتكِ"}
                  </span>
                </>
              )}
            </button>
            {/* 🌿 بين الفصلين: لا لقاء قادم — اقتراحان يُبقيان المحفوظ حيّاً */}
            {!next && schedule && (
              <div className="mx-auto mb-4 grid w-[88%] max-w-sm grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => go("quran", "review")}
                  className="flex items-center justify-center gap-1.5 rounded-full bg-gold px-3 py-2.5 font-kufi text-[13px] font-bold text-white transition active:scale-[0.98]"
                >
                  <Icon name="review" size={16} />
                  راجعي محفوظكِ
                </button>
                <button
                  type="button"
                  onClick={() => go("quran", "listen")}
                  className="flex items-center justify-center gap-1.5 rounded-full border border-gold/50 bg-white px-3 py-2.5 font-kufi text-[13px] font-bold text-plum-800 transition active:scale-[0.98]"
                >
                  <Icon name="listen" size={16} />
                  استمعي لوردكِ
                </button>
              </div>
            )}
            {/* 🎧 استعدّي للقاء: مسمّعي يفتح على مقطع اللقاء القادم */}
            {next && partOn(me.plan, "hifz") && (
              <button
                type="button"
                onClick={() => go("quran", "listen")}
                className="mx-auto mb-4 flex items-center justify-center gap-2 rounded-full bg-gold px-6 py-2.5 font-kufi text-sm font-bold text-white shadow-sm transition active:scale-[0.98]"
              >
                <Icon name="listen" size={18} />
                استعدّي للقاء
              </button>
            )}
          </>
        );
      })()}

      {/* 💎 عضوية المتميزات — شريط العضوة، وتفعيل البطاقة، ولحظة الترحيب */}
      <Membership
        studentId={me.id}
        name={me.name}
        enabled={agreed && !tourOpen && hasSeenTour() && unseenStars.length === 0}
        codeOpen={cardCodeOpen}
        onCodeClose={() => setCardCodeOpen(false)}
      />

      {home && <PinnedNotice halaqaIds={myHalaqaIds} onOpen={() => go("notifications")} />}

      {home && (
        <HomeTiles
          studentId={me.id}
          halaqa={halaqa}
          prog={prog}
          go={go}
          hideReading={!!settings.hideReading}
          hideTajweed={!!settings.hideTajweed}
          planSub={schedule && curIdx > 0 ? `اللقاء ${ar(schedule[curIdx - 1].n)} من ${ar(schedule.length)}` : schedule ? "اكتمل الفصل" : ""}
          journeySub={prog.hasData && prog.juz > 0 ? `في الجزء ${ar(prog.juz)}` : ""}
        />
      )}

      {/* شاشة القراءة */}
      {!home && tab === "reading" && !settings.hideReading && (
        <section>
          {books.length === 0 ? (
            <div className="card rounded-2xl p-8 text-center">
              <Icon name="reading" size={34} className="mx-auto text-gold" />
              <p className="mt-2 font-kufi font-bold text-plum-800">
                لا توجد كتب قراءة بعد
              </p>
              <p className="mt-1 text-sm text-silver-600">
                ستظهر هنا الكتب التي تضيفها الإدارة
              </p>
            </div>
          ) : (
            <div className="grid gap-3">
              {books.map((b) => {
                const ts = todaySegment(b.readingPlan);
                return (
                  <div key={b.id} className="overflow-hidden rounded-xl">
                    <Link
                      href={`/book/${b.id}`}
                      className="name-box flex items-center gap-3 rounded-xl px-5 py-4 text-start transition active:scale-[0.99]"
                    >
                      <Icon name="reading" size={24} className="shrink-0 text-white/90" />
                      <span className="font-kufi text-lg font-semibold text-white">
                        {b.title}
                      </span>
                    </Link>
                    {ts && (
                      <div
                        className={`mt-1.5 rounded-xl px-4 py-2.5 text-sm ${
                          ts.when === "today"
                            ? "bg-plum-600 text-white"
                            : "bg-plum-50 text-plum-800"
                        }`}
                      >
                        {ts.seg.isExam ? (
                          <span className="font-bold">
                            {ts.when === "today" ? "اليوم اختبار!" : "اختبار"}{" "}
                            <span className="font-normal opacity-90">
                              — {segDateLabel(ts.seg.date)}
                            </span>
                          </span>
                        ) : (
                          <span className="font-bold">
                            {ts.when === "today" ? "مهمة اليوم" : "التالي"}:
                            صفحات {ar(ts.seg.fromPage)}–{ar(ts.seg.toPage)}{" "}
                            <span className="font-normal opacity-80">
                              ({segDateLabel(ts.seg.date)})
                            </span>
                          </span>
                        )}
                      </div>
                    )}

                    {/* أوراد القراءة: «تم ✓» + اختبار كل قسم */}
                    <ReadingWards book={b} studentId={me.id} />
                  </div>
                );
              })}
            </div>
          )}

          {/* 💬 اقتباسات الطالبات من الكتب — خلاصة مشتركة مع إعجابات */}
          {books.length > 0 && (
            <div className="mt-8">
              <BookQuotes studentId={me.id} books={books} />
            </div>
          )}
        </section>
      )}

      {/* شاشة القرآن */}
      {!home && tab === "quran" && (
        <section>
          {/* 📅 خطتي (أولاً): الترحيب ثم مطلوب اللقاء القادم ثم سجلّ التسميع، وبعدها خطة الفصل أدناه */}
          {quranSec === "plan" && (
            <>
          {/* 🏁 تذكير صغير بمراجعة الاختبار يفتح تبويبها */}
          {reviewOn && <ExamReviewStrip studentId={me.id} halaqa={halaqa} prog={prog} onOpen={() => setQuranSec("review")} />}
          {/* ترحيب بالفصل الجديد — يظهر حتى أول تسجيل تسميع فيه */}
          {(() => {
            const wasArchived = terms.some((t) =>
              t.students.some((x) => x.id === me.id)
            );
            const loggedThisTerm =
              !!halaqa?.termStart &&
              recitations.some(
                (r) => r.studentId === me.id && r.date >= halaqa.termStart
              );
            const startLbl = hifzStartLabel(me.plan);
            if (!(wasArchived && schedule && curIdx >= 1 && !loggedThisTerm))
              return null;
            return (
              <div
                className="mb-4 rounded-2xl p-4 text-center text-white shadow"
                style={{ background: "linear-gradient(135deg,#5d3f4e,#8a5d75)" }}
              >
                <p className="text-2xl">🌱</p>
                <p className="mt-0.5 font-kufi text-base font-bold">
                  فصل جديد، همّة جديدة!
                </p>
                <p className="mt-1 text-sm text-white/90">
                  {startLbl
                    ? `تنطلقين هذا الفصل من ${startLbl} — تماماً من حيث وقفتِ 💪`
                    : "رحلة جديدة تبدأ — واصلي من حيث وقفتِ 💪"}
                </p>
              </div>
            );
          })()}

          {/* مطلوب اللقاء القادم — أهم ما تحتاجه الطالبة اليوم */}
          {schedule &&
            (curIdx > 0 ? (
              (() => {
                const s = schedule[curIdx - 1];
                return (
                  <div className="mb-4 rounded-2xl border border-gold/40 bg-white p-4">
                    <div className="flex items-center justify-between">
                      <span className="font-kufi text-base font-bold text-plum-800">
                        مطلوب اللقاء القادم
                      </span>
                      <span className="rounded-full bg-plum-600 px-2.5 py-0.5 text-xs font-bold text-white">
                        لقاء {ar(s.n)} · {formatSchedDate(s.date)}
                      </span>
                    </div>
                    {partOn(me.plan, "hifz") && (
                    <div className="mt-3 rounded-xl bg-gold/10 p-3 text-center">
                      <p className="text-[11px] font-bold text-silver-600">
                        الحفظ الجديد (من حيث وصلتِ فعلاً)
                      </p>
                      <p className="mt-0.5 font-kufi text-lg font-bold text-plum-800">
                        {prog.nextHifzLabel ||
                          s.hifzLabel ||
                          (s.hifzQty ? amountLabel(s.hifzQty, s.hifzUnit) : "—")}
                      </p>
                      {prog.currentTasmiLabel && (
                        <p className="mt-1 text-[10px] font-bold text-silver-500">
                          آخر ما حفظتِ: {prog.currentTasmiLabel}
                        </p>
                      )}
                    </div>
                    )}
                    {partOn(me.plan, "murajaah") && (
                    <div className="mt-2 rounded-xl bg-gold/10 p-3 text-center">
                      <p className="text-[11px] font-bold text-silver-600">
                        المراجعة (من حيث وصلتِ فعلاً)
                        {prog.murCycle > 1 && <span className="ms-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">الدورة {ar(prog.murCycle)}</span>}
                      </p>
                      <p className="mt-0.5 font-kufi text-lg font-bold text-plum-700">
                        {prog.nextMurLabel ||
                          s.murajaahLabel ||
                          (s.murajaahQty ? amountLabel(s.murajaahQty, s.murUnit) : "—")}
                      </p>
                      {prog.currentMurLabel && (
                        <p className="mt-1 text-[10px] font-bold text-silver-500">
                          آخر ما راجعتِ: {prog.currentMurLabel}
                        </p>
                      )}
                    </div>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setQuranSec("listen");
                        window.scrollTo({ top: 0, behavior: "smooth" });
                      }}
                      className="mx-auto mt-3 flex items-center gap-1.5 rounded-full bg-plum-600 px-4 py-2 font-kufi text-sm font-bold text-white shadow active:scale-95"
                    >
                      اسمعيه في مسمّعي
                    </button>
                  </div>
                );
              })()
            ) : (
              <div className="mb-4 rounded-2xl bg-plum-50 p-4 text-center font-kufi text-sm font-bold text-plum-700">
                🎉 اكتمل الفصل — أحسنتِ!
              </div>
            ))}

          {/* سجلّ التسميع بعد كل لقاء — يظهر فقط إن كانت الطالبة هي من تسجّل */}
          {settings.studentRecite && <ReciteLogger student={me} halaqa={halaqa} />}
            </>
          )}

          {/* 🎧 مسمّعي — الاستماع والتكرار */}
          {quranSec === "listen" && (
            <MemorizePanel initial={reviewOn ? listenRange : null} onBack={() => setQuranSec("review")} />
          )}

          {/* 🏁 مراجعتي: مراجعة الاختبار */}
          {quranSec === "review" && reviewOn && (
            <ExamReviewCard
              studentId={me.id}
              halaqa={halaqa}
              prog={prog}
              openOn={openOn}
              onOpened={() => setOpenOn(null)}
              onExitHome={goHome}
              onListen={(from, to) => {
                setListenRange({ from, to, n: Date.now() });
                setQuranSec("listen");
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
            />
          )}

          {/* رحلتي — الخريطة والتحفيز كاملاً */}
          {quranSec === "journey" && (
            <MotivationPanel student={me} halaqa={halaqa} />
          )}


          {quranSec === "plan" && (
            <>
          {/* الطالبة تُدخل بداية الحفظ/المراجعة وأوجه اللقاء بنفسها */}
          {/* الخطة تُدخلها الإدارة — الطالبة تراها فقط (بلا تعديل) */}

          {/* خطة الفصل — جدول مولّد تلقائياً */}
          {schedule ? (
            <>
              <Ribbon className="mb-4 mt-2">خطة الفصل</Ribbon>

              <button
                type="button"
                onClick={() =>
                  printHifzSchedule({
                    studentName: me.name,
                    halaqaLabel: halaqa ? halaqaTitle(halaqa) : "",
                    startLabel: hifzStartLabel(me.plan),
                    schedule,
                  })
                }
                className="mb-3 w-full rounded-xl bg-plum-600 py-2.5 font-kufi text-sm font-bold text-white transition active:scale-[0.98]"
              >
                طباعة جدولي
              </button>

              {/* التقدّم في الفصل */}
              <div className="card mb-3 rounded-2xl p-4">
                <div className="mb-1 flex items-center justify-between text-sm font-bold">
                  <span className="text-plum-800">لقاءات الفصل</span>
                  <span className="text-plum-700">
                    {ar(passed)} / {ar(schedule.length)}
                  </span>
                </div>
                <div className="h-2.5 overflow-hidden rounded-full bg-cream-dark">
                  <div
                    className="h-full rounded-full bg-plum-600"
                    style={{ width: `${(passed / schedule.length) * 100}%` }}
                  />
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 text-center">
                  {[
                    { l: "حفظ", v: me.plan.hifz, i: "📖", on: partOn(me.plan, "hifz"), u: unitOf(me.plan.hifzUnit) },
                    { l: "مراجعة", v: me.plan.murajaah, i: "🔁", on: partOn(me.plan, "murajaah"), u: unitOf(me.plan.murUnit) },
                  ].map((x) => (
                    <div key={x.l} className="rounded-xl bg-plum-50 py-2">
                      <p className="text-lg font-bold text-plum-800">
                        {x.on ? ar(x.v ?? 0) : "—"}
                      </p>
                      <p className="text-[11px] font-bold text-silver-600">
                        {x.l} ({PLAN_UNITS.find((u) => u.key === x.u)?.label ?? "وجه"})
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              {/* 🎯 إنجاز خطة الفصل: كم أنجزت، ونسبته، وكم بقي لإتمامها */}
              {prog.termPlan && <TermPlanCard tp={prog.termPlan} />}

              {/* جدول اللقاءات كاملاً */}
              <div className="grid gap-1.5">
                {schedule.map((s) => {
                  const isCur = s.n === curIdx;
                  const log = logFor(s.date);
                  const att = !!log?.attended;
                  const tasmiLabel = log ? recitePartLabel(log.tasmi) : "";
                  const thLabel = log ? recitePartLabel(log.tathbit) : "";
                  const md = isMurDesc(me.plan);
                  const murLabel = log ? murajaLabel(log) : "";
                  // اللقاءات القادمة: المقطع مُسقَط من الموضع الفعلي (كالبطاقة)
                  const pj = !log ? prog.projected[s.n] : undefined;
                  const hifzPlan = pj?.hifzLabel || s.hifzLabel;
                  const tathbitPlan = pj?.tathbitLabel || s.tathbitLabel;
                  const murPlan = pj?.murajaahLabel || s.murajaahLabel;
                  // حكم كل قسم: أنجزت المطلوب / زادت / ناقص
                  const d = isDesc(me.plan);
                  const vH = att && log ? partVerdict(log.tasmi, s.hifzUnit === "face" ? s.hifz : s.hifzQty, d, "hifz", s.hifzUnit) : null;
                  // 📌 التثبيت يُحاسَب على ما حفظته فعلاً في اللقاء السابق (لا تنقص مرتين)
                  const sx = withActualTathbit(s, myRecs, dateKey(s.date), me.plan, halaqa?.termStart);
                  const vT = att && log ? partVerdict(log.tathbit, sx.hifzUnit === "face" ? sx.tathbit : sx.tathbitQty, d, "hifz", sx.hifzUnit) : null;
                  const vM = att && log ? murajaVerdict(log, s.murUnit === "face" ? s.murajaah : s.murajaahQty, md, s.murUnit) : null;
                  const overall = att && log ? sessionVerdict(log, sx, d, md) : null;
                  return (
                    <div
                      key={s.n}
                      className={`rounded-xl px-3 py-2.5 ${
                        isCur ? "bg-plum-600 text-white" : "card"
                      }`}
                    >
                      <div className="flex items-center justify-between text-[11px]">
                        <span
                          className={`flex items-center gap-1.5 font-bold ${isCur ? "text-white" : "text-plum-700"}`}
                        >
                          لقاء {ar(s.n)}
                          {log && !log.attended && (
                            <span className="rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] text-white">
                              غائبة
                            </span>
                          )}
                          <SessionVerdictChip status={overall} />
{log?.star && (<span className="rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] font-bold text-white">⭐ ماهرة</span>)}
                        </span>
                        <span className={isCur ? "text-white/85" : "text-silver-600"}>
                          {formatSchedDate(s.date)}
                        </span>
                      </div>
                      {log && !log.attended ? (
                        <p
                          className={`mt-0.5 text-sm font-bold ${isCur ? "text-white/90" : "text-amber-700"}`}
                        >
                          🚫 كنتِ غائبة في هذا اللقاء
                        </p>
                      ) : (
                        <>
                          {(partOn(me.plan, "hifz") || tasmiLabel) && (
                          <p
                            className={`mt-0.5 font-kufi text-sm font-bold ${
                              isCur ? "text-white" : "text-plum-800"
                            }`}
                          >
                            {tasmiLabel
                              ? `سمّعتِ: ${tasmiLabel}`
                              : hifzPlan ||
                                (s.hifzQty ? amountLabel(s.hifzQty, s.hifzUnit) : "—")}{" "}
                            <VerdictChip v={vH} />
                          </p>
                          )}
                          {(s.tathbit > 0 || thLabel || tathbitPlan) && (
                            <p
                              className={`text-[11px] ${
                                isCur ? "text-white/85" : "text-silver-600"
                              }`}
                            >
                              تثبيت{" "}
                              {att && thLabel
                                ? `سمّعتِ: ${thLabel}`
                                : tathbitPlan ||
                                  (s.tathbitQty ? amountLabel(s.tathbitQty, s.hifzUnit) : "—")}{" "}
                              <VerdictChip v={vT} />
                            </p>
                          )}
                          {(partOn(me.plan, "murajaah") || murLabel) && (
                          <p
                            className={`text-[11px] ${
                              isCur ? "text-white/85" : "text-silver-600"
                            }`}
                          >
                            مراجعة{" "}
                            {att && murLabel
                              ? `سمّعتِ: ${murLabel}`
                              : murPlan ||
                                (s.murajaahQty ? amountLabel(s.murajaahQty, s.murUnit) : "—")}{" "}
                            <VerdictChip v={vM} />
                          </p>
                          )}
                        </>
                      )}
                      {log?.note && (
                        <p className={`mt-1 text-[11px] ${isCur ? "text-white/85" : "text-amber-800"}`}>{log.note}</p>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          ) : totalFaces > 0 ? (
            <>
              <Ribbon className="mb-4 mt-8">خطة الفصل</Ribbon>
              <div className="card rounded-2xl p-4">
                <div className="grid grid-cols-3 gap-2 text-center">
                  {PLAN_FIELDS.map((f) => (
                    <div key={f.key} className="rounded-xl bg-plum-50 py-2">
                      <p className="text-lg font-bold text-plum-800">
                        {partOn(me.plan, f.key) ? ar(me.plan[f.key] ?? 0) : "—"}
                      </p>
                      <p className="text-[11px] font-bold text-silver-600">
                        {f.icon} {f.label.replace("أوجه ", "")}
                      </p>
                    </div>
                  ))}
                </div>
                <p className="mt-3 text-center text-xs text-silver-600">
                  لم تُحدَّد مواعيد الفصل بعد — سيظهر الجدول فور تحديدها
                </p>
              </div>
            </>
          ) : null}

          {updatedLabel && (
            <p className="mt-6 text-center text-xs text-silver-600">
              آخر تحديث: {updatedLabel}
            </p>
          )}
            </>
          )}
        </section>
      )}

      {/* شاشة التجويد — دروس فيديو/PDF مع أسئلة */}
      {!home && tab === "tajweed" && !settings.hideTajweed && (
        <section>
          {tajweed.length === 0 ? (
            <div className="card rounded-2xl p-8 text-center">
              <Icon name="tajweed" size={34} className="mx-auto text-gold" />
              <p className="mt-2 font-kufi font-bold text-plum-800">
                لا توجد دروس تجويد حالياً
              </p>
              <p className="mt-1 text-sm text-silver-600">
                ستظهر هنا الدروس التي تضيفها الإدارة
              </p>
            </div>
          ) : (
            <div className="grid gap-3">
              {tajweed.map((l) => {
                const res = tajweedResults.find(
                  (r) => r.lessonId === l.id && r.studentId === me.id
                );
                return (
                  <div key={l.id} className="overflow-hidden rounded-xl">
                    <Link
                      href={`/tajweed/${l.id}`}
                      className="name-box flex items-center gap-3 rounded-xl px-5 py-4 text-start transition active:scale-[0.99]"
                    >
                      <Icon name={l.kind === "video" ? "video" : "doc"} size={24} className="shrink-0 text-white/90" />
                      <span className="min-w-0 flex-1 font-kufi text-lg font-semibold text-white">
                        {l.title}
                      </span>
                      {res && (
                        <span
                          className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                            res.score === res.total
                              ? "bg-emerald-500 text-white"
                              : "bg-white/20 text-white"
                          }`}
                        >
                          
                          {ar(res.score)}/{ar(res.total)}
                        </span>
                      )}
                    </Link>
                    {l.questions.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setQuizFor(l.id)}
                        className={`mt-1.5 w-full rounded-xl px-4 py-2.5 text-start text-sm font-bold ${
                          res
                            ? "bg-plum-50 text-plum-800"
                            : "bg-plum-600 text-white"
                        }`}
                      >
                        {res ? "أعيدي حلّ الأسئلة" : "حُلّي أسئلة الدرس"} (
                        {ar(l.questions.length)})
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* أسئلة الدرس في نافذة */}
          <Sheet
            open={quizFor !== null}
            onClose={() => setQuizFor(null)}
            title="أسئلة الدرس"
          >
            {(() => {
              const l = tajweed.find((x) => x.id === quizFor);
              return l ? <TajweedQuiz lesson={l} studentId={me.id} /> : null;
            })()}
          </Sheet>
        </section>
      )}

      {/* شاشة السباق — منافسة على مستوى مسجد الطالبة */}
      {!home && tab === "race" && (
        <section>
          <RaceAndStars myId={me.id} defaultHalaqa={halaqa?.id} />
        </section>
      )}

      {/* شاشة الإشعارات — الأرشيف كاملاً */}
      {!home && tab === "notifications" && (
        <section>
          <PushToggle owner={{ studentId: me.id, halaqaId: me.halaqaId }} />
          <NotificationsCenter
            halaqaIds={myHalaqaIds}
            smart={smartNotifs}
            studentId={me.id}
            onRead={() => setReadIds(getReadIds())}
          />
        </section>
      )}

      {/* الدعم الفني والاقتراحات */}
      {home && <SupportBox studentId={me.id} />}

      {home && (
        <button
          type="button"
          onClick={logout}
          className="mx-auto mt-4 block text-sm font-bold text-silver-600 underline"
        >
          تسجيل الخروج
        </button>
      )}
    </main>
  );
}

/** عبارات ترحيب تتبدّل عند كل دخول */
/** 🏠 شبكة الأقسام: الأهم أكبر، وكل مربع يفتح قسمه */
function HomeTiles({
  studentId,
  halaqa,
  prog,
  go,
  hideReading,
  hideTajweed,
  planSub,
  journeySub,
}: {
  /** حالة حيّة تحت «خطتي» و«رحلتي» (فارغة = النص الثابت) */
  planSub: string;
  journeySub: string;
  studentId: string;
  halaqa: Parameters<typeof useReviewBrief>[1];
  prog: Parameters<typeof useReviewBrief>[2];
  go: (t: StudentTab, sec?: QuranSec, on?: "quiz" | "notes") => void;
  hideReading: boolean;
  hideTajweed: boolean;
}) {
  const brief = useReviewBrief(studentId, halaqa, prog, 0);
  const n = brief?.notes ?? 0;
  // 🏁 ترتيبها في حلقتها هذا الأسبوع (نفس حساب صفحة السباق) — يُحفظ ربع ساعة كي لا يُسأل الخادم مع كل فتح
  const [rank, setRank] = useState(0);
  const hid = halaqa?.id ?? "";
  // الفصل منتهٍ: ترتيبها النهائي في الفصل؛ وأثناءه ترتيب الأسبوع
  const tw = halaqa ? termWindow([halaqa], hid) : { since: null, over: false };
  const rankSince = tw.over && tw.since ? tw.since : "";
  useEffect(() => {
    if (!studentId || !hid) return;
    const key = `almaher-rank:${studentId}:${rankSince || "w"}`;
    try {
      const c = JSON.parse(window.sessionStorage.getItem(key) || "null") as { t: number; r: number; h: string } | null;
      if (c && c.h === hid && Date.now() - c.t < 15 * 60 * 1000) {
        setRank(c.r);
        return;
      }
    } catch {
      /* لا تخزين */
    }
    let alive = true;
    supabase.rpc("almaher_race", { p_mosque: null, p_halaqa: hid, p_since: rankSince || sinceDays(7) }).then(({ data }) => {
      if (!alive) return;
      const row = ((data ?? []) as { student_id: string; points: number; rank: number }[]).find((x) => x.student_id === studentId);
      const r = row && Number(row.points) > 0 ? Number(row.rank) || 0 : 0;
      setRank(r);
      try {
        window.sessionStorage.setItem(key, JSON.stringify({ t: Date.now(), r, h: hid }));
      } catch {
        /* لا تخزين */
      }
    });
    return () => {
      alive = false;
    };
  }, [studentId, hid, rankSince]);
  type Tile = { name: IconName; label: string; sub: string; on: () => void; badge?: number };
  // قسمان بعنوانين: ما يخص الحلقة، وما يعين على الحفظ — والمربعات متساوية
  const groups: { title: string; tiles: Tile[] }[] = [
    {
      title: "حلقة الماهر",
      tiles: [
        { name: "plan", label: "خطتي", sub: planSub || "جدول لقاءاتي", on: () => go("quran", "plan") },
        { name: "journey", label: "رحلتي", sub: journeySub || "خريطة حفظي", on: () => go("quran", "journey") },
        { name: "race", label: "السباق", sub: rank ? `ترتيبكِ ${ar(rank)} ${rankSince ? "في الفصل" : "هذا الأسبوع"}` : "ترتيب الحلقة", on: () => go("race") },
        ...(hideReading ? [] : [{ name: "reading" as IconName, label: "القراءة", sub: "كتبي وأورادي", on: () => go("reading") }]),
        ...(hideTajweed ? [] : [{ name: "tajweed" as IconName, label: "التجويد", sub: "دروسي", on: () => go("tajweed") }]),
      ],
    },
    {
      title: "مُعينات الحفظ",
      tiles: [
        { name: "listen", label: "مسمّعي", sub: "استماع وتكرار", on: () => go("quran", "listen") },
        { name: "review", label: "مراجعتي", sub: brief?.line ?? "", on: () => go("quran", "review") },
        { name: "quiz", label: "اختبري نفسكِ", sub: brief?.quiz ?? "", on: () => go("quran", "review", "quiz") },
        {
          name: "notes",
          label: "أخطائي",
          sub: !n ? "مواضع تعثّري" : n === 1 ? "موضع واحد" : n === 2 ? "موضعان" : `${ar(n)} ${n <= 10 ? "مواضع" : "موضعاً"}`,
          on: () => go("quran", "review", "notes"),
          badge: n,
        },
      ],
    },
  ];
  return (
    <div className="mb-6 mt-3">
      {groups.map((g) => (
        <section key={g.title} className="mb-4">
          <h2 className="mb-2 flex items-center gap-2 px-1 font-kufi text-[13px] font-bold text-plum-700">
            <span className="h-1.5 w-1.5 rotate-45 bg-gold" />
            {g.title}
            <span className="h-px flex-1 bg-gold/35" />
          </h2>
          {/* الصف الأخير يتمدّد ليملأ العرض، فلا يبقى فراغ إن لم يكتمل ثلاثة */}
          <div className={g.tiles.length === 4 ? "grid grid-cols-2 gap-2.5" : "flex flex-wrap gap-2.5"}>
            {g.tiles.map((x) => (
              <button
                key={x.name}
                type="button"
                onClick={x.on}
                className="relative flex min-w-[30%] flex-1 flex-col items-center justify-start rounded-2xl border border-gold/30 bg-white px-1 py-3 text-center transition active:scale-[0.98]"
              >
                {!!x.badge && (
                  <span className="absolute start-2 top-2 flex h-5 min-w-5 items-center justify-center rounded-full bg-gold px-1.5 text-[11px] font-bold text-white">
                    {ar(x.badge)}
                  </span>
                )}
                <span className="flex h-11 w-11 items-center justify-center rounded-full bg-gold/15 text-plum-800">
                  <Icon name={x.name} size={22} />
                </span>
                <span className="mt-1.5 block font-kufi text-sm font-bold text-plum-800">{x.label}</span>
                <span className="mt-0.5 block min-h-4 text-[10.5px] leading-tight text-silver-600">{x.sub}</span>
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

/* 🌤️ تحية الرأس: حسب وقت اليوم، وتحتها جملة تتبدّل كل يوم (ويغلبها قرب اللقاء) */
const DAILY_LINES = [
  "كل آية تحفظينها نور في قلبكِ",
  "خطوة اليوم تقرّبكِ من الختمة",
  "القليل الدائم خير من الكثير المنقطع",
  "وردكِ اليوم ينتظركِ",
  "من جدّ وجد، ومن حفظ ارتقى",
  "اليوم آية، وغداً سورة",
  "حفظكِ اليوم ذخركِ غداً",
  "ما أجمل أن يبدأ يومكِ بالقرآن",
  "المراجعة سرّ الثبات",
  "اجعلي للقرآن أول وقتكِ",
  "اللهم اجعل القرآن ربيع قلبي",
  "اللهم ارزقني تلاوته آناء الليل وأطراف النهار",
  "بارك الله حفظكِ وزادكِ نوراً",
  "ثبّتكِ الله ونفع بكِ",
  "جعلكِ الله من أهل القرآن",
  "﴿وَلَقَدْ يَسَّرْنَا الْقُرْآنَ لِلذِّكْرِ﴾",
  "﴿وَرَتِّلِ الْقُرْآنَ تَرْتِيلًا﴾",
  "«خيركم من تعلّم القرآن وعلّمه»",
  "«اقرؤوا القرآن فإنه يأتي يوم القيامة شفيعاً لأصحابه»",
  "«الماهر بالقرآن مع السفرة الكرام البررة»",
];
const dayNo = (d: Date) => Math.floor(new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() / 86400000);
function greeting(now: Date): { hello: string; line: string } {
  const h = now.getHours();
  const hello = h >= 4 && h < 12 ? "صباح الخير" : h >= 12 && h < 17 ? "طاب يومكِ" : h >= 17 && h < 22 ? "مساء النور" : "طابت ليلتكِ";
  return { hello, line: DAILY_LINES[((dayNo(now) % DAILY_LINES.length) + DAILY_LINES.length) % DAILY_LINES.length] };
}
/** موعد اللقاء القادم بالعدّ: اليوم · غداً · بعد كذا يوم (وما مضى تاريخه يُعرض كما هو) */
function meetWhen(date: Date): string {
  const d = dayNo(date) - dayNo(new Date());
  const on = formatSchedDate(date);
  if (d < 0) return `لقاؤكِ القادم، ${on}`;
  if (d === 0) return `لقاؤكِ اليوم، ${on}`;
  if (d === 1) return `لقاؤكِ غداً، ${on}`;
  const n = d === 2 ? "يومين" : d <= 10 ? `${ar(d)} أيام` : `${ar(d)} يوماً`;
  return `لقاؤكِ بعد ${n}، ${on}`;
}
/** لقاء اليوم أو الغد يغلب جملة اليوم */
function meetLine(date: Date | undefined): string | null {
  if (!date) return null;
  const diff = dayNo(date) - dayNo(new Date());
  return diff === 0 ? "اليوم لقاؤكِ، وفّقكِ الله" : diff === 1 ? "غداً لقاؤكِ، استعدّي له" : null;
}

const WELCOME_PHRASES = [
  "طوبى لكِ يا حاملة القرآن",
  "«خَيْرُكُم مَن تَعَلَّمَ القُرآنَ وعَلَّمَه»",
  "نوّرتِ الماهر ✨",
  "بوركتِ وبورك سعيكِ في حفظ كتاب الله",
];

/** شاشة ترحيب لطيفة تظهر لحظةً عند كل دخول للحافظة ثم تختفي */
function WelcomeSplash({ name }: { name: string }) {
  const [show, setShow] = useState(true);
  const [leaving, setLeaving] = useState(false);
  const [phrase] = useState(
    () => WELCOME_PHRASES[Math.floor(Math.random() * WELCOME_PHRASES.length)]
  );

  useEffect(() => {
    const t1 = setTimeout(() => setLeaving(true), 2200);
    const t2 = setTimeout(() => setShow(false), 2750);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, []);

  if (!show) return null;

  return (
    <div
      onClick={() => setLeaving(true)}
      className={`fixed inset-0 z-[60] flex flex-col items-center justify-center gap-3 bg-cream px-6 text-center transition-opacity duration-500 ${
        leaving ? "opacity-0" : "opacity-100"
      }`}
    >
      <div className="welcome-in flex flex-col items-center gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.png" alt="الماهر" className="h-20 w-auto" />
        <p className="font-kufi text-lg font-bold text-plum-600">حيّاكِ الله</p>
        <h1 className="font-kufi text-3xl font-bold text-plum-800">{name} 🌸</h1>
        <p className="mt-1 max-w-xs font-body text-base leading-relaxed text-plum-700">
          {phrase}
        </p>
      </div>
    </div>
  );
}

/** شاشة إقرار اللائحة: تقرّ الطالبة بكل بند قبل الدخول */
function TermsGate({
  student,
  onLogout,
}: {
  student: Student;
  onLogout: () => void;
}) {
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  // بعد الإقرار بكل البنود تظهر صفحة «تنبيه بخصوص التطبيق» ثم يُحفظ الإقرار
  const [step, setStep] = useState<"terms" | "notice">("terms");
  const doneCount = Object.values(checked).filter(Boolean).length;
  const allDone = doneCount >= TERMS.length;

  const agree = () => {
    if (!allDone) return;
    setStep("notice");
    window.scrollTo({ top: 0 });
  };

  const confirmNotice = () => {
    actions.updateStudent(student.id, {
      agreedAt: new Date().toISOString(),
      agreedVersion: TERMS_VERSION,
    });
  };

  if (step === "notice") {
    return (
      <main className="mx-auto flex min-h-dvh max-w-2xl flex-col justify-center px-4 py-10">
        <div className="mb-5 text-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.png" alt="الماهر" className="mx-auto mb-3 h-16 w-auto" />
          <p className="text-sm font-bold text-plum-600">
            ✓ تم الإقرار بجميع بنود اللائحة
          </p>
        </div>

        <div className="rounded-2xl border-2 border-amber-400 bg-amber-50 p-5">
          <p className="mb-3 text-center font-kufi text-lg font-bold text-amber-900">
            {APP_NOTICE.icon} {APP_NOTICE.title}
          </p>
          <ul className="grid list-disc gap-2 pe-5 ps-1">
            {APP_NOTICE.items.map((item, i) => (
              <li
                key={i}
                className="text-sm font-medium leading-relaxed text-amber-950 marker:text-amber-600"
              >
                {item}
              </li>
            ))}
          </ul>
        </div>

        <div className="mt-6">
          <PrimaryBtn onClick={confirmNotice}>فهمت، الدخول إلى التطبيق</PrimaryBtn>
        </div>
        <button
          type="button"
          onClick={() => setStep("terms")}
          className="mx-auto mt-4 block text-sm font-bold text-silver-600 underline"
        >
          → الرجوع إلى اللائحة
        </button>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-2xl px-4 pb-32 pt-10">
      <div className="mb-5 text-center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.png" alt="الماهر" className="mx-auto mb-3 h-16 w-auto" />
        <h1 className="font-kufi text-xl font-bold leading-snug text-plum-800">
          {TERMS_TITLE}
        </h1>
        <p className="mt-1 text-sm font-bold text-plum-600">{TERMS_SUBTITLE}</p>
        <p className="mt-3 rounded-xl bg-plum-50 px-4 py-2.5 text-sm font-bold text-plum-700">
          مرحباً {student.name} 🌸 — قبل الدخول، اطّلعي على اللائحة وأقرّي بكل بند
        </p>
      </div>

      <div className="grid gap-3">
        {TERMS.map((sec) => {
          const on = !!checked[sec.title];
          return (
            <div
              key={sec.title}
              className={`card rounded-2xl p-4 transition ${
                on ? "border-plum-500 bg-plum-50" : ""
              }`}
            >
              <p className="mb-2 font-kufi text-base font-bold text-plum-800">
                {sec.icon} {sec.title}
              </p>
              <ul className="mb-3 grid list-disc gap-1.5 pe-5 ps-1">
                {sec.items.map((item, i) => (
                  <li
                    key={i}
                    className="text-sm font-medium leading-relaxed text-ink marker:text-plum-500"
                  >
                    {item}
                  </li>
                ))}
              </ul>
              <button
                type="button"
                onClick={() =>
                  setChecked((c) => ({ ...c, [sec.title]: !c[sec.title] }))
                }
                className={`flex w-full items-center gap-2.5 rounded-xl border px-3 py-2.5 text-start transition ${
                  on
                    ? "border-plum-600 bg-white"
                    : "border-cream-dark bg-white"
                }`}
              >
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border-2 text-xs font-bold ${
                    on
                      ? "border-plum-600 bg-plum-600 text-white"
                      : "border-silver-400 text-transparent"
                  }`}
                >
                  ✓
                </span>
                <span className="text-sm font-bold text-plum-700">
                  أقرّ والتزم ببنود «{sec.title}»
                </span>
              </button>
            </div>
          );
        })}
      </div>

      <button
        type="button"
        onClick={onLogout}
        className="mx-auto mt-6 block text-sm font-bold text-silver-600 underline"
      >
        الدخول برمز آخر
      </button>

      {/* شريط الإقرار الثابت أسفل الشاشة */}
      <div className="glass-bar fixed inset-x-0 bottom-0 z-40 px-4 py-3">
        <div className="mx-auto max-w-2xl">
          <p className="mb-2 text-center text-xs font-bold text-plum-700">
            أقررتِ بـ {ar(doneCount)} من {ar(TERMS.length)} أقسام
          </p>
          <PrimaryBtn
            onClick={agree}
            className={allDone ? "" : "opacity-40"}
          >
            {allDone ? "أوافق وألتزم بجميع البنود" : "أقرّي بكل الأقسام للمتابعة"}
          </PrimaryBtn>
        </div>
      </div>
    </main>
  );
}

