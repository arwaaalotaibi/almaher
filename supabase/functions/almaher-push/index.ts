// الماهر — إرسال إشعارات الجهاز (Web Push) من الخادم
//
// ثلاثة أنواع من الطلبات (POST بجسم JSON):
//   { kind: "announce", id }  إعلان جديد من الإدارة → لطالبات الحلقة المستهدفة (أو الكل)
//                             — يتطلب جلسة إدارة/معلّمة (Authorization: Bearer <jwt>)
//   { kind: "test" }          إشعار تجريبي لأجهزة الطالبة صاحبة الجلسة نفسها
//   { kind: "direct", student_id, body }  رسالة خاصة من الإدارة لطالبة واحدة (جلسة إدارة/معلّمة)
//   { kind: "session", date, items: [{ student_id, attended, hifz, tathbit, muraja }] }
//                             بعد اعتماد سجلّ اللقاء: تشجيع للحاضرة بما سمّعته، ورسالة متدرّجة للغائبة
//   { kind: "reminders" }     تذكير «لقاؤكِ غداً» لطالبات حلقات الغد — يُستدعى من
//                             المجدول (pg_cron) مع الترويسة x-cron-secret
//   { kind: "review_reminders" }  🏁 مراجعة الاختبار — ٧ م يومياً من المجدول: لمن لم تُتمّ هدف
//                             يومها في «مراجعتي» (أو لم تبدأ بعد)، من قبل الاختبار بـ٤٥ يوماً
//   ——— المعلّمات (v16: almaher_push_subs.teacher_id) ———
//   { kind: "teacher_test" }  إشعار تجريبي لأجهزة المعلّمة صاحبة الجلسة
//   { kind: "teacher_direct", teacher_id, body, title? }  رسالة من الإدارة لمعلّمة (جلسة إدارة)
//   { kind: "teacher_reminders" }  ٩ م يومياً من المجدول: لمن كان لها لقاء اليوم أو أمس
//                             ولم يكتمل تسجيله (الحلقات تنتهي ٧–٨ م)
//
// الأسرار (supabase secrets set): VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT, CRON_SECRET
// SUPABASE_URL و SUPABASE_SERVICE_ROLE_KEY تُوفَّر تلقائياً.

import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

type Sub = { endpoint: string; p256dh: string; auth: string; student_id: string; halaqa_id: string; teacher_id?: string };
const SUB_COLS = "endpoint,p256dh,auth,student_id,halaqa_id,teacher_id";
type Payload = { title: string; body: string; url?: string; tag?: string };

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const VAPID_PUBLIC = Deno.env.get("VAPID_PUBLIC_KEY") ?? "";
const VAPID_PRIVATE = Deno.env.get("VAPID_PRIVATE_KEY") ?? "";
const VAPID_SUBJECT = Deno.env.get("VAPID_SUBJECT") ?? "mailto:almaher@almahr.org";
const CRON_SECRET = Deno.env.get("CRON_SECRET") ?? "";

webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC, VAPID_PRIVATE);

const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

const WEEK_DAYS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];

/** ⚠️ PostgREST يُعيد ١٠٠٠ صف على الأكثر في الطلب الواحد — سجلّ التسميع تجاوزها في أكتوبر ٢٠٢٦
    فسقطت أحدث السجلات من حساب التذكير (ظهرت لقاءات مسجّلة «ناقصة»). نجلب على دفعات حتى آخرها. */
async function fetchAllRows<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>
): Promise<T[]> {
  const out: T[] = [];
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) return out;
  }
}
/** كل سجلات التسميع (طالبة/تاريخ) — مرتّبة ليثبت التقسيم */
const allSessionKeys = () =>
  fetchAllRows<{ student_id: string; log_date: string }>((f, t) =>
    admin.from("almaher_sessions").select("student_id, log_date").order("log_date").order("student_id").order("id").range(f, t)
  );
const ar = (n: number) => n.toLocaleString("ar-EG");

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...cors },
  });
