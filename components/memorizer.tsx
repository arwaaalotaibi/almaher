"use client";

import { Icon, type IconName } from "./icons";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  fetchWardAyahs,
  RECITERS,
  type ReciterId,
  type WardAyah,
} from "@/lib/quran-audio";
import { refLabel } from "@/lib/mushaf";
import { displayPageOf } from "@/lib/mushaf-display";
import { MushafPage } from "./mushaf-page";
import { VoiceRecorder } from "./voice-recorder";
import { buildTrack, silence, stepAt, type Step } from "@/lib/ward-audio";
import { supabase } from "@/lib/supabase";
import { useRole } from "./auth-gate";
import { Sheet } from "./ui";

export type MemSheet = null | "sec" | "rep" | "more";

/** 🎧 تسجيل استماع الطالبة (آخر استماع وعدد الأيام) — مرة كل ١٥ دقيقة على الأكثر */
const LISTEN_PING_KEY = "almaher-listen-ping";
function pingListened() {
  try {
    const last = Number(window.localStorage.getItem(LISTEN_PING_KEY) || 0);
    if (Date.now() - last < 15 * 60 * 1000) return;
    window.localStorage.setItem(LISTEN_PING_KEY, String(Date.now()));
  } catch {
    /* تخزين محجوب: نسجّل على أي حال */
  }
  void supabase.rpc("almaher_listened").then(
    () => {},
    () => {}
  );
}

const ar = (n: number) => n.toLocaleString("ar-EG");
const rateLabel = (r: number) => (r === 1 ? "عادية" : r < 1 ? `🐢 ${ar(r)}×` : `${ar(r)}×`);

const PREFS_KEY = "almaher-memorizer";
const REPEATS = [1, 3, 5, 7];
const RATES = [0.75, 1, 1.25, 1.5]; // سرعة التلاوة
const LOOPS = [1, 2, 3, 0]; // تكرار الورد كاملاً (0 = بلا توقف)
const LINK_MAX = 10; // 🔗 الربط التراكمي: أقصى عدد آيات يُعاد ربطها (حتى لا يطول في المقاطع الكبيرة)

