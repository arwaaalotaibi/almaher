"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Sheet, inputCls } from "./ui";
import {
  claimCard,
  cleanToken,
  clearPendingCard,
  loadMyMembership,
  peekPendingCard,
  prettyToken,
  type ClaimResult,
  type LedgerRow,
  type Member,
} from "@/lib/membership";

/* ================== 💎 عضوية المتميزات — جهة الطالبة ==================
   • بطاقة فُتح رابطها (?card=) تُفعَّل هنا بعد دخول الطالبة، ثم لحظة ترحيب.
   • العضوة ترى شريطاً ذهبياً برصيدها يفتح بطاقتها وحركات رصيدها.
   • «عندي بطاقة عضوية» في الإعدادات: تصوير باركود البطاقة من داخل التطبيق أو إدخال
     رمزها يدوياً (التطبيق المثبّت على الآيفون منفصل عن Safari، فكاميرا الجوال تفتح
     الباركود في متصفح لم تدخل فيه الطالبة). */

const ar = (n: number) => n.toLocaleString("ar-EG");
const GOLD = "#c9a96a";
const CARD_BG = "linear-gradient(135deg,#3b2531 0%,#5d3f4e 55%,#7d5a6c 100%)";

const CLAIM_ERR: Partial<Record<ClaimResult["status"], string>> = {
  used: "هذه البطاقة مستخدمة من قبل",
  void: "هذه البطاقة ملغاة، تواصلي مع الإدارة",
  invalid: "رمز البطاقة غير صحيح",
  mine: "هذه بطاقتكِ وقد فعّلتِها من قبل 🌸",
  no_student: "ادخلي برمزكِ أولاً ثم افتحي البطاقة",
  error: "تعذّر الاتصال، حاولي لاحقاً",
};

interface Mine {
  member: Member;
  balance: number;
  ledger: LedgerRow[];
}

