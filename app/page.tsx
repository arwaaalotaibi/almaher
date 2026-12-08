"use client";

import Link from "next/link";
import { ALLOWED_ABSENCES, termAbsenceDates } from "@/lib/absence";
import { isWithdrawn, planConfirmMark, studentCountLabel, useApp } from "@/lib/store";
import { supabase } from "@/lib/supabase";
import { teacherFollowups } from "@/lib/followup";
import { Ribbon, useHydrated } from "@/components/ui";
import { useRole } from "@/components/auth-gate";
import { TeacherHome } from "@/components/teacher-home";
import { StudentHome } from "@/components/student-home";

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

  return (
    <main className="mx-auto max-w-2xl px-4 pb-28 pt-10">
      {/* الترويسة — بأسلوب البوستر */}
      <div className="mb-2 text-center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/logo.png"
          alt="جمعية الماهر بالقرآن وعلومه"
          className="mx-auto mb-2 h-24 w-auto"
        />
      </div>

      <Ribbon className="my-6">حلقات التحفيظ</Ribbon>

      {/* بطاقات الحلقات */}
      <div className="grid gap-3">
        {halaqas.map((h) => {
          const count = students.filter((s) => s.halaqaId === h.id).length;
          return (
            <Link
              key={h.id}
              href={`/halaqa/${h.id}`}
              className="name-box flex items-center justify-between rounded-xl px-5 py-4 transition active:scale-[0.99]"
            >
              <span className="flex items-center gap-3">
                <span className="text-2xl">🕌</span>
                <span className="text-start">
                  <span className="block font-kufi text-lg font-semibold text-white">
                    {h.mosque}
                  </span>
                  {h.day && (
                    <span className="block text-xs font-bold text-white/75">
                      حلقات {h.day}
                    </span>
                  )}
                </span>
              </span>
              <span className="rounded-full bg-white/15 px-3 py-1 text-xs font-bold text-white">
                {hydrated ? studentCountLabel(count) : "…"}
              </span>
            </Link>
          );
        })}
      </div>

      {/* أقسام إضافية (البقية في الشريط السفلي) */}
      <div className="mt-6 grid grid-cols-2 gap-3">
        <Link
          href="/director"
          className="col-span-2 flex items-center justify-between gap-3 rounded-2xl bg-plum-800 px-5 py-4 text-white shadow-md transition active:scale-[0.98]"
        >
          <span>
            <span className="block font-kufi text-base font-bold">📈 نبض الماهر</span>
            <span className="block text-[11px] text-white/80">نتائج السباق · كمية التسميع · الحضور · من تحتاج متابعة</span>
          </span>
          <span className="text-xl">‹</span>
        </Link>
        <Link
          href="/achievements"
          className="col-span-2 flex items-center justify-between gap-3 rounded-2xl border border-plum-200 bg-plum-50 px-5 py-4 text-plum-800 shadow-sm transition active:scale-[0.98]"
        >
          <span>
            <span className="block font-kufi text-base font-bold">📊 قوائم الإنجاز</span>
            <span className="block text-[11px] text-plum-700">المواظبات · المتقدمات والمتأخرات عن الخطة · الأكثر حفظاً</span>
          </span>
          <span className="text-xl">‹</span>
        </Link>
        <Link
          href="/dashboard"
          className="card flex flex-col items-center gap-1.5 rounded-2xl py-4 transition active:scale-[0.97]"
        >
          <span className="text-2xl">📊</span>
          <span className="font-kufi text-sm font-bold text-plum-800">
            لوحة المتابعة
          </span>
          <span className="text-[11px] text-silver-600">نبض الحلقات + تصدير</span>
        </Link>
        <Link
          href="/announcements"
          className="card flex flex-col items-center gap-1.5 rounded-2xl py-4 transition active:scale-[0.97]"
        >
          <span className="text-2xl">📢</span>
          <span className="font-kufi text-sm font-bold text-plum-800">الإشعارات</span>
          <span className="text-[11px] text-silver-600">أرسلي للطالبات</span>
        </Link>
        <Link
          href="/honor"
          className="card flex flex-col items-center gap-1.5 rounded-2xl py-4 transition active:scale-[0.97]"
        >
          <span className="text-2xl">🏅</span>
          <span className="font-kufi text-sm font-bold text-plum-800">لوحة الشرف</span>
          <span className="text-[11px] text-silver-600">المتميزات والإعلان</span>
        </Link>
        <Link
          href="/membership"
          className="card flex flex-col items-center gap-1.5 rounded-2xl py-4 transition active:scale-[0.97]"
        >
          <span className="text-2xl">💎</span>
          <span className="font-kufi text-sm font-bold text-plum-800">عضوية المتميزات</span>
          <span className="text-[11px] text-silver-600">البطاقات والأرصدة</span>
        </Link>
        <Link
          href="/books"
          className="card flex flex-col items-center gap-1.5 rounded-2xl py-4 transition active:scale-[0.97]"
        >
          <span className="text-2xl">📚</span>
          <span className="font-kufi text-sm font-bold text-plum-800">كتب القراءة</span>
          <span className="text-[11px] text-silver-600">رفع PDF</span>
        </Link>
        <Link
          href="/tajweed"
          className="card flex flex-col items-center gap-1.5 rounded-2xl py-4 transition active:scale-[0.97]"
        >
          <span className="text-2xl">📿</span>
          <span className="font-kufi text-sm font-bold text-plum-800">التجويد</span>
          <span className="text-[11px] text-silver-600">دروس وأسئلة</span>
        </Link>
        <Link
          href="/race"
          className="card flex flex-col items-center gap-1.5 rounded-2xl py-4 transition active:scale-[0.97]"
        >
          <span className="text-2xl">🏆</span>
          <span className="font-kufi text-sm font-bold text-plum-800">سباق الحلقات</span>
          <span className="text-[11px] text-silver-600">منافسة تلقائية</span>
        </Link>
        <Link
          href="/plans"
          className="card relative flex flex-col items-center gap-1.5 rounded-2xl py-4 transition active:scale-[0.97]"
        >
          <span className="text-2xl">📋</span>
          <span className="font-kufi text-sm font-bold text-plum-800">تأكيد الخطط</span>
          <span className="text-[11px] text-silver-600">من أكّدت ومن لديها ملاحظة</span>
          {planIssues > 0 && (
            <span className="absolute end-3 top-3 flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-500 px-1 text-[10px] font-bold text-white">
              {planIssues.toLocaleString("ar-EG")}
            </span>
          )}
        </Link>
        <Link
          href="/absences"
          className="card relative flex flex-col items-center gap-1.5 rounded-2xl py-4 transition active:scale-[0.97]"
        >
          <span className="text-2xl">🚫</span>
          <span className="font-kufi text-sm font-bold text-plum-800">متابعة الغياب</span>
          <span className="text-[11px] text-silver-600">مرة، مرتين، ٣ فأكثر</span>
          {absenceAlerts > 0 && (
            <span className="absolute end-3 top-3 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">
              {absenceAlerts.toLocaleString("ar-EG")}
            </span>
          )}
        </Link>
        <Link
          href="/support"
          className="card relative flex flex-col items-center gap-1.5 rounded-2xl py-4 transition active:scale-[0.97]"
        >
          <span className="text-2xl">🛟</span>
          <span className="font-kufi text-sm font-bold text-plum-800">
            الدعم والاقتراحات
          </span>
          <span className="text-[11px] text-silver-600">رسائل الطالبات</span>
          {newSupport > 0 && (
            <span className="absolute end-3 top-3 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">
              {newSupport.toLocaleString("ar-EG")}
            </span>
          )}
        </Link>
        <Link
          href="/followup"
          className="card relative flex flex-col items-center gap-1.5 rounded-2xl py-4 transition active:scale-[0.97]"
        >
          <span className="text-2xl">👩‍🏫</span>
          <span className="font-kufi text-sm font-bold text-plum-800">متابعة المعلّمات</span>
          <span className="text-[11px] text-silver-600">من أكملت ومن ينقصها</span>
          {teachersBehind > 0 && (
            <span className="absolute end-3 top-3 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">
              {teachersBehind.toLocaleString("ar-EG")}
            </span>
          )}
        </Link>
        <Link
          href="/history"
          className="card relative flex flex-col items-center gap-1.5 rounded-2xl py-4 transition active:scale-[0.97]"
        >
          <span className="text-2xl">🗂️</span>
          <span className="font-kufi text-sm font-bold text-plum-800">أرشيف السجلات</span>
          <span className="text-[11px] text-silver-600">المحذوف والمعدّل واسترجاعه</span>
        </Link>
      </div>

      <button
        type="button"
        onClick={async () => {
          await supabase.auth.signOut();
          window.location.reload();
        }}
        className="mx-auto mt-8 block text-sm font-bold text-plum-700 underline"
      >
        🔄 تبديل الحساب / تسجيل الخروج
      </button>

      <p className="mt-6 text-center text-xs text-silver-500">
        📷 Maher.quran2
      </p>
    </main>
  );
}