const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "access-control-allow-methods": "POST, OPTIONS",
};

/** إرسال حمولة إلى مجموعة اشتراكات، مع حذف الاشتراكات الميتة (410/404)
    والاشتراكات بمفتاح VAPID قديم (401/403 من خادم الدفع) — التطبيق يعيد الاشتراك تلقائياً عند فتحه */
async function sendTo(
  subs: Sub[],
  payload: Payload
): Promise<{ sent: number; removed: number; failed: number; errors: string[] }> {
  let sent = 0;
  let removed = 0;
  let failed = 0;
  const errors: string[] = [];
  const body = JSON.stringify(payload);
  await Promise.all(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          body,
          { TTL: 60 * 60 * 12 }
        );
        sent++;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410 || code === 401 || code === 403) {
          await admin.from("almaher_push_subs").delete().eq("endpoint", s.endpoint);
          removed++;
        } else failed++;
        errors.push(`${code ?? "?"} ${(e as Error).message ?? ""}`.slice(0, 120));
        console.error("push failed", s.student_id, code, (e as Error).message);
      }
    })
  );
  return { sent, removed, failed, errors };
}

/** دور صاحبة الجلسة (admin / teacher / student / null) ومعرّف الطالبة إن وُجد */
async function whoIs(
  req: Request
): Promise<{ role: string | null; studentId: string | null; teacherId: string | null }> {
  const auth = req.headers.get("authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return { role: null, studentId: null, teacherId: null };
  const user = createClient(SUPABASE_URL, Deno.env.get("SUPABASE_ANON_KEY") ?? SERVICE_KEY, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false },
  });
  const [{ data: role }, { data: sid }, { data: tid }] = await Promise.all([
    user.rpc("almaher_role"),
    user.rpc("almaher_my_student"),
    user.rpc("almaher_my_teacher"),
  ]);
  return {
    role: typeof role === "string" ? role : null,
    studentId: typeof sid === "string" && sid ? sid : null,
    teacherId: typeof tid === "string" && tid ? tid : null,
  };
}

/** تاريخ yyyy-mm-dd بتوقيت الكويت (UTC+3)، مع إزاحة بالأيام */
function kuwaitDay(offsetDays = 0): string {
  const t = new Date(Date.now() + 3 * 60 * 60 * 1000 + offsetDays * 24 * 60 * 60 * 1000);
  return t.toISOString().slice(0, 10);
}