export function Membership({
  studentId,
  name,
  enabled,
  codeOpen,
  onCodeClose,
}: {
  studentId: string;
  name: string;
  /** لا تظهر لحظة الترحيب فوق اللائحة أو جولة الشرح */
  enabled: boolean;
  /** ورقة «عندي بطاقة عضوية» تُفتح من الإعدادات */
  codeOpen: boolean;
  onCodeClose: () => void;
}) {
  const [mine, setMine] = useState<Mine | null>(null);
  const [moment, setMoment] = useState<ClaimResult | null>(null);
  const [notice, setNotice] = useState("");
  const [open, setOpen] = useState(false);
  const claiming = useRef(false);

  const refresh = useCallback(async () => {
    setMine(await loadMyMembership(studentId));
  }, [studentId]);

  const tryClaim = useCallback(
    async (token: string): Promise<ClaimResult> => {
      const res = await claimCard(token);
      if (res.status === "joined" || res.status === "gift") {
        await refresh();
        setMoment(res);
      }
      return res;
    },
    [refresh]
  );

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // بطاقة تنتظر التفعيل (فُتح رابطها قبل الدخول أو الآن)
  useEffect(() => {
    if (!enabled || claiming.current) return;
    const token = peekPendingCard();
    if (!token) return;
    claiming.current = true;
    void tryClaim(token).then((res) => {
      claiming.current = false;
      // خطأ اتصال: تبقى البطاقة منتظرة للمحاولة في الفتح القادم
      if (res.status !== "error") clearPendingCard();
      if (res.status !== "joined" && res.status !== "gift") setNotice(CLAIM_ERR[res.status] ?? "");
    });
  }, [enabled, tryClaim]);

  return (
    <>
      {mine && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="mb-4 flex w-full items-center justify-between gap-3 rounded-2xl px-4 py-3 text-start shadow-md transition active:scale-[0.99]"
          style={{ background: CARD_BG, border: `1px solid ${GOLD}` }}
        >
          <span className="flex items-center gap-2.5">
            <span className="text-2xl">💎</span>
            <span>
              <span className="block font-kufi text-sm font-bold" style={{ color: "#f3e3c2" }}>
                عضوية المتميزات
              </span>
              <span className="block text-[11px]" style={{ color: "#d9c8d1" }}>
                بطاقتكِ ورصيدكِ
              </span>
            </span>
          </span>
          <span className="text-end">
            <span className="block font-kufi text-xl font-bold leading-none" style={{ color: GOLD }}>
              {ar(mine.balance)}
            </span>
            <span className="block text-[10px]" style={{ color: "#d9c8d1" }}>
              نقطة
            </span>
          </span>
        </button>
      )}

      {notice && !moment && (
        <div className="mb-4 flex items-start justify-between gap-2 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-bold text-amber-900">
          <span>💎 {notice}</span>
          <button type="button" onClick={() => setNotice("")} aria-label="إغلاق" className="shrink-0">
            ✕
          </button>
        </div>
      )}

      {mine && (
        <Sheet open={open} onClose={() => setOpen(false)} title="💎 عضوية المتميزات">
          <MemberCardFace name={name} no={mine.member.no} balance={mine.balance} joinedAt={mine.member.joinedAt} />
          <h3 className="mb-2 mt-5 font-kufi text-sm font-bold text-plum-800">حركات رصيدكِ</h3>
          {mine.ledger.length === 0 ? (
            <p className="rounded-xl bg-cream px-4 py-3 text-center text-sm text-silver-600">لا توجد حركات بعد</p>
          ) : (
            <ul className="grid gap-1.5">
              {mine.ledger.map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-3 rounded-xl bg-cream px-4 py-2.5">
                  <span>
                    <span className="block text-sm font-bold text-plum-800">{r.reason || "نقاط"}</span>
                    <span className="block text-[11px] text-silver-600">{dayLabel(r.createdAt)}</span>
                  </span>
                  <span
                    className={`font-kufi text-base font-bold ${r.points < 0 ? "text-red-600" : "text-emerald-700"}`}
                    dir="ltr"
                  >
                    {r.points > 0 ? "+" : "−"}
                    {ar(Math.abs(r.points))}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Sheet>
      )}

      <CodeSheet open={codeOpen} onClose={onCodeClose} tryClaim={tryClaim} />

      {moment && enabled && (
        <MemberMoment name={name} res={moment} onDone={() => setMoment(null)} />
      )}
    </>
  );
}

function dayLabel(iso: string): string {
  return new Date(iso).toLocaleDateString("ar-u-ca-gregory-nu-arab", { day: "numeric", month: "long" });
}

/** وجه بطاقة العضوية */
export function MemberCardFace({
  name,
  no,
  balance,
  joinedAt,
}: {
  name: string;
  no: number;
  balance: number;
  joinedAt?: string;
}) {
  return (
    <div
      className="relative overflow-hidden rounded-3xl p-5 shadow-xl"
      style={{ background: CARD_BG, border: `1.5px solid ${GOLD}` }}
    >
      <span
        aria-hidden
        className="pointer-events-none absolute -left-10 -top-10 h-40 w-40 rounded-full"
        style={{ background: "radial-gradient(circle,#c9a96a40 0%,transparent 70%)" }}
      />
      <span
        aria-hidden
        className="pointer-events-none absolute -bottom-14 -right-8 h-44 w-44 rounded-full"
        style={{ background: "radial-gradient(circle,#ffffff14 0%,transparent 70%)" }}
      />
      <div className="relative flex items-start justify-between">
        <div>
          <p className="font-kufi text-xs font-bold tracking-wide" style={{ color: GOLD }}>
            عضوية المتميزات
          </p>
          <p className="mt-0.5 text-[10px]" style={{ color: "#d9c8d1" }}>
            جمعية الماهر بالقرآن وعلومه
          </p>
        </div>
        <span className="text-3xl">💎</span>
      </div>
      <p className="relative mt-6 font-kufi text-2xl font-bold text-white">{name}</p>
      <div className="relative mt-5 flex items-end justify-between">
        <div>
          <p className="text-[10px]" style={{ color: "#d9c8d1" }}>
            رقم العضوية
          </p>
          <p className="font-kufi text-base font-bold tracking-[0.2em] text-white" dir="ltr">
            {String(no).padStart(4, "0")}
          </p>
          {joinedAt && (
            <p className="mt-1 text-[10px]" style={{ color: "#d9c8d1" }}>
              عضوة منذ {dayLabel(joinedAt)}
            </p>
          )}
        </div>
        <div className="text-end">
          <p className="text-[10px]" style={{ color: "#d9c8d1" }}>
            رصيدكِ
          </p>
          <p className="font-kufi text-4xl font-bold leading-none" style={{ color: GOLD }}>
            {ar(balance)}
          </p>
          <p className="text-[10px]" style={{ color: "#d9c8d1" }}>
            نقطة
          </p>
        </div>
      </div>
    </div>
  );
}

/** «عندي بطاقة عضوية» — إدخال رمز البطاقة يدوياً */
function CodeSheet({
  open,
  onClose,
  tryClaim,
}: {
  open: boolean;
  onClose: () => void;
  tryClaim: (token: string) => Promise<ClaimResult>;
}) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [scan, setScan] = useState(false);

  const submit = async () => {
    const t = cleanToken(code);
    if (busy) return;
    if (t.length < 8) {
      setErr("اكتبي رمز البطاقة كاملاً");
      return;
    }
    setBusy(true);
    setErr("");
    const res = await tryClaim(t);
    setBusy(false);
    if (res.status === "joined" || res.status === "gift") {
      setCode("");
      onClose();
      return;
    }
    setErr(CLAIM_ERR[res.status] ?? "تعذّر الاتصال، حاولي لاحقاً");
  };

  const close = () => {
    setScan(false);
    onClose();
  };

  /** ما قرأته الكاميرا: رابط البطاقة أو رمزها */
  const onScan = async (text: string) => {
    setScan(false);
    let t = "";
    try {
      t = new URL(text).searchParams.get("card") ?? "";
    } catch {
      t = text;
    }
    t = cleanToken(t);
    if (t.length < 8 || t.length > 16) {
      setErr("هذا ليس باركود بطاقة العضوية");
      return;
    }
    setCode(prettyToken(t));
    setBusy(true);
    setErr("");
    const res = await tryClaim(t);
    setBusy(false);
    if (res.status === "joined" || res.status === "gift") {
      setCode("");
      onClose();
      return;
    }
    setErr(CLAIM_ERR[res.status] ?? "تعذّر الاتصال، حاولي لاحقاً");
  };

  return (
    <Sheet open={open} onClose={close} title="💎 عندي بطاقة عضوية">
      {scan ? (
        <CardScanner
          onText={(t) => void onScan(t)}
          onFail={(m) => {
            setScan(false);
            setErr(m);
          }}
          onCancel={() => setScan(false)}
        />
      ) : (
        <button
          type="button"
          onClick={() => {
            setErr("");
            setScan(true);
          }}
          disabled={busy}
          className="mb-4 flex w-full items-center justify-center gap-2 rounded-2xl py-4 font-kufi text-base font-bold shadow-md transition active:scale-[0.98] disabled:opacity-60"
          style={{ background: CARD_BG, color: "#f3e3c2", border: `1px solid ${GOLD}` }}
        >
          <span className="text-2xl">📷</span> صوّري بطاقتكِ
        </button>
      )}
      <p className="mb-3 text-center text-sm text-silver-600">أو اكتبي الرمز المطبوع تحت الباركود</p>
      <input
        value={code}
        onChange={(e) => {
          setCode(prettyToken(cleanToken(e.target.value).slice(0, 10)));
          setErr("");
        }}
        onKeyDown={(e) => e.key === "Enter" && void submit()}
        placeholder="XXXXX-XXXXX"
        dir="ltr"
        autoCapitalize="characters"
        autoCorrect="off"
        spellCheck={false}
        className={`${inputCls} text-center font-kufi text-xl font-bold tracking-[0.18em]`}
      />
      {err && <p className="mt-2 text-center text-sm font-bold text-red-600">{err}</p>}
      <button
        type="button"
        onClick={() => void submit()}
        disabled={busy}
        className="mt-4 w-full rounded-xl bg-plum-600 py-3 font-kufi text-base font-bold text-white transition active:scale-[0.98] disabled:opacity-60"
      >
        {busy ? "⏳ لحظة…" : "فعّلي البطاقة"}
      </button>
    </Sheet>
  );
}

/** 🧭 صفحة الخطوات — تظهر حين تُصوَّر البطاقة بكاميرا الجوال العادية فيفتح الباركود
    متصفحاً لم تدخل فيه الطالبة: تدلّها على تفعيل البطاقة من داخل التطبيق،
    أو الدخول برمزها هنا فتُفعَّل مباشرة */
export function CardGuide({
  token,
  onLogin,
  onDismiss,
}: {
  token: string;
  onLogin: () => void;
  onDismiss: () => void;
}) {
  const steps = [
    { i: "📱", t: "افتحي تطبيق الماهر", d: "من أيقونته في شاشة جوالكِ" },
    { i: "⚙️", t: "اضغطي الإعدادات", d: "الزر الذي في أعلى الصفحة" },
    { i: "💎", t: "اختاري «عندي بطاقة عضوية»", d: "" },
    { i: "📷", t: "اضغطي «صوّري بطاقتكِ»", d: "ووجّهي الكاميرا إلى الباركود" },
  ];
  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-8">
      <div className="w-full max-w-sm">
        <div className="rounded-3xl p-5 text-center shadow-xl" style={{ background: CARD_BG, border: `1.5px solid ${GOLD}` }}>
          <p className="text-4xl">🎁</p>
          <h1 className="mt-1 font-kufi text-xl font-bold leading-relaxed" style={{ color: "#f3e3c2" }}>
            مبارك انضمامكِ إلى عضوية المتميزات
          </h1>
          <p className="mt-1 text-xs" style={{ color: "#d9c8d1" }}>
            فعّلي بطاقتكِ بخطوات بسيطة
          </p>
        </div>

        <div className="card mt-4 rounded-3xl p-5">
          <h2 className="mb-3 text-center font-kufi text-base font-bold text-plum-800">فعّليها من تطبيق الماهر</h2>
          <ol className="grid gap-2.5">
            {steps.map((s, n) => (
              <li key={s.t} className="flex items-center gap-3 rounded-2xl bg-cream px-3 py-2.5 text-start">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-plum-600 font-kufi text-base font-bold text-white">
                  {ar(n + 1)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-bold text-plum-800">{s.t}</span>
                  {s.d && <span className="block text-[11px] text-silver-600">{s.d}</span>}
                </span>
                <span className="text-2xl">{s.i}</span>
              </li>
            ))}
          </ol>
          <p className="mt-4 text-center text-xs text-silver-600">أو اكتبي هناك رمز بطاقتكِ</p>
          <p
            dir="ltr"
            className="mt-1 rounded-xl border border-dashed border-plum-200 bg-white py-2 text-center font-kufi text-lg font-bold tracking-[0.16em] text-plum-800"
          >
            {prettyToken(token)}
          </p>
        </div>

        <button
          type="button"
          onClick={onLogin}
          className="mt-4 w-full rounded-xl bg-plum-600 py-3 font-kufi text-sm font-bold text-white transition active:scale-[0.98]"
        >
          أو ادخلي برمز دخولكِ هنا فتُفعَّل مباشرة
        </button>
        <button type="button" onClick={onDismiss} className="mx-auto mt-3 block text-xs font-bold text-silver-600 underline">
          ليس الآن
        </button>
      </div>
    </main>
  );
}

/** 📷 قراءة باركود البطاقة بكاميرا الجوال من داخل التطبيق (الصورة لا تغادر الجهاز) */
function CardScanner({
  onText,
  onFail,
  onCancel,
}: {
  onText: (text: string) => void;
  onFail: (msg: string) => void;
  onCancel: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const cb = useRef({ onText, onFail });
  cb.current = { onText, onFail };

  useEffect(() => {
    let alive = true;
    let stream: MediaStream | null = null;
    let timer = 0;
    const stop = () => {
      window.clearInterval(timer);
      stream?.getTracks().forEach((t) => t.stop());
      stream = null;
    };
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        cb.current.onFail("الكاميرا غير متاحة هنا، اكتبي الرمز المطبوع تحت الباركود");
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } },
          audio: false,
        });
      } catch {
        if (alive) cb.current.onFail("لم نستطع فتح الكاميرا. اسمحي بها من إعدادات الجوال، أو اكتبي الرمز");
        return;
      }
      if (!alive) {
        stop();
        return;
      }
      const video = videoRef.current;
      if (!video) {
        stop();
        return;
      }
      video.srcObject = stream;
      try {
        await video.play();
      } catch {
        /* يبدأ التشغيل مع أول لمسة */
      }
      const { default: jsQR } = await import("jsqr");
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      timer = window.setInterval(() => {
        if (!alive || !ctx || video.readyState < 2 || !video.videoWidth) return;
        // مربّع من وسط الصورة، مصغّر: أسرع وأدقّ من قراءة الإطار كاملاً
        const side = Math.min(video.videoWidth, video.videoHeight);
        const size = Math.min(side, 560);
        canvas.width = size;
        canvas.height = size;
        ctx.drawImage(video, (video.videoWidth - side) / 2, (video.videoHeight - side) / 2, side, side, 0, 0, size, size);
        const img = ctx.getImageData(0, 0, size, size);
        const hit = jsQR(img.data, size, size, { inversionAttempts: "dontInvert" });
        if (hit?.data) {
          alive = false;
          stop();
          cb.current.onText(hit.data);
        }
      }, 180);
    })();
    return () => {
      alive = false;
      stop();
    };
  }, []);

  return (
    <div className="mb-4">
      <div className="relative mx-auto aspect-square w-full max-w-xs overflow-hidden rounded-3xl bg-black">
        <video ref={videoRef} playsInline muted autoPlay className="h-full w-full object-cover" />
        <span
          aria-hidden
          className="pointer-events-none absolute inset-6 rounded-2xl"
          style={{ border: `3px solid ${GOLD}`, boxShadow: "0 0 0 999px rgba(0,0,0,.28)" }}
        />
      </div>
      <p className="mt-3 text-center text-sm font-bold text-plum-800">وجّهي الكاميرا إلى الباركود في بطاقتكِ</p>
      <button type="button" onClick={onCancel} className="mx-auto mt-2 block text-sm font-bold text-plum-700 underline">
        إلغاء
      </button>
    </div>
  );
}

