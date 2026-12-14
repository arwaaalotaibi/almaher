/* فحص قبل الرفع: يُشغّل حسابات شاشات الطالبة (التقدّم، الجدول، السباق، نافذة الفصل) على كل الطالبات
   الحقيقيات، ويفشل إن رمى حسابٌ خطأً أو أخرج رقماً غير سليم. يُشغَّل عبر scripts/check-real-data.sh
   (يجلب البيانات قراءةً فقط إلى مجلد مؤقت ثم يحذفه). لا يطبع أسماء ولا مقاطع — معرّفات مختصرة فقط. */
declare const require: (m: string) => { readFileSync(p: string, e: string): string };
declare const process: { argv: string[]; exit(c: number): never };
import { badgesFor, computeProgress } from "../lib/progress";
import { computeRace } from "../lib/points";
import { buildSchedule, currentSessionIndex, EMPTY_PLAN, starAllowed, type Halaqa, type RecitationLog, type RecitePart, type Student } from "../lib/store";

const { readFileSync } = require("fs");
const dir = process.argv[2];
const rows = (f: string) => (JSON.parse(readFileSync(`${dir}/${f}`, "utf8")).rows ?? []) as Record<string, unknown>[];

const part = (p: unknown): RecitePart => {
  const o = (p ?? {}) as Record<string, unknown>;
  return {
    status: o.status === "done" ? "done" : "none",
    fromSurah: (o.fromSurah as string) || undefined,
    fromAyah: (o.fromAyah as number) ?? undefined,
    toSurah: (o.toSurah as string) || undefined,
    toAyah: (o.toAyah as number) ?? undefined,
  };
};
const halaqas: Halaqa[] = rows("h.json").map((r) => ({
  id: r.id as string,
  mosque: (r.mosque as string) ?? "",
  day: (r.day as string) ?? "",
  termStart: (r.term_start as string) ?? "",
  termSessions: (r.term_sessions as number) ?? 0,
  sardDate: (r.sard_date as string) ?? "",
  examDate: (r.exam_date as string) ?? "",
})) as Halaqa[];
const students = rows("s.json").map((r) => ({
  id: r.id as string,
  name: "—",
  halaqaId: r.halaqa_id as string,
  teacherId: r.teacher_id as string,
  code: "",
  track: (r.track as string) ?? "hifz",
  plan: { ...EMPTY_PLAN, ...((r.plan as object) ?? {}) },
  sessions: [],
  goals: {},
  done: {},
})) as unknown as Student[];
const recitations = rows("r.json").map((r) => {
  const parts = (r.parts ?? {}) as Record<string, unknown>;
  const f = (r.faces ?? null) as Record<string, number> | null;
  return {
    id: r.id as string,
    studentId: r.student_id as string,
    date: String(r.log_date).slice(0, 10),
    attended: (r.attended as boolean) ?? true,
    tasmi: part(parts.tasmi),
    muraja: part(parts.muraja),
    tathbit: part(parts.tathbit),
    muraja2: parts.muraja2 ? part(parts.muraja2) : undefined,
    newCycle: parts.newCycle === true || undefined,
    star: parts.star === true || undefined,
    faces: f && (typeof f.tasmi === "number" || typeof f.muraja === "number" || typeof f.tathbit === "number")
      ? { ...f, tasmi: Number(f.tasmi) || 0, tathbit: Number(f.tathbit) || 0, muraja: Number(f.muraja) || 0 }
      : undefined,
  };
}) as unknown as RecitationLog[];
// كما في التطبيق: الأحدث أولاً
recitations.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));

const fin = (o: Record<string, unknown>, keys: string[]) => {
  for (const k of keys) if (!Number.isFinite(o[k] as number)) throw new Error(`${k}=${String(o[k])}`);
};
let bad = 0;
const fail = (id: string, e: unknown) => {
  bad++;
  if (bad <= 12) console.log("FAIL", id.slice(0, 6), (e as Error).message);
};

let withData = 0;
for (const st of students) {
  const h = halaqas.find((x) => x.id === st.halaqaId);
  try {
    const p = computeProgress(st, recitations, h) as unknown as Record<string, unknown> & ReturnType<typeof computeProgress>;
    if (p.hasData) withData++;
    fin(p, ["juz", "juzPct", "mushafPct", "pagesReached", "currentPage", "pagesToJuzEnd", "sessionsToJuzEnd", "streak", "personalBest", "aheadPages", "aheadMurPages", "termSessionsLeft", "termGoalJuz", "termGoalSurah"]);
    if (p.juz < 1 || p.juz > 30) throw new Error(`juz ${p.juz}`);
    if (p.juzPct < 0 || p.juzPct > 100) throw new Error(`juzPct ${p.juzPct}`);
    if (p.nextHifzFrom && !(p.nextHifzFrom.surah >= 1 && p.nextHifzFrom.surah <= 114 && p.nextHifzFrom.ayah >= 1)) throw new Error("nextHifzFrom");
    if (p.termPlan) fin(p.termPlan as unknown as Record<string, unknown>, ["pct", "remHifz", "remMur", "needHifz", "needMur", "meetingsLeft"]);
    badgesFor(p);
    if (h) {
      const sch = buildSchedule(h, st.plan);
      if (sch) {
        for (const r of sch) if (isNaN(new Date(r.date).getTime())) throw new Error("schedule date");
        currentSessionIndex(sch);
      }
      recitations.filter((r) => r.studentId === st.id && r.star).forEach((r) => starAllowed(h, r.date));
    }
  } catch (e) {
    fail(st.id, e);
  }
}

// السباق: لكل حلقة من بداية فصلها، ولكل الحلقات — مجموع نقاط سليم وترتيب متصل
let ranked = 0;
for (const h of [...halaqas, null]) {
  try {
    const race = computeRace(students, halaqas, recitations, [], [], { halaqaId: h?.id, sinceISO: h?.termStart || undefined });
    for (const e of race) fin(e as unknown as Record<string, unknown>, ["points", "faces", "attends", "rank"]);
    if (h) ranked += race.filter((e) => e.points > 0).length;
  } catch (e) {
    fail(h?.id ?? "all", e);
  }
}

console.log(JSON.stringify({ halaqas: halaqas.length, students: students.length, withData, sessions: recitations.length, ranked, bad }));
process.exit(bad ? 1 : 0);
