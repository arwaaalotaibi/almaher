"use client";

import { useForceLight } from "@/components/theme-toggle";
import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { toCanvas } from "html-to-image";
import { cardLink, prettyToken, PRINT_MEMBER_CARDS_KEY, type PrintMemberCard } from "@/lib/membership";

const ar = (n: number) => n.toLocaleString("ar-EG");

/** تصوير صفحة واحدة إلى canvas. بعض المتصفحات (سفاري) تُسقط الصور المضمَّنة في أول
    التقاط فيخرج مكان الباركود فارغاً، لذا: التقاطان تمهيديان خفيفان ثم الالتقاط الفعلي،
    ثم يُرسم كل باركود مباشرة فوق مكانه (بميل الظرف نفسه) فلا يعتمد على الالتقاط أبداً. */
async function capturePage(pageEl: HTMLElement): Promise<HTMLCanvasElement> {
  const opts = { cacheBust: true, backgroundColor: "#ffffff" };
  for (let k = 0; k < 2; k++) await toCanvas(pageEl, { ...opts, pixelRatio: 1 });
  const canvas = await toCanvas(pageEl, { ...opts, pixelRatio: 3 });
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  const pr = pageEl.getBoundingClientRect();
  const scale = canvas.width / pr.width;
  ctx.imageSmoothingEnabled = false;
  for (const el of Array.from(pageEl.querySelectorAll<HTMLImageElement>("img.qr"))) {
    const env = el.closest<HTMLElement>(".env");
    if (!env || !el.src) continue;
    // زاوية ميل الظرف من مصفوفة التحويل الفعلية
    const m = new DOMMatrixReadOnly(getComputedStyle(env).transform);
    const angle = Math.atan2(m.b, m.a);
    const r = el.getBoundingClientRect(); // مركز الصندوق المحيط = مركز الباركود المائل
    const cx = (r.left + r.width / 2 - pr.left) * scale;
    const cy = (r.top + r.height / 2 - pr.top) * scale;
    const w = el.offsetWidth * scale;
    const h = el.offsetHeight * scale;
    const img = new Image();
    img.src = el.src;
    await img.decode();
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.drawImage(img, -w / 2, -h / 2, w, h);
    ctx.restore();
  }
  return canvas;
}

/** 🖨️ بطاقات عضوية المتميزات — «بطاقة التميز» كاملة بتصميم الجمعية (public/tamayoz-card.jpg)
    وعليها ظرف صغير معلّق فيه باركود العضوية ورصيدها. بطاقة بلا اسم: أول طالبة تفتح
    الباركود تنضم للعضوية. بحجمين: ربع A4 (أربع في الورقة، بالعرض) أو نصف A4 (اثنتان). */