const SPARKS = Array.from({ length: 16 }, (_, i) => ({
  left: `${(i * 61) % 100}%`,
  top: `${(i * 37) % 100}%`,
  delay: `${(i % 5) * 0.35}s`,
  size: 10 + (i % 4) * 5,
}));

/** لحظة الترحيب — عند الانضمام أو وصول بطاقة هدية */
function MemberMoment({ name, res, onDone }: { name: string; res: ClaimResult; onDone: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onDone();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onDone]);

  const joined = res.status === "joined";
  return (
    <div
      className="fixed inset-0 z-[70] flex flex-col items-center justify-center overflow-y-auto px-6 py-10 text-center"
      style={{ background: "radial-gradient(ellipse at 50% 30%,#5d3f4e 0%,#2a1a23 75%)" }}
      role="dialog"
      aria-label="عضوية المتميزات"
    >
      <style>{`
        @keyframes mm-twinkle{0%,100%{opacity:.15;transform:scale(.7)}50%{opacity:1;transform:scale(1.15)}}
        @keyframes mm-rise{from{opacity:0;transform:translateY(26px) scale(.94)}to{opacity:1;transform:none}}
        .mm-spark{position:absolute;color:${GOLD};animation:mm-twinkle 2.4s ease-in-out infinite}
        .mm-rise{animation:mm-rise .7s cubic-bezier(.2,.8,.2,1) both}
        @media (prefers-reduced-motion: reduce){.mm-spark,.mm-rise{animation:none}}
      `}</style>
      {SPARKS.map((s, i) => (
        <span
          key={i}
          aria-hidden
          className="mm-spark"
          style={{ left: s.left, top: s.top, fontSize: s.size, animationDelay: s.delay }}
        >
          ✦
        </span>
      ))}
      <div className="mm-rise relative w-full max-w-sm">
        <p className="font-kufi text-3xl font-bold" style={{ color: "#f3e3c2" }}>
          {joined ? "مبارك! 🎉" : "وصلتكِ هدية 🎁"}
        </p>
        <p className="mt-2 text-sm font-bold text-white">
          {joined ? "انضممتِ إلى عضوية المتميزات" : "أُضيف رصيد البطاقة إلى عضويتكِ"}
        </p>
        {joined && (
          <p className="mt-3 font-kufi text-base font-bold leading-relaxed" style={{ color: "#f3e3c2" }}>
            «نحتفي بإنجازكِ، ونرافقكِ في رحلة التميّز»
          </p>
        )}
        <div className="mt-6 text-start">
          <MemberCardFace name={name} no={res.memberNo ?? 0} balance={res.balance ?? 0} />
        </div>
        {(res.points ?? 0) > 0 && (
          <p
            className="mx-auto mt-5 inline-block rounded-full px-5 py-2 font-kufi text-sm font-bold"
            style={{ background: "#c9a96a26", color: "#f3e3c2", border: `1px solid ${GOLD}` }}
          >
            +{ar(res.points ?? 0)} نقطة {joined ? "رصيد الترحيب" : "هدية"}
          </p>
        )}
        <button
          type="button"
          onClick={onDone}
          className="mt-7 w-full rounded-xl py-3 font-kufi text-base font-bold transition active:scale-[0.98]"
          style={{ background: GOLD, color: "#3b2531" }}
        >
          الحمد لله 🌸
        </button>
      </div>
    </div>
  );
}
