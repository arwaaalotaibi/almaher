"use client";

import Link from "next/link";
import { ALLOWED_ABSENCES, termAbsenceDates } from "@/lib/absence";
import { isWithdrawn, planConfirmMark, studentCountLabel, useApp } from "@/lib/store";
import { supabase } from "@/lib/supabase";
import { teacherFollowups } from "@/lib/followup";
import { GoldHeading, PlumHead, useHydrated } from "@/components/ui";
import { Icon, type IconName } from "@/components/icons";
import { useRole } from "@/components/auth-gate";
import { TeacherHome } from "@/components/teacher-home";
import { StudentHome } from "@/components/student-home";
import { AccessSearch } from "@/components/access-search";

export default function Home() {
  const role = useRole();
  const { halaqas, students: allStudents, support, recitations, teachers } = useApp();
  const students = allStudents.filter((s) => !isWithdrawn(s)); // 🚪 المنسحبات خارج العدّ والتنبيهات
  // طالبات بلغن الحدّ المسموح من الغياب (٣) أو تجاوزنه هذا الفصل
  const absenceAlerts = students.filter(
    (s) => termAbsenceDates(recitations, s.id, halaqas.find((h) => h.id === s.halaqaId)?.termStart).length >= ALLOWED_ABSENCES
  ).length;
  const hydrated = useHydrated();
  const newSupport = support.filter(
    (m) => m.status === "new" && m.kind !== "plan_edit" && m.kind !== "admin_msg"
  ).length;
  // طالبات أبلغن عن خطأ في خطة الفصل ولم تُعدَّل بعد
  const planIssues = students.filter(
    (st) => planConfirmMark(st, halaqas.find((h) => h.id === st.halaqaId), support) === "⚠️"
  ).length;

  // 👩‍🏫 معلّمات عليهن لقاءات ماضية لم تُسجَّل
  const teachersBehind =
    role === "admin" && hydrated
      ? teacherFollowups(teachers, halaqas, allStudents, recitations).filter((f) => f.missingCount > 0).length
      : 0;

  if (role === "teacher") return <TeacherHome />;
  if (role === "student") return <StudentHome />;

  type Tile = { href: string; icon: IconName; label: string; sub: string; badge?: number; tone?: "warn" | "alert" };
  const groups: { title: string; tiles: Tile[] }[] = [
    {
      title: "المتابعة",
      tiles: [
        { href: "/director", icon: "pulse", label: "نبض الماهر", sub: "السباق والتسميع والحضور" },
        { href: "/achievements", icon: "chart", label: "قوائم الإنجاز", sub: "المواظبات والمتقدمات" },
        { href: "/dashboard", icon: "layers", label: "لوحة المتابعة", sub: "نبض الحلقات وتصدير" },
        { href: "/absences", icon: "absent", label: "متابعة الغياب", sub: "مرة، مرتين، ٣ فأكثر", badge: absenceAlerts, tone: "alert" },
        { href: "/followup", icon: "users", label: "متابعة المعلّمات", sub: "من أكملت ومن ينقصها", badge: teachersBehind, tone: "alert" },
        { href: "/plans", icon: "clipboard", label: "تأكيد الخطط", sub: "من أكّدت ومن لها ملاحظة", badge: planIssues, tone: "warn" },
      ],
    },
    {
      title: "التحفيز",
      tiles: [
        { href: "/race", icon: "race", label: "سباق الحلقات", sub: "منافسة تلقائية" },
        { href: "/honor", icon: "medal", label: "لوحة الشرف", sub: "المتميزات والإعلان" },
        { href: "/membership", icon: "gem", label: "عضوية المتميزات", sub: "البطاقات والأرصدة" },
      ],
    },
    {
      title: "التواصل والمحتوى",
      tiles: [
        { href: "/announcements", icon: "megaphone", label: "الإشعارات", sub: "أرسلي للطالبات" },
        { href: "/support", icon: "chat", label: "الدعم والاقتراحات", sub: "رسائل الطالبات", badge: newSupport, tone: "alert" },
        { href: "/books", icon: "reading", label: "كتب القراءة", sub: "رفع الكتب" },
        { href: "/tajweed", icon: "tajweed", label: "التجويد", sub: "دروس وأسئلة" },
        { href: "/history", icon: "archive", label: "أرشيف السجلات", sub: "المحذوف والمعدّل" },
      ],
    },
  ];
  const ar = (n: number) => n.toLocaleString("ar-EG");

  return (
    <main className="mx-auto max-w-2xl px-4 pb-28">
      {/* رأس برقوقي بزخرفة ذهبية — كما في رئيسية الطالبة */}
      <PlumHead className="pb-32">
        <p className="text-xs text-white/80">حيّاكِ الله</p>
        <h1 className="font-kufi text-2xl font-bold">إدارة الماهر</h1>
        <p className="mt-2 text-[12.5px] font-bold text-[#e6cf9a]">جمعية الماهر بالقرآن وعلومه</p>
      </PlumHead>

      {/* بطاقة القوس: الشعار وخلاصة الحلقات */}
      <div className="relative mx-auto -mt-24 mb-5 w-[88%] max-w-sm rounded-b-3xl rounded-t-[140px] border border-gold/40 bg-white px-6 pb-4 pt-6 text-center shadow-lg">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.png" alt="جمعية الماهر بالقرآن وعلومه" className="mx-auto mb-1.5 h-16 w-auto" />
        <span className="block text-xs font-bold text-gold">حلقات التحفيظ</span>
        <span className="mt-1 block font-kufi text-lg font-bold text-plum-800">
          {hydrated ? `${halaqas.length === 1 ? "حلقة واحدة" : halaqas.length === 2 ? "حلقتان" : `${ar(halaqas.length)} ${halaqas.length <= 10 ? "حلقات" : "حلقة"}`}، ${studentCountLabel(students.length)}` : "…"}
        </span>
      </div>

      {/* بحث سريع عن رمز دخول طالبة أو معلّمة */}
      {hydrated && <AccessSearch />}

      {/* الحلقات */}
      <GoldHeading>الحلقات</GoldHeading>
      <div className="mb-5 grid gap-2.5">
        {halaqas.map((h) => {
          const count = students.filter((s) => s.halaqaId === h.id).length;
          return (
            <Link
              key={h.id}
              href={`/halaqa/${h.id}`}
              className="flex items-center justify-between gap-3 rounded-2xl border border-gold/30 bg-white px-4 py-3.5 transition active:scale-[0.99]"
            >
              <span className="flex min-w-0 items-center gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gold/15 text-plum-800">
                  <Icon name="mosque" size={22} />
                </span>
                <span className="min-w-0 text-start">
                  <span className="block truncate font-kufi text-base font-bold text-plum-800">{h.mosque}</span>
                  {h.day && <span className="block text-xs text-silver-600">حلقات {h.day}</span>}
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-1.5">
                <span className="rounded-full bg-plum-50 px-3 py-1 text-xs font-bold text-plum-800">
                  {hydrated ? studentCountLabel(count) : "…"}
                </span>
                <Icon name="chev" size={18} className="text-gold" />
              </span>
            </Link>
          );
        })}
      </div>

      {/* الأقسام: مربعات متساوية بأيقونات مرسومة */}
      {groups.map((g) => (
        <section key={g.title} className="mb-5">
          <GoldHeading>{g.title}</GoldHeading>
          <div className="grid grid-cols-3 gap-2.5">
            {g.tiles.map((x) => (
              <Link
                key={x.href}
                href={x.href}
                className="relative flex flex-col items-center justify-start rounded-2xl border border-gold/30 bg-white px-1 py-3 text-center transition active:scale-[0.98]"
              >
                {!!x.badge && (
                  <span
                    className={`absolute start-2 top-2 flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-bold text-white ${
                      x.tone === "warn" ? "bg-gold" : "bg-red-600"
                    }`}
                  >
                    {ar(x.badge)}
                  </span>
                )}
                <span className="flex h-11 w-11 items-center justify-center rounded-full bg-gold/15 text-plum-800">
                  <Icon name={x.icon} size={22} />
                </span>
                <span className="mt-1.5 block font-kufi text-sm font-bold text-plum-800">{x.label}</span>
                <span className="mt-0.5 block min-h-4 text-[10.5px] leading-tight text-silver-600">{x.sub}</span>
              </Link>
            ))}
          </div>
        </section>
      ))}

      <button
        type="button"
        onClick={async () => {
          await supabase.auth.signOut();
          window.location.reload();
        }}
        className="mx-auto mt-6 flex items-center gap-2 rounded-full border border-gold/30 bg-white px-5 py-2.5 font-kufi text-sm font-bold text-plum-700 transition active:scale-95"
      >
        <Icon name="logout" size={17} />
        تبديل الحساب أو تسجيل الخروج
      </button>

      <p className="mt-6 text-center text-xs text-silver-500">Maher.quran2</p>
    </main>
  );
}