export default function PrintMemberCardsPage() {
  useForceLight(); // 🖨️ الطباعة فاتحة دائماً
  const [data, setData] = useState<PrintMemberCard[] | null | undefined>(undefined);
  const [qrs, setQrs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false); // جاري توليد PDF
  const [size, setSize] = useState<"quarter" | "half">("quarter"); // حجم البطاقة
  const pagesRef = useRef<HTMLDivElement>(null);

  /** توليد PDF بصفحات A4 دقيقة: كل صفحة تُصوَّر كما هي على الشاشة (٢١٠×٢٩٧ ملم) بدقة
      عالية وتوضع صورةً على صفحة PDF — لا يتدخّل المتصفح بهوامش أو فواصل. الباركود مائل
      مع الظرف فيُلتقط ضمن الصورة نفسها (الدقة العالية تبقيه واضحاً للكاميرا) */
  const downloadPdf = async () => {
    if (busy || !pagesRef.current) return;
    setBusy(true);
    try {
      const { jsPDF } = await import("jspdf");
      const wide = size === "quarter"; // ربع A4: الورقة بالعرض
      const orientation = wide ? "landscape" : "portrait";
      const [pw, ph] = wide ? [297, 210] : [210, 297];
      const pdf = new jsPDF({ unit: "mm", format: "a4", orientation });
      const pageEls = Array.from(pagesRef.current.querySelectorAll<HTMLElement>(".page"));
      for (let i = 0; i < pageEls.length; i++) {
        const jpg = (await capturePage(pageEls[i])).toDataURL("image/jpeg", 0.95);
        if (i > 0) pdf.addPage("a4", orientation);
        pdf.addImage(jpg, "JPEG", 0, 0, pw, ph, undefined, "FAST");
      }
      const fileName = "بطاقات-عضوية-المتميزات.pdf";
      const blob = pdf.output("blob");
      const file = new File([blob], fileName, { type: "application/pdf" });
      // على الجوال: ورقة المشاركة (حفظ في الملفات / طباعة / إرسال)
      if (typeof navigator.share === "function" && navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: fileName });
          return;
        } catch {
          /* ألغت المشاركة — نكمل بالتنزيل */
        }
      }
      pdf.save(fileName);
    } catch {
      window.alert("تعذّر توليد الملف — حاولي من جديد");
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem(PRINT_MEMBER_CARDS_KEY);
      setData(raw ? (JSON.parse(raw) as PrintMemberCard[]) : null);
    } catch {
      setData(null);
    }
  }, []);

  // توليد QR لكل بطاقة (رابط فتحها)
  useEffect(() => {
    if (!data) return;
    let alive = true;
    (async () => {
      const out: Record<string, string> = {};
      for (const r of data) {
        try {
          out[r.token] = await QRCode.toDataURL(cardLink(r.token), {
            errorCorrectionLevel: "M",
            margin: 0,
            width: 700,
            color: { dark: "#4b4a2f", light: "#ffffff" },
          });
        } catch {
          /* بلا QR — تبقى البطاقة بالرمز فقط */
        }
      }
      if (alive) setQrs(out);
    })();
    return () => {
      alive = false;
    };
  }, [data]);

  const back = () => {
    if (window.history.length > 1) window.history.back();
    else window.location.assign("/");
  };

  if (data === undefined) return <main className="p-8" />;

  if (!data || data.length === 0) {
    return (
      <main className="mx-auto max-w-md px-4 py-16 text-center">
        <p className="text-3xl">🖨️</p>
        <p className="mt-2 font-kufi font-bold text-plum-800">لا توجد بطاقات للطباعة</p>
        <p className="mt-1 text-sm text-silver-600">
          ارجعي إلى صفحة «عضوية المتميزات» واضغطي زر الطباعة
        </p>
        <button
          type="button"
          onClick={back}
          className="mt-5 rounded-xl bg-plum-600 px-5 py-2.5 text-sm font-bold text-white"
        >
          → رجوع
        </button>
      </main>
    );
  }

  // أربع بطاقات في الورقة (ربع A4) أو اثنتان (نصف A4)
  const per = size === "quarter" ? 4 : 2;
  const pages: PrintMemberCard[][] = [];
  for (let i = 0; i < data.length; i += per) pages.push(data.slice(i, i + per));

  return (
    <main className="pmc">
      {/* المقاسات داخل البطاقة بوحدة em = ١٪ من عرضها، فيبقى الظرف في مكانه مهما كان المقاس */}
      <style>{`
        .pmc{font-family:'Cairo','Amiri','Geeza Pro',sans-serif;color:#3a2a32;background:#f7f4f1;min-height:100dvh;padding-bottom:34px}
        .pmc .bar{position:sticky;top:0;z-index:10;display:flex;gap:10px;justify-content:space-between;align-items:center;background:#f2efec;padding:12px 14px;border-bottom:1px solid #e0d6dc}
        .pmc .bar button{font-family:inherit;font-size:17px;font-weight:700;border:none;border-radius:12px;padding:11px 20px;cursor:pointer}
        .pmc .back{background:#e8dfe4;color:#5d3f4e}
        .pmc .print{background:#5d3f4e;color:#fff}
        .pmc .bar .meta{font-size:14px;color:#5d3f4e;font-weight:700}
        .pmc .bar button:disabled{opacity:.6;cursor:wait}
        .pmc .note{max-width:210mm;margin:12px auto 0;padding:0 12px;text-align:center;font-size:13px;color:#6f5f68}
        .pmc .pages{display:flex;flex-direction:column;gap:16px;align-items:center;padding:16px 0}
        .pmc .page{width:210mm;height:297mm;box-sizing:border-box;padding:6mm 8mm;background:#fff;box-shadow:0 2px 12px rgba(77,51,64,.12);display:flex;flex-direction:column;justify-content:space-around;align-items:center}
        .pmc .page.quarter{width:297mm;height:210mm;padding:4mm;display:grid;grid-template-columns:1fr 1fr;grid-template-rows:1fr 1fr;place-items:center}
        .pmc .page.quarter .card{width:139mm;height:98.6mm;font-size:1.39mm}
        .pmc .sizes{display:flex;gap:8px;justify-content:center;margin-top:12px}
        .pmc .sizes button{font-family:inherit;font-size:14px;font-weight:700;border:1.5px solid #d9c8d1;border-radius:999px;padding:7px 18px;cursor:pointer;background:#fff;color:#5d3f4e}
        .pmc .sizes button.on{background:#5d3f4e;color:#fff;border-color:#5d3f4e}
        .pmc .cell{border:1px dashed #b9b78f;padding:1.5mm}
        .pmc .card{position:relative;width:190mm;height:134.8mm;font-size:1.9mm;overflow:hidden;background:#f7f3ec;color:#4b4a2f;direction:rtl}
        .pmc .card>img.bg{position:absolute;inset:0;width:100%;height:100%;display:block}
        .pmc .string{position:absolute;left:27.4em;top:53.8em;width:20.5em;height:.22em;background:#5c5b3c;transform:rotate(28deg);transform-origin:left center}
        .pmc .env{position:absolute;left:6.4em;top:31.5em;width:22.6em;height:34.2em;background:#a8a56e;border-radius:1.3em;overflow:hidden;transform:rotate(-6deg);box-shadow:0 1em 2.4em rgba(60,60,30,.38);text-align:center}
        .pmc .flap{position:absolute;left:0;right:0;top:0;height:9.5em;background:#5c5b3c;clip-path:polygon(0 0,100% 0,50% 100%)}
        .pmc .hole{position:absolute;top:1em;left:50%;margin-left:-.8em;width:1.6em;height:1.6em;border-radius:50%;background:#ece7e2;border:.25em solid #f7f3ec;box-sizing:border-box}
        .pmc .gift{position:absolute;left:0;right:0;top:3.2em;font-size:1.5em;font-weight:800;color:#f7f3ec;line-height:1.2}
        .pmc .in{position:absolute;left:1.8em;right:1.8em;top:10em;background:#f7f3ec;border-radius:1em;padding:1em 1em .7em;display:flex;flex-direction:column;align-items:center}
        .pmc .qr{width:100%;aspect-ratio:1;display:block;background:#fff;border-radius:.5em;image-rendering:pixelated}
        .pmc .code{font-size:.95em;font-weight:800;letter-spacing:.1em;color:#6b6a45;direction:ltr;line-height:1.2;margin-top:.45em;font-family:ui-monospace,Menlo,monospace}
        .pmc .no{position:absolute;bottom:.4em;left:.9em;font-size:.8em;color:#f7f3ec;font-weight:700}
      `}</style>

      <div className="bar">
        <button type="button" className="back" onClick={back}>
          → رجوع
        </button>
        <span className="meta">عدد البطاقات {ar(data.length)}</span>
        <button type="button" className="print" onClick={downloadPdf} disabled={busy}>
          {busy ? "⏳ جاري التجهيز…" : "⬇️ تنزيل PDF"}
        </button>
      </div>
      <div className="sizes">
        <button type="button" className={size === "quarter" ? "on" : ""} onClick={() => setSize("quarter")}>
          ربع A4، أربع في الورقة
        </button>
        <button type="button" className={size === "half" ? "on" : ""} onClick={() => setSize("half")}>
          نصف A4، اثنتان في الورقة
        </button>
      </div>
      <p className="note">
        نزّلي الملف ثم اطبعيه على ورق A4 مقوّى، وعلى كل بطاقة ظرف صغير فيه باركود مختلف. قصّيها على
        الخطوط المنقّطة.
        {size === "quarter" ? " هذا الحجم يُطبع والورقة بالعرض." : ""}
      </p>

      <div className="pages" ref={pagesRef}>
        {pages.map((group, pi) => (
          <div key={pi} className={`page ${size}`}>
            {group.map((r) => (
              <div key={r.token} className="cell">
                <div className="card">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img className="bg" src="/tamayoz-card.jpg" alt="" />
                  <span className="string" />
                  <div className="env">
                    <span className="flap" />
                    <span className="hole" />
                    <div className="gift">هديتكِ</div>
                    <div className="in">
                      {qrs[r.token] ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img className="qr" src={qrs[r.token]} alt="" />
                      ) : (
                        <span className="qr" />
                      )}
                      <div className="code">{prettyToken(r.token)}</div>
                    </div>
                    <div className="no">{ar(r.no)}</div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        ))}
      </div>
    </main>
  );
}
