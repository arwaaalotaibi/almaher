"use client";

import { useMemo, useState } from "react";
import {
  codeLink,
  codeMessage,
  halaqaTitle,
  isWithdrawn,
  teacherCodeLink,
  teacherCodeMessage,
  useApp,
  whatsappLink,
  type Student,
} from "@/lib/store";
import { Icon } from "@/components/icons";
import { StudentSheet } from "@/components/student-sheet";

/** توحيد الحروف للبحث: الهمزات والتاء المربوطة والألف المقصورة والتشكيل */
const norm = (s: string) =>
  s
    .replace(/[ً-ْـ]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

type Row = {
  key: string;
  kind: "student" | "teacher";
  name: string;
  sub: string;
  code: string;
  message: string;
  link: string;
  phone?: string;
  student?: Student;
};

const MAX = 8;

/** بحث الإدارة عن طالبة أو معلّمة بالاسم: يظهر رمز دخولها، مع نسخ رسالة الدخول أو إرسالها بالواتساب */
export function AccessSearch() {
  const { students, teachers, halaqas } = useApp();
  const [q, setQ] = useState("");
  const [copied, setCopied] = useState("");
  const [selected, setSelected] = useState<Student | null>(null);

  const rows = useMemo<Row[]>(() => {
    const hTitle = (id?: string) => {
      const h = halaqas.find((x) => x.id === id);
      return h ? halaqaTitle(h) : "";
    };
    const st: Row[] = students
      .filter((s) => !isWithdrawn(s) && s.code)
      .map((s) => {
        const t = teachers.find((x) => x.id === s.teacherId);
        return {
          key: `s-${s.id}`,
          kind: "student" as const,
          name: s.name,
          sub: [hTitle(s.halaqaId), t ? `المعلّمة ${t.name}` : ""].filter(Boolean).join("، "),
          code: s.code,
          message: codeMessage(s.name, s.code),
          link: codeLink(s.code),
          phone: s.phone,
          student: s,
        };
      });
    const te: Row[] = teachers
      .filter((t) => t.code)
      .map((t) => ({
        key: `t-${t.id}`,
        kind: "teacher" as const,
        name: t.name,
        sub: ["معلّمة", ...t.halaqaIds.map(hTitle).filter(Boolean)].join("، "),
        code: t.code as string,
        message: teacherCodeMessage(t.name, t.code as string),
        link: teacherCodeLink(t.code as string),
      }));
    return [...st, ...te];
  }, [students, teachers, halaqas]);

  const words = norm(q).split(" ").filter(Boolean);
  const active = words.join("").length >= 2;
  const found = active
    ? rows
        .filter((r) => {
          const n = norm(r.name);
          return words.every((w) => n.includes(w));
        })
        .sort((a, b) => {
          const sa = norm(a.name).startsWith(words[0]) ? 0 : 1;
          const sb = norm(b.name).startsWith(words[0]) ? 0 : 1;
          return sa - sb || a.name.localeCompare(b.name, "ar");
        })
    : [];
  const shown = found.slice(0, MAX);

  const copy = async (r: Row) => {
    try {
      await navigator.clipboard.writeText(r.message);
      setCopied(r.key);
      setTimeout(() => setCopied(""), 1800);
    } catch {
      window.prompt("انسخي الرابط:", r.link);
    }
  };

  return (
    <section className="mb-5">
      <label className="flex items-center gap-2 rounded-2xl border border-gold/40 bg-white px-4 py-3">
        <Icon name="search" size={18} className="shrink-0 text-gold" />
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="ابحثي باسم طالبة أو معلّمة لرمز دخولها"
          aria-label="بحث عن رمز الدخول بالاسم"
          className="min-w-0 flex-1 bg-transparent text-sm font-bold text-plum-800 outline-none placeholder:font-normal placeholder:text-silver-600"
        />
        {q && (
          <button type="button" onClick={() => setQ("")} className="shrink-0 text-xs font-bold text-silver-600">
            مسح
          </button>
        )}
      </label>

      {active && (
        <div className="mt-2 grid gap-2">
          {shown.length === 0 && (
            <p className="rounded-2xl bg-cream px-4 py-3 text-center text-xs font-bold text-silver-600">لا يوجد اسم مطابق</p>
          )}
          {shown.map((r) => (
            <div key={r.key} className="rounded-2xl border border-gold/30 bg-white px-4 py-3">
              <div className="flex items-start justify-between gap-3">
                <span className="min-w-0">
                  <span className="block truncate font-kufi text-base font-bold text-plum-800">{r.name}</span>
                  {r.sub && <span className="block text-[11px] text-silver-600">{r.sub}</span>}
                </span>
                <span className="shrink-0 rounded-xl bg-plum-50 px-3 py-1.5 text-center">
                  <span className="block text-[10px] font-bold text-silver-600">رمز الدخول</span>
                  <span dir="ltr" className="block text-base font-bold tracking-widest text-plum-800">
                    {r.code}
                  </span>
                </span>
              </div>
              <div className="mt-2.5 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => copy(r)}
                  className="rounded-full bg-plum-600 px-3.5 py-1.5 text-xs font-bold text-white"
                >
                  {copied === r.key ? "✓ نُسخت" : "نسخ رسالة الدخول"}
                </button>
                <a
                  href={whatsappLink(r.phone, r.message)}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-full bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white"
                >
                  واتساب
                </a>
                {r.student && (
                  <button
                    type="button"
                    onClick={() => setSelected(r.student ?? null)}
                    className="rounded-full bg-cream px-3.5 py-1.5 text-xs font-bold text-plum-700"
                  >
                    ورقتها
                  </button>
                )}
              </div>
            </div>
          ))}
          {found.length > MAX && (
            <p className="text-center text-[11px] font-bold text-silver-600">
              يوجد أكثر، أكملي كتابة الاسم ليقلّ العدد
            </p>
          )}
        </div>
      )}

      <StudentSheet
        student={selected ? (students.find((s) => s.id === selected.id) ?? selected) : null}
        onClose={() => setSelected(null)}
      />
    </section>
  );
}