/** تواريخ لقاءات الفصل لحلقة: أول يوم موافق ليومها في/بعد البداية، ثم أسبوعياً — مطابق لـ buildSchedule */
function sessionDates(h: { day: string; term_start: string | null; term_sessions: number | null }): string[] {
  const dow = WEEK_DAYS.indexOf(h.day);
  if (!h.term_start || dow < 0) return [];
  const first = new Date(h.term_start + "T00:00:00Z");
  while (first.getUTCDay() !== dow) first.setUTCDate(first.getUTCDate() + 1);
  const n = h.term_sessions || 0;
  return Array.from({ length: n }, (_, i) =>
    new Date(first.getTime() + i * 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  );
}

/** اليوم بتوقيت الكويت (UTC+3) */
function todayKuwait(): string {
  return new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
}
const segText = (n: number): string =>
  n === 1 ? "مقطع واحد" : n === 2 ? "مقطعان" : n >= 3 && n <= 10 ? `${ar(n)} مقاطع` : `${ar(n)} مقطعاً`;
const dayText = (n: number): string =>
  n === 1 ? "يوم واحد" : n === 2 ? "يومان" : n >= 3 && n <= 10 ? `${ar(n)} أيام` : `${ar(n)} يوماً`;

/** يوم الغد بتوقيت الكويت (UTC+3) */
function tomorrowKuwait(): { iso: string; weekday: number } {
  const now = new Date(Date.now() + 3 * 60 * 60 * 1000);
  const t = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  return { iso: t.toISOString().slice(0, 10), weekday: t.getUTCDay() };
}


/** «وجه»، «وجه ونصف»، «وجهان وربع»، «٣ أوجه» — نسخة مطابقة لـ lib/faces.ts */
function facesText(n: number): string {
  const q = Math.round(Math.max(0, n) * 4) / 4;
  const whole = Math.floor(q);
  const frac = ({ "0.25": "ربع", "0.5": "نصف", "0.75": "ثلاثة أرباع" } as Record<string, string>)[String(q - whole)] ?? "";
  if (whole === 0) return frac ? `${frac} وجه` : "٠ وجه";
  const base = whole === 1 ? "وجه" : whole === 2 ? "وجهان" : whole <= 10 ? `${ar(whole)} أوجه` : `${ar(whole)} وجهاً`;
  return frac ? `${base} و${frac}` : base;
}

/** لائحة الغياب: المسموح ٣ غيابات في الفصل — نسخة مطابقة لـ lib/absence.ts في التطبيق */
const ALLOWED_ABSENCES = 3;
const ORD = ["", "الأول", "الثاني", "الثالث", "الرابع", "الخامس", "السادس"];
function absenceMessage(name: string, n: number): { title: string; body: string } {
  const who = name ? ` يا ${name}` : "";
  if (n <= 1) {
    return {
      title: `افتقدناكِ${who} 🤍`,
      body: "سُجّل لكِ غياب عن حلقة اليوم،\nافتقد مجلسُ القرآن حضوركِ 🤍",
    };
  }
  if (n < ALLOWED_ABSENCES) {
    return {
      title: `افتقدناكِ مرة أخرى${who} 🤍`,
      body: "افتقدناكِ في مجلس القرآن، وننتظر حضوركِ القادم بشوق 🤍",
    };
  }
  if (n === ALLOWED_ABSENCES) {
    return {
      title: `تنبيه: الغياب الثالث${who} 🤍`,
      body: "سُجّل لكِ الغياب الثالث، ونودّ التنبيه بأنه آخر غياب مسموح.\nننتظر حضوركِ القادم بكل ودّ 🤍",
    };
  }
  return {
    title: `تجاوزتِ الغياب المسموح${who} ⚠️`,
    body: `هذا غيابكِ ${ORD[n] ?? `رقم ${ar(n)}`} هذا الفصل، والمسموح ${ar(ALLOWED_ABSENCES)} فقط. يُرجى التواصل مع الإدارة في أقرب وقت`,
  };
}
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  if (!VAPID_PUBLIC || !VAPID_PRIVATE) return json({ error: "VAPID keys missing" }, 500);

  let body: { kind?: string; id?: string } = {};
  try {
    body = await req.json();
  } catch {
    /* جسم فارغ */
  }

  // ---------- تذكير الغد (من المجدول) ----------
  if (body.kind === "reminders") {
    if (!CRON_SECRET || req.headers.get("x-cron-secret") !== CRON_SECRET) {
      return json({ error: "forbidden" }, 403);
    }
    const { iso, weekday } = tomorrowKuwait();
    // لا نكرّر تذكير اليوم نفسه
    const { data: last } = await admin.from("almaher_settings").select("value").eq("key", "push_reminder_last").maybeSingle();
    if (last?.value?.day === iso) return json({ ok: true, skipped: "already sent", day: iso });

    const dayName = WEEK_DAYS[weekday];
    const { data: halaqas } = await admin
      .from("almaher_halaqas")
      .select("id, mosque, day, term_start, term_sessions")
      .eq("day", dayName);
    const active = (halaqas ?? []).filter((h) => {
      if (!h.term_start) return false;
      const start = new Date(h.term_start + "T00:00:00Z").getTime();
      const t = new Date(iso + "T00:00:00Z").getTime();
      if (t < start) return false;
      const weeks = Math.round((t - start) / (7 * 24 * 60 * 60 * 1000));
      return !h.term_sessions || weeks < h.term_sessions;
    });
    if (active.length === 0) return json({ ok: true, halaqas: 0, day: iso });

    const ids = active.map((h) => h.id);
    const [{ data: subs }, { data: students }] = await Promise.all([
      admin.from("almaher_push_subs").select("endpoint,p256dh,auth,student_id,halaqa_id").in("halaqa_id", ids),
      admin.from("almaher_students").select("id, name, plan").in("halaqa_id", ids),
    ]);
    const planOf = new Map((students ?? []).map((s) => [s.id, s.plan ?? {}]));
    let sent = 0;
    let removed = 0;
    for (const s of subs ?? []) {
      const p = planOf.get(s.student_id) as { hifz?: number; murajaah?: number; withdrawnAt?: string } | undefined;
      if (p?.withdrawnAt) continue; // 🚪 منسحبة
      const parts: string[] = [];
      if (p?.hifz) parts.push(`📖 حفظ ${ar(p.hifz)}`);
      if (p?.murajaah) parts.push(`🔁 مراجعة ${ar(p.murajaah)}`);
      const r = await sendTo([s], {
        title: `لقاؤكِ غداً ${dayName} 🌙`,
        body: parts.length ? `المطلوب: ${parts.join(" · ")} — راجعي وردكِ في التطبيق` : "راجعي وردكِ في التطبيق واستعدّي للتسميع",
        url: "/",
        tag: `reminder-${iso}`,
      });
      sent += r.sent;
      removed += r.removed;
    }
    await admin.from("almaher_settings").upsert({ key: "push_reminder_last", value: { day: iso, sent }, updated_at: new Date().toISOString() });
    return json({ ok: true, day: iso, halaqas: ids.length, sent, removed });
  }


  // ---------- 🏁 تذكير مراجعة الاختبار (من المجدول، ٧ م) ----------
  // يقرأ ما حفظته الطالبة في «مراجعتي» (almaher_annotations · book_id = exam-review):
  // dates[اليوم] = هدفها بالمقاطع، log[اليوم].n = ما أتمّته. من أتمّت هدفها أو يومها راحة لا تُذكَّر.
  if (body.kind === "review_reminders") {
    if (!CRON_SECRET || req.headers.get("x-cron-secret") !== CRON_SECRET) {
      return json({ error: "forbidden" }, 403);
    }
    const iso = todayKuwait();
    const { data: last } = await admin.from("almaher_settings").select("value").eq("key", "push_review_last").maybeSingle();
    if (last?.value?.day === iso) return json({ ok: true, skipped: "already sent", day: iso });

    const { data: halaqas } = await admin.from("almaher_halaqas").select("id, exam_date");
    const leftOf = new Map<string, { exam: string; left: number }>();
    for (const h of halaqas ?? []) {
      if (!h.exam_date) continue;
      const left = Math.round((new Date(h.exam_date + "T00:00:00Z").getTime() - new Date(iso + "T00:00:00Z").getTime()) / 86400000);
      if (left >= 1 && left <= 45) leftOf.set(h.id, { exam: h.exam_date, left });
    }
    const ids = [...leftOf.keys()];
    if (ids.length === 0) return json({ ok: true, halaqas: 0, day: iso });

    const [{ data: subs }, { data: students }, blobs] = await Promise.all([
      admin.from("almaher_push_subs").select("endpoint,p256dh,auth,student_id,halaqa_id").in("halaqa_id", ids).neq("student_id", ""),
      admin.from("almaher_students").select("id, halaqa_id, plan").in("halaqa_id", ids),
      fetchAllRows<{ student_id: string; data: Record<string, unknown> | null }>((f, t) =>
        admin.from("almaher_annotations").select("student_id, data").eq("book_id", "exam-review").order("id").range(f, t)
      ),
    ]);
    const stOf = new Map((students ?? []).map((s) => [s.id, s]));
    const blobOf = new Map(blobs.map((b) => [b.student_id, b.data ?? {}]));
    let sent = 0;
    let removed = 0;
    let skipped = 0;
    for (const s of subs ?? []) {
      const st = stOf.get(s.student_id);
      const info = st ? leftOf.get(st.halaqa_id) : undefined;
      if (!st || !info || (st.plan as { withdrawnAt?: string } | null)?.withdrawnAt) continue;
      const b = blobOf.get(s.student_id) as
        | { exam?: string; started?: boolean; dates?: Record<string, number>; log?: Record<string, { n?: number }> }
        | undefined;
      const mine = b && b.exam === info.exam && b.started ? b : null;
      let text = "";
      if (!mine) {
        // لم تبدأ: تذكير كل ثلاثة أيام، ثم يومياً في آخر ثلاثة
        if (info.left > 3 && info.left % 3 !== 0) {
          skipped++;
          continue;
        }
        text = "افتحي «مراجعتي» ورتّبي مراجعتكِ للاختبار بضغطة واحدة";
      } else {
        const goal = Number(mine.dates?.[iso]);
        const doneN = Math.floor((Number(mine.log?.[iso]?.n) || 0) + 1e-6);
        // بلا هدف محدَّد لهذا اليوم، أو يوم راحة، أو أتمّت هدفها: لا تذكير
        if (!Number.isFinite(goal) || goal <= 0 || doneN >= goal) {
          skipped++;
          continue;
        }
        text = doneN > 0 ? `هدف اليوم ${segText(goal)} وأتممتِ ${ar(doneN)}، أكملي ما بقي 💪` : `هدف اليوم ${segText(goal)}، ابدئي ولو بمقطع واحد 💪`;
      }
      const r = await sendTo([s], {
        title: info.left === 1 ? "🏁 اختباركِ غداً" : `🏁 باقي ${dayText(info.left)} على الاختبار`,
        body: text,
        url: "/",
        tag: `review-${iso}`,
      });
      sent += r.sent;
      removed += r.removed;
    }
    await admin.from("almaher_settings").upsert({ key: "push_review_last", value: { day: iso, sent, skipped }, updated_at: new Date().toISOString() });
    return json({ ok: true, day: iso, halaqas: ids.length, sent, skipped, removed });
  }

  // ---------- 🔔 تذكير المعلّمات (من المجدول، ٩ م) ----------
  if (body.kind === "teacher_reminders") {
    if (!CRON_SECRET || req.headers.get("x-cron-secret") !== CRON_SECRET) {
      return json({ error: "forbidden" }, 403);
    }
    const today = kuwaitDay(0);
    const yesterday = kuwaitDay(-1);
    // 🧪 dry: يحسب الرسائل ويعيدها دون إرسال ودون تسجيل «أُرسل اليوم» (للتحقق من الإدارة)
    const dry = (body as { dry?: boolean }).dry === true;
    const { data: last } = await admin.from("almaher_settings").select("value").eq("key", "push_teacher_reminder_last").maybeSingle();
    if (!dry && last?.value?.day === today) return json({ ok: true, skipped: "already sent", day: today });

    const [{ data: subsAll }, { data: teachers }, { data: halaqas }, { data: students }, { data: shareRow }, logs] =
      await Promise.all([
        admin.from("almaher_push_subs").select(SUB_COLS).neq("teacher_id", ""),
        admin.from("almaher_teachers").select("id, name"),
        admin.from("almaher_halaqas").select("id, mosque, day, term_start, term_sessions"),
        admin.from("almaher_students").select("id, halaqa_id, teacher_id, plan"),
        admin.from("almaher_settings").select("value").eq("key", "teacher_shares").maybeSingle(),
        allSessionKeys(),
      ]);
    const shares = (shareRow?.value ?? {}) as Record<string, string[]>;
    const logged = new Set((logs ?? []).map((l) => `${l.student_id}|${l.log_date}`));
    const active = (students ?? []).filter((s) => !(s.plan as { withdrawnAt?: string } | null)?.withdrawnAt);
    let sent = 0;
    let removed = 0;
    let teachersNotified = 0;
    const preview: { teacher: string; subs: number; title: string; body: string }[] = [];
    for (const t of teachers ?? []) {
      const mine = (subsAll ?? []).filter((s) => s.teacher_id === t.id);
      if (!mine.length && !dry) continue;
      const tids = new Set([t.id, ...(shares[t.id] ?? [])]); // 👭 الحلقة المشتركة
      const hers = active.filter((s) => tids.has(s.teacher_id));
      const lines: string[] = [];
      let older = 0;
      let anyToday = false;
      for (const h of halaqas ?? []) {
        const list = hers.filter((s) => s.halaqa_id === h.id);
        if (!list.length) continue;
        for (const d of sessionDates(h)) {
          if (d > today) break;
          const miss = list.filter((s) => !logged.has(`${s.id}|${d}`)).length;
          if (!miss) continue;
          if (d === today || d === yesterday) {
            if (d === today) anyToday = true;
            lines.push(
              `${d === today ? "لقاء اليوم" : "لقاء أمس"} — ${h.mosque}: باقي ${ar(miss)} من ${ar(list.length)} طالبة`
            );
          } else if (d < yesterday) older += miss;
        }
      }
      if (!lines.length) continue; // لا لقاء اليوم/أمس ناقص — لا إزعاج
      if (older) lines.push(`وعليكِ ${ar(older)} سجلاً من لقاءات سابقة — سجّلي الأقدم أولاً 🔒`);
      const msg = {
        title: anyToday ? `📋 أبلة ${t.name}، تسجيل لقاء اليوم` : `📋 أبلة ${t.name}، لقاء أمس ما زال ناقصاً`,
        body: lines.join("\n"),
        url: "/",
        tag: `teacher-reminder-${today}`,
      };
      if (dry) {
        preview.push({ teacher: t.name, subs: mine.length, title: msg.title, body: msg.body });
        continue;
      }
      const r = await sendTo(mine, msg);
      sent += r.sent;
      removed += r.removed;
      teachersNotified++;
    }
    if (dry) return json({ ok: true, dry: true, day: today, sessions: logs.length, preview });
    await admin
      .from("almaher_settings")
      .upsert({ key: "push_teacher_reminder_last", value: { day: today, sent }, updated_at: new Date().toISOString() });
    return json({ ok: true, day: today, teachers: teachersNotified, sent, removed });
  }
  // ---------- بقية الأنواع تحتاج جلسة ----------
  const who = await whoIs(req);

  if (body.kind === "teacher_test") {
    if (!who.teacherId) return json({ error: "not a teacher" }, 403);
    const { data: subs } = await admin.from("almaher_push_subs").select(SUB_COLS).eq("teacher_id", who.teacherId);
    const r = await sendTo(subs ?? [], {
      title: "الماهر 🌸",
      body: "إشعاراتكِ تعمل بنجاح — سيصلكِ هنا تذكير تسجيل اللقاءات الناقصة",
      url: "/",
      tag: "teacher-test",
    });
    return json({ ok: true, ...r });
  }

  if (body.kind === "teacher_direct") {
    if (who.role !== "admin") return json({ error: "forbidden" }, 403);
    const b = body as { teacher_id?: string; body?: string; title?: string };
    if (!b.teacher_id || !b.body) return json({ error: "teacher_id and body required" }, 400);
    const { data: subs } = await admin.from("almaher_push_subs").select(SUB_COLS).eq("teacher_id", b.teacher_id);
    const text = String(b.body);
    const r = await sendTo(subs ?? [], {
      title: b.title || "✉️ رسالة من الإدارة",
      body: text.length > 300 ? text.slice(0, 297) + "…" : text,
      url: "/",
      tag: `teacher-direct-${Date.now()}`,
    });
    return json({ ok: true, devices: (subs ?? []).length, ...r });
  }

  if (body.kind === "test") {
    if (!who.studentId) return json({ error: "not a student" }, 403);
    const { data: subs } = await admin
      .from("almaher_push_subs")
      .select("endpoint,p256dh,auth,student_id,halaqa_id")
      .eq("student_id", who.studentId);
    const r = await sendTo(subs ?? [], {
      title: "الماهر 🌸",
      body: "إشعاراتكِ تعمل بنجاح — ستصلكِ التذكيرات والإعلانات هنا",
      url: "/",
      tag: "test",
    });
    return json({ ok: true, ...r });
  }

  if (body.kind === "announce") {
    if (who.role !== "admin" && who.role !== "teacher") return json({ error: "forbidden" }, 403);
    if (!body.id) return json({ error: "id required" }, 400);
    const { data: a } = await admin
      .from("almaher_announcements")
      .select("id, body, halaqa_id, type, show_at")
      .eq("id", body.id)
      .maybeSingle();
    if (!a) return json({ error: "not found" }, 404);
    if (a.show_at && new Date(a.show_at).getTime() > Date.now() + 60_000) {
      return json({ ok: true, skipped: "scheduled for later" });
    }
    let q = admin.from("almaher_push_subs").select(SUB_COLS);
    if (a.halaqa_id) q = q.eq("halaqa_id", a.halaqa_id);
    const [{ data: subsAll }, { data: withdrawn }] = await Promise.all([
      q,
      admin.from("almaher_students").select("id").not("plan->>withdrawnAt", "is", null),
    ]);
    const gone = new Set((withdrawn ?? []).map((x) => x.id as string));
    // 🚪 المنسحبات لا يصلهن الإعلان، واشتراكات المعلّمات خارج إعلانات الطالبات
    const subs = (subsAll ?? []).filter((s) => !gone.has(s.student_id) && !s.teacher_id);
    const title = a.type === "important" ? "⚠️ إعلان مهم من الماهر" : a.type === "reminder" ? "⏰ تذكير من الماهر" : "📢 إعلان من الماهر";
    const text = String(a.body ?? "");
    const r = await sendTo(subs ?? [], {
      title,
      body: text.length > 140 ? text.slice(0, 137) + "…" : text,
      url: "/",
      tag: `announce-${a.id}`,
    });
    return json({ ok: true, ...r });
  }

  if (body.kind === "direct") {
    if (who.role !== "admin" && who.role !== "teacher") return json({ error: "forbidden" }, 403);
    const b = body as { student_id?: string; body?: string };
    if (!b.student_id || !b.body) return json({ error: "student_id and body required" }, 400);
    const { data: subs } = await admin
      .from("almaher_push_subs")
      .select("endpoint,p256dh,auth,student_id,halaqa_id")
      .eq("student_id", b.student_id);
    const text = String(b.body);
    const r = await sendTo(subs ?? [], {
      title: "✉️ رسالة خاصة من الإدارة",
      body: text.length > 140 ? text.slice(0, 137) + "…" : text,
      url: "/",
      tag: `direct-${Date.now()}`,
    });
    return json({ ok: true, ...r });
  }

  if (body.kind === "session") {
    if (who.role !== "admin" && who.role !== "teacher") return json({ error: "forbidden" }, 403);
    const b = body as {
      date?: string;
      items?: { student_id: string; attended: boolean; hifz?: number; tathbit?: number; muraja?: number; absences?: number; star?: boolean }[];
    };
    const items = (b.items ?? []).filter((x) => x && x.student_id);
    if (items.length === 0) return json({ error: "items required" }, 400);
    const ids = items.map((x) => x.student_id);
    // (لا مفتاح أجنبي بين الطالبات والحلقات — نقرأ الحلقات على حدة بدل التضمين)
    const [{ data: subs }, { data: students }, { data: absences }, { data: halaqasAll }] = await Promise.all([
      admin.from("almaher_push_subs").select("endpoint,p256dh,auth,student_id,halaqa_id").in("student_id", ids),
      admin.from("almaher_students").select("id, name, halaqa_id").in("id", ids),
      fetchAllRows<{ student_id: string; log_date: string }>((f, t) =>
        admin.from("almaher_sessions").select("student_id, log_date").in("student_id", ids).eq("attended", false).order("log_date").order("id").range(f, t)
      ).then((data) => ({ data })),
      admin.from("almaher_halaqas").select("id, term_start"),
    ]);
    const termStartOf = new Map((halaqasAll ?? []).map((h) => [h.id, String(h.term_start ?? "")]));
    const nameOf = new Map((students ?? []).map((s) => [s.id, s.name as string]));
    const termOf = new Map((students ?? []).map((s) => [s.id, termStartOf.get(s.halaqa_id) ?? ""]));
    // عدد غيابات الفصل (بما فيها اللقاء الحالي المعتمَد الآن)
    const absCount = new Map<string, number>();
    for (const a of absences ?? []) {
      const t = termOf.get(a.student_id) ?? "";
      if (!t || a.log_date >= t) absCount.set(a.student_id, (absCount.get(a.student_id) ?? 0) + 1);
    }
    const PRAISE = [
      "ما شاء الله تبارك الله 🌟 استمرّي، فكل وجه تحفظينه نور لكِ",
      "أحسنتِ وبوركتِ 🌸 «خيركم من تعلّم القرآن وعلّمه»",
      "طوبى لكِ يا حاملة القرآن 💛 لقاء اليوم أُنجز، ووردكِ القادم بانتظاركِ",
      "بارك الله في حفظكِ وثبّته في صدركِ 🤍 راجعي وردكِ غداً ليبقى راسخاً",
    ];
    const seed = (b.date ?? "").split("-").join("").length + items.length;
    let sent = 0;
    let removed = 0;
    let failed = 0;
    const errors: string[] = [];
    for (const it of items) {
      const name = nameOf.get(it.student_id) ?? "";
      const mine = (subs ?? []).filter((s) => s.student_id === it.student_id);
      if (mine.length === 0) continue;
      let title: string;
      let text: string;
      if (it.attended) {
        const parts: string[] = [];
        if (it.hifz) parts.push(`📖 حفظ ${facesText(it.hifz)}`);
        if (it.tathbit) parts.push(`📌 تثبيت ${facesText(it.tathbit)}`);
        if (it.muraja) parts.push(`🔁 مراجعة ${facesText(it.muraja)}`);
        const praise = PRAISE[(seed + it.student_id.charCodeAt(0)) % PRAISE.length];
        title = it.star
          ? name ? `⭐ أنتِ من الماهرات اليوم يا ${name}!` : "⭐ أنتِ من الماهرات اليوم!"
          : name ? `أحسنتِ يا ${name} ✅` : "أحسنتِ ✅";
        text = (parts.length ? `سمّعتِ اليوم: ${parts.join(" · ")}
` : "") + praise;
      } else {
        // تدرّج حسب ترتيب الغياب هذا الفصل (المسموح ٣ — لائحة الإدارة ١٧ سبتمبر ٢٠٢٦):
        // نأخذ الأكبر من عدّ الخادم وعدّ الشاشة (it.absences) لأن السجل قد لا يكون مكتوباً بعد
        const n = Math.max(1, absCount.get(it.student_id) ?? 0, it.absences ?? 0);
        const m = absenceMessage(name, n);
        title = m.title;
        text = m.body;
      }
      const r = await sendTo(mine, { title, body: text, url: "/", tag: `session-${b.date ?? "x"}` });
      sent += r.sent;
      removed += r.removed;
      failed += r.failed;
      errors.push(...r.errors);
    }
    return json({ ok: true, sent, removed, failed, errors, students: items.length });
  }

  return json({ error: "unknown kind" }, 400);
});