/** 🎧 مسمّعي: تشغيل الورد آيةً آية مع تكرار كل آية ووضع «ردّدي بعدي» */
export function Memorizer({
  from,
  to,
  startAt,
  initialLoops,
  extraSettings,
  sheet = null,
  setSheet = () => {},
}: {
  from: { surah: number; ayah: number };
  to: { surah: number; ayah: number };
  /** 🔍 البدء من آية معيّنة (من البحث) — n يميّز كل طلب */
  startAt?: { surah: number; ayah: number; n: number } | null;
  /** 🔁 تكرار الورد عند الفتح (0 = بلا توقف) — لا يُحفظ في التفضيلات */
  initialLoops?: number;
  /** ⚙️ إعدادات إضافية تُعرض أعلى «إعدادات التلاوة» (مقدار التكرار) */
  extraSettings?: React.ReactNode;
  /** اللوحة المفتوحة (القسم/التكرار/المزيد) — حالتها عند الأب لتبقى حين يُعاد بناء المسمّع */
  sheet?: MemSheet;
  setSheet?: (v: MemSheet) => void;
}) {
  const isStudent = useRole() === "student";
  const [ayahs, setAyahs] = useState<WardAyah[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [idx, setIdx] = useState(0); // الآية الجديدة الحالية في الورد
  const [rep, setRep] = useState(0); // التكرار الحالي للآية (0-based)
  // 🔗 التكرار التراكمي: بعد تكرار الآية الجديدة تُربط بما قبلها (من base إلى idx)
  const [mode, setMode] = useState<"each" | "link">("each");
  const [phase, setPhase] = useState<"new" | "link">("new");
  const [linkPos, setLinkPos] = useState(0);
  // 🔄 تكرار الورد كاملاً
  const [loops, setLoops] = useState(1);
  const [loopNo, setLoopNo] = useState(0);
  // 🙈 اختبري نفسك: إخفاء آيات الورد (كاملة أو إلا أول كلمة) وكشفها بالضغط
  const [hide, setHide] = useState<false | "all" | "first">(false);
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  // ↩️ أكملي من حيث توقفتِ: آخر آية لكل مقطع (محفوظة على الجهاز)
  const posKey = `almaher-mem-pos:${from.surah}:${from.ayah}-${to.surah}:${to.ayah}`;
  const [resume, setResume] = useState<number | null>(null);
  const started = useRef(false);
  const [playing, setPlaying] = useState(false);
  const [echoing, setEchoing] = useState(false); // فترة «ردّدي الآن»
  const [finished, setFinished] = useState(false);
  const [reciter, setReciter] = useState<ReciterId>("ar.alafasy");
  const [perAyah, setPerAyah] = useState(3);
  const [rate, setRate] = useState(1);
  const [echo, setEcho] = useState(false);
  const [view, setView] = useState<"page" | "text">("page"); // 📖 صفحة المصحف أو الآية مكبّرة
  const [full, setFull] = useState(false); // ⛶ الصفحة على كامل الشاشة
  const [browse, setBrowse] = useState<number | null>(null); // 📖 صفحة تتصفّحها الطالبة (غير صفحة التلاوة)
  // 🌙 الوضع الهادئ: بعد ثوانٍ من التلاوة بلا لمس يبقى المصحف وزر التشغيل فقط، ولمسة تعيد الأدوات
  const [calmOn, setCalmOn] = useState(true);
  const [calm, setCalm] = useState(false);

  const audioRef = useRef<HTMLAudioElement>(null);
  const playIdx = phase === "link" ? linkPos : idx; // الآية التي تُسمع الآن

  /* التفضيلات المحفوظة */
  useEffect(() => {
    try {
      const p = JSON.parse(window.localStorage.getItem(PREFS_KEY) ?? "{}");
      if (RECITERS.some((r) => r.id === p.reciter)) setReciter(p.reciter);
      if (REPEATS.includes(p.perAyah)) setPerAyah(p.perAyah);
      if (RATES.includes(p.rate)) setRate(p.rate);
      if (typeof p.echo === "boolean") setEcho(p.echo);
      if (p.view === "page" || p.view === "text") setView(p.view);
      if (p.mode === "each" || p.mode === "link") setMode(p.mode);
      if (LOOPS.includes(p.loops)) setLoops(p.loops);
      if (typeof p.calm === "boolean") setCalmOn(p.calm);
    } catch {
      /* نتجاهل */
    }
    if (initialLoops !== undefined && LOOPS.includes(initialLoops)) setLoops(initialLoops);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const savePrefs = (patch: Record<string, unknown>) => {
    try {
      const p = JSON.parse(window.localStorage.getItem(PREFS_KEY) ?? "{}");
      window.localStorage.setItem(PREFS_KEY, JSON.stringify({ ...p, ...patch }));
    } catch {
      /* نتجاهل */
    }
  };

  /* جلب آيات الورد */
  useEffect(() => {
    let cancelled = false;
    setAyahs(null);
    setFailed(false);
    setIdx(0);
    setRep(0);
    setPhase("new");
    setLoopNo(0);
    setFinished(false);
    setPlaying(false);
    fetchWardAyahs(from, to)
      .then((list) => {
        if (!cancelled) setAyahs(list.length ? list : null);
        if (!cancelled && !list.length) setFailed(true);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [from, to]);

  const cur = ayahs?.[playIdx];

  /* 🔍 الانتقال إلى آية من البحث بعد تحميل الورد */
  useEffect(() => {
    if (!startAt || !ayahs) return;
    const i = ayahs.findIndex((a) => a.surah === startAt.surah && a.ayah === startAt.ayah);
    if (i >= 0) seekHead(i);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startAt?.n, ayahs]);

  /* ↩️ بعد تحميل الورد: هل توقفت الطالبة في منتصفه سابقاً؟ */
  useEffect(() => {
    started.current = false;
    setResume(null);
    if (!ayahs || startAt) return;
    try {
      const p = JSON.parse(window.localStorage.getItem(posKey) ?? "null") as { surah: number; ayah: number } | null;
      if (!p) return;
      const i = ayahs.findIndex((a) => a.surah === p.surah && a.ayah === p.ayah);
      if (i > 0) setResume(i);
    } catch {
      /* نتجاهل */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ayahs]);

  // حفظ الموضع عند كل آية جديدة (بعد أن تبدأ الطالبة فعلاً)
  useEffect(() => {
    if (!ayahs || !started.current) return;
    const a = ayahs[idx];
    try {
      if (finished) window.localStorage.removeItem(posKey);
      else if (a) window.localStorage.setItem(posKey, JSON.stringify({ surah: a.surah, ayah: a.ayah }));
    } catch {
      /* نتجاهل */
    }
  }, [idx, finished, ayahs, posKey]);

  /* 🔗 التلاوة المتصلة: ملف واحد يجمع آيات الورد بتكرارها وربطها وصمت «ردّدي بعدي»،
     فتستمر والشاشة مقفلة. الآية الجارية تُعرف من موضع التشغيل. */
  type Track = { url: string; steps: Step[]; lastHead: number; complete: boolean; sig: string };
  const track = useRef<Track | null>(null);
  const stepIdx = useRef(-1);
  const [preparing, setPreparing] = useState(false);
  const sig = `${reciter}|${perAyah}|${mode}|${echo}|${loops}|${ayahs?.length ?? 0}|${ayahs?.[0]?.n ?? 0}`;
  const buildSeq = useRef(0);

  const applyStep = (k: number) => {
    const s = track.current?.steps[k];
    if (!s) return;
    stepIdx.current = k;
    setIdx(s.head);
    setRep(s.rep);
    setLoopNo(s.loop);
    setPhase(s.link ? "link" : "new");
    if (s.link) setLinkPos(s.i);
    setEchoing(s.kind === "silence");
  };

  /** تجهيز الملف من آية معيّنة ودورة معيّنة؛ ثم التشغيل إن طُلب */
  const build = async (head: number, loop: number, play: boolean) => {
    const el = audioRef.current;
    if (!el || !ayahs) return;
    const my = ++buildSeq.current;
    setPreparing(true);
    try {
      const t = await buildTrack(reciter, ayahs, {
        len: ayahs.length, head, loopNo: loop, perAyah, mode, linkMax: LINK_MAX, echo, loops,
      });
      if (my !== buildSeq.current) {
        URL.revokeObjectURL(t.url);
        return;
      }
      if (track.current) URL.revokeObjectURL(track.current.url);
      track.current = { ...t, sig };
      el.src = t.url;
      el.defaultPlaybackRate = rate;
      el.playbackRate = rate;
      applyStep(0);
      if (play) {
        await el.play();
        setPlaying(true);
      }
    } catch {
      if (my === buildSeq.current) {
        setPlaying(false);
        setFailed(true);
      }
    } finally {
      if (my === buildSeq.current) setPreparing(false);
    }
  };

  /** الانتقال إلى آية جديدة: داخل الملف الحالي إن أمكن، وإلا يُجهَّز من جديد */
  const seekHead = (h: number) => {
    started.current = true;
    setResume(null);
    const el = audioRef.current;
    const t = track.current;
    setFinished(false);
    if (el && t && t.sig === sig) {
      const curLoop = t.steps[Math.max(0, stepIdx.current)]?.loop ?? 0;
      let k = t.steps.findIndex((s) => s.kind === "new" && s.head === h && s.rep === 0 && s.loop === curLoop);
      if (k < 0) k = t.steps.findIndex((s) => s.kind === "new" && s.head === h && s.rep === 0);
      if (k >= 0) {
        el.currentTime = t.steps[k].t0 + 0.001;
        applyStep(k);
        return;
      }
    }
    setIdx(h);
    setRep(0);
    setPhase("new");
    setEchoing(false);
    void build(h, loopNo, playing);
  };

  const onTime = () => {
    const el = audioRef.current;
    const t = track.current;
    if (!el || !t || el.src !== t.url) return;
    const k = stepAt(t.steps, el.currentTime);
    if (k !== stepIdx.current) applyStep(k);
  };

  /** نهاية الملف: انتهى الورد، أو تُجهَّز النافذة/الدورة التالية */
  const onEnded = () => {
    const t = track.current;
    const el = audioRef.current;
    if (!t || !ayahs || !el || el.src !== t.url) return; // صمت الفتح أو ملف قديم
    if (t.complete) {
      setPlaying(false);
      setEchoing(false);
      setFinished(true);
      return;
    }
    const lastLoop = t.steps[t.steps.length - 1]?.loop ?? 0;
    if (t.lastHead < ayahs.length - 1) void build(t.lastHead + 1, lastLoop, true);
    else void build(0, lastLoop + 1, true);
  };

  // تغيّرت الإعدادات أثناء التشغيل ⇒ يُعاد التجهيز من الآية الحالية
  useEffect(() => {
    if (!track.current || track.current.sig === sig || !ayahs) return;
    if (playing) void build(idx, loopNo, true);
    else track.current = { ...track.current, sig: "" };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig]);

  useEffect(
    () => () => {
      if (track.current) URL.revokeObjectURL(track.current.url);
    },
    []
  );

  // عند انتقال التلاوة لآية أخرى تعود الصفحة إلى موضعها
  useEffect(() => setBrowse(null), [playIdx]);

  // 🌙 الوضع الهادئ: يبدأ بعد ٨ ثوانٍ من التلاوة بلا لمس، وينتهي بتوقفها
  useEffect(() => {
    if (!playing) {
      setCalm(false);
      return;
    }
    if (!calmOn || calm || view !== "page" || sheet || full || hide) return;
    let t = window.setTimeout(() => setCalm(true), 8000);
    const reset = () => {
      window.clearTimeout(t);
      t = window.setTimeout(() => setCalm(true), 8000);
    };
    const evs = ["pointerdown", "keydown", "scroll"] as const;
    evs.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    return () => {
      window.clearTimeout(t);
      evs.forEach((e) => window.removeEventListener(e, reset));
    };
  }, [playing, calmOn, calm, view, sheet, full, hide]);

  // ⛶ إيقاف تمرير الصفحة خلف وضع ملء الشاشة، والخروج بزر الرجوع/Escape
  useEffect(() => {
    if (!full && !calm) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const k = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setFull(false);
      setCalm(false);
    };
    window.addEventListener("keydown", k);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", k);
    };
  }, [full, calm]);

  // ⏩ السرعة: الافتراضية تبقى مع تغيّر مصدر الآية، والحالية للآية الجارية
  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    el.defaultPlaybackRate = rate;
    el.playbackRate = rate;
  }, [rate, ayahs]);

  /* 📱 شاشة القفل: اسم الآية والقارئ وأزرار التشغيل/الإيقاف/التالية/السابقة */
  const actionsRef = useRef<{ toggle: () => void; jump: (d: number) => void }>({ toggle: () => {}, jump: () => {} });
  useEffect(() => {
    if (!("mediaSession" in navigator) || !cur) return;
    const name = RECITERS.find((r) => r.id === reciter)?.name ?? "";
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: refLabel(cur.surah, cur.ayah),
        artist: name,
        album: "🎧 مسمّعي — الماهر",
        artwork: [
          { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
        ],
      });
      navigator.mediaSession.playbackState = playing ? "playing" : "paused";
    } catch {
      /* متصفح لا يدعم */
    }
  }, [cur, reciter, playing]);
  useEffect(() => {
    if (!("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession;
    const set = (a: MediaSessionAction, h: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(a, h);
      } catch {
        /* إجراء غير مدعوم */
      }
    };
    set("play", () => actionsRef.current.toggle());
    set("pause", () => actionsRef.current.toggle());
    set("nexttrack", () => actionsRef.current.jump(1));
    set("previoustrack", () => actionsRef.current.jump(-1));
    return () => {
      (["play", "pause", "nexttrack", "previoustrack"] as MediaSessionAction[]).forEach((a) => set(a, null));
    };
  }, []);

  /** صمت قصير يُشغَّل فوراً داخل ضغطة المستخدمة — يفتح الصوت على الآيفون قبل اكتمال التجهيز */
  const unlock = (el: HTMLAudioElement) => {
    const h = new Uint8Array([0xff, 0xfb, 0x90, 0x64]);
    el.src = URL.createObjectURL(new Blob([silence(h, 0.1).frames as BlobPart], { type: "audio/mpeg" }));
    void el.play().catch(() => {});
  };

  const toggle = () => {
    const el = audioRef.current;
    if (!el || !cur || preparing) return;
    if (playing) {
      el.pause();
      setPlaying(false);
      return;
    }
    setFinished(false);
    started.current = true;
    setResume(null);
    const t = track.current;
    if (t && t.sig === sig && el.src === t.url) {
      void el.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
      return;
    }
    unlock(el);
    void build(idx, loopNo, true);
  };

  const jump = (d: number) => {
    if (!ayahs) return;
    seekHead(Math.max(0, Math.min(ayahs.length - 1, idx + d)));
  };

  /** الانتقال إلى آية بالضغط عليها في صفحة المصحف */
  const goTo = (key: string) => {
    if (!ayahs) return;
    const n = ayahs.findIndex((a) => `${a.surah}:${a.ayah}` === key);
    if (n >= 0) seekHead(n);
  };

  const restart = () => {
    const el = audioRef.current;
    if (!el) return;
    setFinished(false);
    setLoopNo(0);
    started.current = true;
    unlock(el);
    void build(0, 0, true);
  };

  /** ↩️ أكملي من آخر موضع وشغّلي */
  const resumeGo = () => {
    const el = audioRef.current;
    if (resume === null || !el) return;
    started.current = true;
    setResume(null);
    setIdx(resume);
    setRep(0);
    setPhase("new");
    setFinished(false);
    unlock(el);
    void build(resume, 0, true);
  };

  actionsRef.current = { toggle, jump };

  /* 📖 الصفحة كاملة بلا سحب: ارتفاعها = ما بين موضعها وشريط الأيقونات */
  const pageBox = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const [boxH, setBoxH] = useState(0);
  const measure = () => {
    const el = pageBox.current;
    if (!el) return;
    const top = el.getBoundingClientRect().top + window.scrollY;
    const bar = barRef.current?.offsetHeight ?? 100;
    const fit = Math.round(window.innerHeight - top - bar - 8);
    // شاشة قصيرة: الخط يصغر كثيراً لو حُشرت الصفحة، فتبقى بحجمها وتُسحب
    const h = fit >= 470 ? fit : 0;
    setBoxH((v) => (Math.abs(v - h) > 1 ? h : v));
  };
  useLayoutEffect(measure); // بعد كل رسم: يتغيّر موضعها بظهور شريط الاختبار أو «أكملي»
  useEffect(() => {
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const wardKeys = new Set((ayahs ?? []).map((a) => `${a.surah}:${a.ayah}`));
  const reveal = (key: string) => setRevealed((r) => new Set(r).add(key));

  if (failed) {
    return (
      <div className="card rounded-2xl p-8 text-center">
        <p className="text-3xl">📡</p>
        <p className="mt-2 font-kufi font-bold text-plum-800">
          تعذّر تحميل الآيات
        </p>
        <p className="mt-1 text-sm text-silver-600">
          تأكدي من الإنترنت وأعيدي المحاولة
        </p>
      </div>
    );
  }

  if (!ayahs || !cur) {
    return (
      <div className="card rounded-2xl p-10 text-center">
        <p className="animate-pulse text-3xl">🎧</p>
        <p className="mt-2 text-sm font-bold text-silver-600">
          جارٍ تجهيز وردك…
        </p>
      </div>
    );
  }

  const readPage = displayPageOf(cur.surah, cur.ayah); // صفحة المصحف المعروض (طبعة الخطوط)
  const page = browse ?? readPage;
  const turn = (d: 1 | -1) => setBrowse(Math.min(604, Math.max(1, page + d)));
  const back = page !== readPage ? () => setBrowse(null) : undefined;
  const progressPct = ((idx + (rep + 1) / perAyah) / ayahs.length) * 100;

  /** أيقونة باسمها في الشريط السفلي */
  const tab = (icon: IconName, label: string, onClick: () => void, on = false) => (
    <button type="button" onClick={onClick} className={`flex flex-col items-center gap-0.5 py-1 font-kufi text-[10.5px] font-bold transition active:scale-95 ${on ? "text-gold" : "text-plum-700"}`}>
      <Icon name={icon} size={22} />
      {label}
    </button>
  );
  /** مربع أداة في لوحة «المزيد» */
  const tile = (icon: IconName, label: string, onClick: () => void) => (
    <button type="button" onClick={onClick} className="flex flex-col items-center gap-1.5 text-center font-kufi text-[10.5px] font-bold leading-tight text-plum-800 active:scale-95">
      <span className="flex h-12 w-12 items-center justify-center rounded-full border border-gold/30 bg-gold/15 text-gold">
        <Icon name={icon} size={21} />
      </span>
      {label}
    </button>
  );

  /** أزرار التشغيل — مشتركة بين العرض العادي وملء الشاشة */
  const controls = (big: boolean) => (
    <div className="flex items-center justify-center gap-5">
      <button
        type="button"
        onClick={() => jump(1)}
        className={`card flex items-center justify-center rounded-full text-plum-700 ${big ? "h-12 w-12 text-xl" : "h-11 w-11 text-lg"}`}
        aria-label="الآية التالية"
      >
        <Icon name="next" size={20} />
      </button>
      <button
        type="button"
        onClick={toggle}
        className={`flex items-center justify-center rounded-full bg-plum-600 text-white shadow-lg transition active:scale-95 ${big ? "h-16 w-16 text-2xl" : "h-14 w-14 text-2xl"}`}
        aria-label={playing ? "إيقاف" : "تشغيل"}
      >
        {preparing ? <span className="animate-pulse text-base">⏳</span> : playing ? <Icon name="pause" size={26} /> : <Icon name="play" size={26} />}
      </button>
      <button
        type="button"
        onClick={() => jump(-1)}
        className={`card flex items-center justify-center rounded-full text-plum-700 ${big ? "h-12 w-12 text-xl" : "h-11 w-11 text-lg"}`}
        aria-label="الآية السابقة"
      >
        <Icon name="prev" size={20} />
      </button>
    </div>
  );

  return (
    <div className="pb-32">
      <audio
        ref={audioRef}
        onEnded={onEnded}
        onTimeUpdate={onTime}
        onPause={() => {
          const el = audioRef.current;
          if (el && !el.ended && track.current && el.src === track.current.url) setPlaying(false);
        }}
        onPlay={(e) => {
          if (e.currentTarget.playbackRate !== rate) e.currentTarget.playbackRate = rate;
          if (isStudent) pingListened();
        }}
        preload="auto"
      />

      {/* ↩️ أكملي من حيث توقفتِ */}
      {resume !== null && ayahs[resume] && (
        <div className="mb-3 flex items-center justify-between gap-2 rounded-2xl border-2 border-plum-200 bg-plum-50 px-3 py-2.5">
          <span className="text-xs font-bold text-plum-800">
            ↩️ توقفتِ عند <span className="font-kufi">{refLabel(ayahs[resume].surah, ayahs[resume].ayah)}</span>
          </span>
          <span className="flex shrink-0 gap-1.5">
            <button type="button" onClick={resumeGo} className="rounded-full bg-plum-600 px-3 py-1.5 text-xs font-bold text-white shadow">
              أكملي
            </button>
            <button
              type="button"
              onClick={() => {
                setResume(null);
                try {
                  window.localStorage.removeItem(posKey);
                } catch {
                  /* نتجاهل */
                }
              }}
              className="rounded-full bg-white px-3 py-1.5 text-xs font-bold text-plum-700"
            >
              من البداية
            </button>
          </span>
        </div>
      )}

      {/* 🙈 شريط الاختبار */}
      {hide && (
        <div className="mb-2 flex items-center justify-between gap-2 rounded-2xl bg-amber-50 px-3 py-2">
          <span className="text-[11px] font-bold text-amber-900">سمّعي من حفظكِ، ثم اضغطي الآية لتكشفيها 👆</span>
          <span className="flex shrink-0 gap-1">
            <button
              type="button"
              onClick={() => setHide(hide === "first" ? "all" : "first")}
              className={`flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                hide === "first" ? "bg-amber-600 text-white" : "bg-white text-amber-800"
              }`}
              aria-pressed={hide === "first"}
            >
              <span
                className={`flex h-3.5 w-3.5 items-center justify-center rounded border text-[9px] ${
                  hide === "first" ? "border-white" : "border-amber-500 text-transparent"
                }`}
              >
                ✓
              </span>
              💡 أول كلمة
            </button>
            {revealed.size > 0 && (
              <button type="button" onClick={() => setRevealed(new Set())} className="rounded-full bg-white px-2.5 py-1 text-[11px] font-bold text-amber-800">
                ↺ إخفاء
              </button>
            )}
          </span>
        </div>
      )}

      {view === "page" ? (
        <div ref={pageBox} style={boxH ? { height: boxH } : undefined}>
          <MushafPage fill={boxH > 0} swipeOnly page={page} currentKey={`${cur.surah}:${cur.ayah}`} wardKeys={wardKeys} onPick={goTo} confirmPick={playing} onTurn={turn} onBack={back} hide={hide || undefined} revealed={revealed} onReveal={reveal} />
        </div>
      ) : (
        <div className="card rounded-2xl px-5 py-6 text-center">
          {hide && !revealed.has(`${cur.surah}:${cur.ayah}`) ? (
            <button type="button" onClick={() => reveal(`${cur.surah}:${cur.ayah}`)} className="w-full rounded-2xl border-2 border-dashed border-amber-300 bg-amber-50 px-4 py-6">
              {hide === "first" && (
                <span className="mb-2 block font-body text-2xl font-medium text-ink" dir="rtl">
                  {cur.text.split(" ")[0]} …
                </span>
              )}
              <span className="text-sm font-bold text-amber-800">الآية مخفية — سمّعيها ثم اضغطي لكشفها</span>
            </button>
          ) : (
            <p className="font-body text-2xl font-medium leading-[2.3] text-ink" dir="rtl">
              {cur.text}
            </p>
          )}
        </div>
      )}

      {/* ② شريط الأيقونات — ثابت أسفل الشاشة، والصفحة فوقه مكشوفة كلها */}
      <div className="fixed inset-x-0 bottom-0 z-30">
        <div className="mx-auto max-w-2xl">
          {echoing && (
            <p className="mx-3 mb-2 animate-pulse rounded-xl bg-plum-600 px-3 py-2 text-center font-kufi text-sm font-bold text-white shadow-lg">
              ردّدي الآن…
            </p>
          )}
          {finished && (
            <div className="mx-3 mb-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-center shadow-lg">
              <p className="font-kufi text-sm font-bold text-emerald-700">أتممتِ وردكِ — بوركتِ!</p>
              <button type="button" onClick={restart} className="mt-1 text-sm font-bold text-plum-700 underline">
                إعادة من أوله
              </button>
            </div>
          )}
          <div ref={barRef} className="bg-white pb-[max(env(safe-area-inset-bottom),10px)] shadow-[0_-6px_18px_rgba(77,51,64,0.10)]">
            <div className="h-[3px] bg-cream-dark">
              <div className="h-full bg-gold transition-all" style={{ width: `${progressPct}%` }} />
            </div>
            <p className="mt-1.5 truncate px-3 text-center text-[11px] font-bold text-silver-600">
              <span className="font-kufi text-plum-800">{refLabel(cur.surah, cur.ayah)}</span>
              {" · "}
              {preparing
                ? "جارٍ تجهيز التلاوة…"
                : phase === "link"
                  ? `ربط ${ar(ayahs[Math.max(0, idx - (LINK_MAX - 1))].ayah)}–${ar(ayahs[idx].ayah)}`
                  : `آية ${ar(idx + 1)} من ${ar(ayahs.length)}${perAyah > 1 ? ` · تكرار ${ar(Math.min(rep + 1, perAyah))}/${ar(perAyah)}` : ""}`}
              {loops !== 1 && ` · ${loops === 0 ? `الدورة ${ar(loopNo + 1)}` : `الدورة ${ar(loopNo + 1)}/${ar(loops)}`}`}
            </p>
            <div className="mt-2 grid grid-cols-5 items-center px-2">
              {tab("layers", "القسم", () => setSheet("sec"), sheet === "sec")}
              {tab("repeat", "التكرار", () => setSheet("rep"), sheet === "rep")}
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={toggle}
                  className="flex h-14 w-14 items-center justify-center rounded-full bg-gold text-white shadow-lg transition active:scale-95"
                  aria-label={playing ? "إيقاف" : "تشغيل"}
                >
                  {preparing ? <span className="animate-pulse text-base">…</span> : playing ? <Icon name="pause" size={26} /> : <Icon name="play" size={26} />}
                </button>
              </div>
              {tab("quiz", "اختبري", () => {
                setHide(hide ? false : "all");
                setRevealed(new Set());
              }, !!hide)}
              {tab("more", "المزيد", () => setSheet("more"), sheet === "more")}
            </div>
          </div>
        </div>
      </div>

      {/* 🎙️ سمّعي وسجّلي صوتكِ — تُخفى الآيات أثناء التسجيل ثم تُكشف للمقارنة */}
      <div id="mem-rec" />
      <VoiceRecorder
        label={`${refLabel(from.surah, from.ayah)} ← ${refLabel(to.surah, to.ayah)}`}
        onStart={() => {
          const el = audioRef.current;
          if (el && playing) {
            el.pause();
            setPlaying(false);
          }
          setHide((h) => h || "all");
          setRevealed(new Set());
        }}
        onStop={() => setHide(false)}
      />

      {/* ③ لوحة «التكرار» */}
      <Sheet open={sheet === "rep"} onClose={() => setSheet(null)} title="التكرار">
        <div className="grid gap-3">
          {extraSettings}
          <div>
            <span className="mb-1 block text-xs font-bold text-plum-700">تكرار كل آية</span>
            <div className="flex gap-1.5">
              {REPEATS.map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => {
                    setPerAyah(n);
                    savePrefs({ perAyah: n });
                  }}
                  className={`flex-1 rounded-xl py-2 text-sm font-bold transition ${
                    perAyah === n ? "bg-plum-600 text-white" : "bg-cream text-silver-600"
                  }`}
                >
                  ×{ar(n)}
                </button>
              ))}
            </div>
          </div>
          <div>
            <span className="mb-1 block text-xs font-bold text-plum-700">طريقة التكرار</span>
            <div className="flex gap-1.5">
              {(
                [
                  { v: "each", label: "كل آية وحدها" },
                  { v: "link", label: "تراكمي (ربط)" },
                ] as const
              ).map((o) => (
                <button
                  key={o.v}
                  type="button"
                  onClick={() => {
                    setMode(o.v);
                    setPhase("new");
                    savePrefs({ mode: o.v });
                  }}
                  className={`flex-1 rounded-xl py-2 text-xs font-bold transition ${
                    mode === o.v ? "bg-plum-600 text-white" : "bg-cream text-silver-600"
                  }`}
                >
                  {o.label}
                </button>
              ))}
            </div>
            {mode === "link" && (
              <p className="mt-1 text-[10px] font-bold text-silver-600">
                تُكرَّر الآية الجديدة، ثم تُقرأ مع ما قبلها لتترابط: ١ ← ١–٢ ← ١–٣ … (حتى ١٠ آيات)
              </p>
            )}
          </div>
          <div>
            <span className="mb-1 block text-xs font-bold text-plum-700">عدد مرات تكرار الورد</span>
            <div className="flex gap-1.5">
              {LOOPS.map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => {
                    setLoops(n);
                    savePrefs({ loops: n });
                  }}
                  className={`flex-1 rounded-xl py-2 text-xs font-bold transition ${
                    loops === n ? "bg-plum-600 text-white" : "bg-cream text-silver-600"
                  }`}
                >
                  {n === 0 ? "∞ بلا توقف" : n === 1 ? "مرة" : `×${ar(n)}`}
                </button>
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setEcho(!echo);
              savePrefs({ echo: !echo });
            }}
            className={`flex items-center justify-between gap-2 rounded-xl border-2 px-3 py-2.5 text-start text-sm font-bold transition ${
              echo ? "border-plum-600 bg-plum-50 text-plum-800" : "border-cream-dark text-silver-600"
            }`}
          >
            <span>«ردّدي بعدي» — يصمت بعد كل آية لتردّديها</span>
            <span
              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border-2 text-xs ${
                echo ? "border-plum-600 bg-plum-600 text-white" : "border-silver-400 text-transparent"
              }`}
            >
              ✓
            </span>
          </button>
        </div>
      </Sheet>

      {/* ④ لوحة «المزيد» */}
      <Sheet open={sheet === "more"} onClose={() => setSheet(null)} title="المزيد">
        <div className="grid gap-3">
          <div className="grid grid-cols-5 gap-1">
            {tile("mic", "سجّلي صوتكِ", () => {
              setSheet(null);
              window.setTimeout(() => document.getElementById("mem-rec")?.scrollIntoView({ behavior: "smooth", block: "start" }), 150);
            })}
            {tile(view === "page" ? "doc" : "reading", view === "page" ? "الآية مكبّرة" : "صفحة المصحف", () => {
              const v = view === "page" ? "text" : "page";
              setView(v);
              savePrefs({ view: v });
              setSheet(null);
            })}
            {view === "page" &&
              tile("expand", "تكبير", () => {
                setSheet(null);
                setFull(true);
              })}
            {tile("prev", "الآية السابقة", () => jump(-1))}
            {tile("next", "الآية التالية", () => jump(1))}
          </div>
          <button
            type="button"
            onClick={() => {
              setCalmOn(!calmOn);
              savePrefs({ calm: !calmOn });
            }}
            className={`flex items-center justify-between gap-2 rounded-xl border-2 px-3 py-2.5 text-start text-sm font-bold transition ${
              calmOn ? "border-plum-600 bg-plum-50 text-plum-800" : "border-cream-dark text-silver-600"
            }`}
          >
            <span>الوضع الهادئ — تختفي الأدوات أثناء التلاوة ويبقى المصحف</span>
            <span
              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border-2 text-xs ${
                calmOn ? "border-plum-600 bg-plum-600 text-white" : "border-silver-400 text-transparent"
              }`}
            >
              ✓
            </span>
          </button>
          <label className="block">
            <span className="mb-1 block text-xs font-bold text-plum-700">القارئ</span>
            <select
              className="w-full rounded-xl border border-cream-dark bg-white px-3 py-2.5 text-sm font-bold text-ink"
              value={reciter}
              onChange={(e) => {
                const r = e.target.value as ReciterId;
                setReciter(r);
                savePrefs({ reciter: r });
              }}
            >
              {RECITERS.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </label>
          <div>
            <span className="mb-1 block text-xs font-bold text-plum-700">سرعة التلاوة</span>
            <div className="flex gap-1.5">
              {RATES.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => {
                    setRate(r);
                    savePrefs({ rate: r });
                  }}
                  className={`flex-1 rounded-xl py-2 text-xs font-bold transition ${
                    rate === r ? "bg-plum-600 text-white" : "bg-cream text-silver-600"
                  }`}
                >
                  {rateLabel(r)}
                </button>
              ))}
            </div>
          </div>
        </div>
      </Sheet>

      {/* 🌙 الوضع الهادئ: المصحف وزر التشغيل فقط — أي لمسة تعيد الأدوات */}
      {calm && !full && (
        <div className="fixed inset-0 z-[80] flex flex-col bg-cream px-2 pb-[max(env(safe-area-inset-bottom),10px)] pt-[max(env(safe-area-inset-top),10px)]">
          <div className="min-h-0 flex-1">
            <MushafPage fill swipeOnly page={page} currentKey={`${cur.surah}:${cur.ayah}`} wardKeys={wardKeys} />
          </div>
          <div className="mx-1 mt-2 h-[3px] overflow-hidden rounded-full bg-cream-dark">
            <div className="h-full bg-gold transition-all" style={{ width: `${progressPct}%` }} />
          </div>
          <p className="mt-1.5 h-14 truncate text-center text-[11px] font-bold text-silver-600">
            {echoing ? "ردّدي الآن…" : `${refLabel(cur.surah, cur.ayah)} · المسي الشاشة لإظهار الأدوات`}
          </p>
          <button type="button" aria-label="إظهار الأدوات" onClick={() => setCalm(false)} className="absolute inset-0 z-10" />
          <button
            type="button"
            onClick={toggle}
            aria-label="إيقاف"
            className="absolute bottom-[max(env(safe-area-inset-bottom),10px)] left-1/2 z-20 flex h-11 w-11 -translate-x-1/2 items-center justify-center rounded-full bg-gold text-white shadow-lg active:scale-95"
          >
            <Icon name="pause" size={20} />
          </button>
        </div>
      )}

      {/* ⛶ ملء الشاشة */}
      {full && (
        <div className="fixed inset-0 z-[80] flex flex-col bg-cream px-2 pb-[max(env(safe-area-inset-bottom),8px)] pt-[max(env(safe-area-inset-top),8px)]">
          <div className="mb-1.5 flex items-center justify-between gap-2 px-1">
            <button
              type="button"
              onClick={() => setFull(false)}
              className="rounded-full bg-white px-3 py-1.5 text-sm font-bold text-plum-700 shadow-sm"
              aria-label="إغلاق ملء الشاشة"
            >
              ✕ تصغير
            </button>
            <span className="text-[11px] font-bold text-silver-600">
              {refLabel(cur.surah, cur.ayah)} · آية {ar(playIdx + 1)} من {ar(ayahs.length)}
            </span>
          </div>
          <div className="min-h-0 flex-1">
            <MushafPage fill page={page} currentKey={`${cur.surah}:${cur.ayah}`} wardKeys={wardKeys} onPick={goTo} confirmPick={playing} onTurn={turn} onBack={back} hide={hide || undefined} revealed={revealed} onReveal={reveal} />
          </div>
          <div className="mt-2">{controls(false)}</div>
        </div>
      )}
    </div>
  );
}
