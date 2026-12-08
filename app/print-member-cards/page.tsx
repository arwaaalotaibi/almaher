"use client";

import { useForceLight } from "@/components/theme-toggle";
import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { toJpeg } from "html-to-image";
import { cardLink, prettyToken, PRINT_MEMBER_CARDS_KEY, type PrintMemberCard } from "@/lib/membership";

const ar = (n: number) => n.toLocaleString("ar-EG");

/** 🖨️ بطاقات عضوية المتميزات — بطاقات جاهزة بلا اسم (باركود + رمز + رصيد)،
    أربع بطاقات في صفحة A4 مع خطوط قصّ. أول طالبة تفتح البطاقة تنضم للعضوية */
export default function PrintMemberCardsPage() {
  useForceLight(); // 🖨️ الطباعة فاتحة دائماً
  const [data, setData] = useState<PrintMemberCard[] | null | undefined>(undefined);
  const [qrs, setQrs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false); // جاري توليد PDF
  const pagesRef = useRef<HTMLDivElement>(null);

  /** توليد PDF بصفحات A4 دقيقة: كل صفحة تُصوَّر كما هي على الشاشة (٢١٠×٢٩٧ ملم)
      وتوضع صورةً على صفحة PDF — لا يتدخّل المتصفح بهوامش أو فواصل، فلا ورقة فارغة */
  const downloadPdf = async () => {
    if (busy || !pagesRef.current) return;
    setBusy(true);
    try {
      const { jsPDF } = await import("jspdf");
      const pdf = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait" });
      const pageEls = Array.from(pagesRef.current.querySelectorAll<HTMLElement>(".page"));
      // QR بدقة عالية يُرسم مباشرة في PDF (لا يُلتقط ضمن صورة الصفحة حتى لا يتشوّش)
      const hiRes: Record<string, string> = {};
      for (const r of data ?? []) {
        hiRes[r.token] = await QRCode.toDataURL(cardLink(r.token), {
          errorCorrectionLevel: "M",
          margin: 0,
          width: 600,
          color: { dark: "#3b2531", light: "#ffffff" },
        });
      }
      for (let i = 0; i < pageEls.length; i++) {
        const page = pageEls[i];
        const qrEls = Array.from(page.querySelectorAll<HTMLImageElement>("img.qr"));
        // نخفي QR أثناء التقاط الصفحة (يبقى مكانه محفوظاً) ثم نضعه بدقته الكاملة
        for (const q of qrEls) q.style.visibility = "hidden";
        let jpg: string;
        try {
          jpg = await toJpeg(page, { pixelRatio: 2, quality: 0.92, cacheBust: true, backgroundColor: "#ffffff" });
        } finally {
          for (const q of qrEls) q.style.visibility = "";
        }
        if (i > 0) pdf.addPage("a4", "portrait");
        pdf.addImage(jpg, "JPEG", 0, 0, 210, 297, undefined, "FAST");

        const pr = page.getBoundingClientRect();
        const k = 210 / pr.width; // بكسل → ملم
        for (const q of qrEls) {
          const code = q.dataset.code ?? "";
          const src = hiRes[code];
          if (!src) continue;
          const cs = getComputedStyle(q);
          const r = q.getBoundingClientRect();
          const padL = parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth);
          const padT = parseFloat(cs.paddingTop) + parseFloat(cs.borderTopWidth);
          const w = r.width - padL - parseFloat(cs.paddingRight) - parseFloat(cs.borderRightWidth);
          const h = r.height - padT - parseFloat(cs.paddingBottom) - parseFloat(cs.borderBottomWidth);
          pdf.addImage(src, "PNG", (r.left - pr.left + padL) * k, (r.top - pr.top + padT) * k, w * k, h * k, undefined, "FAST");
        }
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

  // توليد QR لكل رمز (رابط دخول مباشر)
  useEffect(() => {
    if (!data) return;
    let alive = true;
    (async () => {
      const out: Record<string, string> = {};
      for (const r of data) {
        try {
          out[r.token] = await QRCode.toDataURL(cardLink(r.token), {
            errorCorrectionLevel: "M",
            margin: 1,
            width: 400,
            color: { dark: "#3b2531", light: "#ffffff" },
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

  // أربع بطاقات في كل صفحة A4
  const pages: PrintMemberCard[][] = [];
  for (let i = 0; i < data.length; i += 4) pages.push(data.slice(i, i + 4));

  return (
    <main className="print-codes">
      <style>{`
        .print-codes{font-family:'Cairo','Amiri','Geeza Pro',sans-serif;color:#3a2a32;background:#f7f4f1;min-height:100dvh;padding-bottom:34px}
        .print-codes .bar{position:sticky;top:0;z-index:10;display:flex;gap:10px;justify-content:space-between;align-items:center;background:#f2efec;padding:12px 14px;border-bottom:1px solid #e0d6dc}
        .print-codes .bar button{font-family:inherit;font-size:17px;font-weight:700;border:none;border-radius:12px;padding:11px 20px;cursor:pointer}
        .print-codes .back{background:#e8dfe4;color:#5d3f4e}
        .print-codes .print{background:#5d3f4e;color:#fff}
        .print-codes .bar .meta{font-size:14px;color:#5d3f4e;font-weight:700}
        .print-codes .bar button:disabled{opacity:.6;cursor:wait}
        .print-codes .note{max-width:210mm;margin:12px auto 0;padding:0 12px;text-align:center;font-size:13px;color:#6f5f68}
        /* صفحة A4 صريحة: ٢١٠×٢٩٧ ملم، هوامش داخلية، وشبكة ٢×٢ ثابتة */
        .print-codes .pages{display:flex;flex-direction:column;gap:16px;align-items:center;padding:16px 0}
        .print-codes .page{width:210mm;height:297mm;box-sizing:border-box;padding:8mm;background:#fff;box-shadow:0 2px 12px rgba(77,51,64,.12);display:grid;grid-template-columns:1fr 1fr;grid-template-rows:1fr 1fr}
        .print-codes .cell{border:1px dashed #c9b6c0;padding:3mm;box-sizing:border-box;min-height:0;min-width:0}
        .print-codes .card{height:100%;box-sizing:border-box;border:2px solid #c9a96a;border-radius:16px;padding:0 5mm 4mm;display:flex;flex-direction:column;align-items:center;text-align:center;background:#fff;position:relative;overflow:hidden}
        .print-codes .card>*{flex-shrink:0}
        .print-codes .top{align-self:stretch;margin:0 -5mm;padding:4mm 5mm 4mm;background:linear-gradient(135deg,#3b2531 0%,#5d3f4e 55%,#7d5a6c 100%);border-bottom:2px solid #c9a96a;display:flex;flex-direction:column;align-items:center}
        .print-codes .card img.logo{height:12mm;background:#fff;border-radius:8px;padding:1mm 2mm}
        .print-codes .brand{font-size:10.5px;color:#e6d3dc;font-weight:700;margin-top:1.5mm}
        .print-codes .app{font-size:21px;font-weight:800;color:#f3e3c2;margin-top:1mm;line-height:1.3}
        .print-codes .invite{font-size:11.5px;color:#fff;font-weight:700;margin-top:0.5mm}
        .print-codes .qr{width:40mm;height:40mm;margin-top:4mm;image-rendering:pixelated;border:1.5px solid #c9a96a;border-radius:8px;padding:1.5mm;background:#fff;box-sizing:content-box}
        .print-codes .pts{font-size:13px;color:#5d3f4e;font-weight:700;margin-top:3mm;background:#faf3e3;border:1px solid #e6d2a4;border-radius:999px;padding:0.8mm 5mm}
        .print-codes .pts b{font-size:17px;color:#8a6a2c}
        .print-codes .code{font-size:19px;font-weight:800;letter-spacing:0.14em;color:#5d3f4e;direction:ltr;line-height:1.2;margin-top:2.5mm;font-family:ui-monospace,Menlo,monospace}
        .print-codes .hint{font-size:10px;color:#6f5f68;margin-top:auto;padding-top:2mm;line-height:1.6}
        .print-codes .no{position:absolute;bottom:2mm;left:3.5mm;font-size:9px;color:#b7a7af;font-weight:700}
        @media print{
          @page{size:A4 portrait;margin:10mm}
          html,body{background:#fff !important;margin:0;padding:0;height:auto}
          .print-codes{background:#fff;padding:0;min-height:0}
          .print-codes .bar,.print-codes .note{display:none}
          .print-codes .pages{display:block;padding:0;gap:0}
          /* الصفحة بعرض المساحة المتاحة (لا ٢١٠ ملم ثابتة) وارتفاع ٢٥٦ ملم:
             يتّسع لأي هوامش يفرضها المتصفح (كروم أو سفاري أو الجوال) فلا تفيض ورقة فارغة */
          .print-codes .page{width:100%;height:auto;padding:0;grid-template-rows:128mm 128mm;box-shadow:none;margin:0;overflow:hidden;break-inside:avoid;page-break-inside:avoid;-webkit-print-color-adjust:exact;print-color-adjust:exact}
          .print-codes .page + .page{break-before:page;page-break-before:always}
          .print-codes .cell{padding:2mm}
          .print-codes .card{padding:0 4mm 3mm}
          .print-codes .top{margin:0 -4mm;padding:3mm 4mm}
          .print-codes .card img.logo{height:10mm}
          .print-codes .app{font-size:19px}
          .print-codes .qr{width:34mm;height:34mm;margin-top:3mm}
          .print-codes .pts{margin-top:2mm}
          .print-codes .code{font-size:17px;margin-top:2mm}
          .print-codes .hint{padding-top:1.5mm}
        }
      `}</style>

      <div className="bar">
        <button type="button" className="back" onClick={back}>
          → رجوع
        </button>
        <span className="meta">
          عدد البطاقات {ar(data.length)}
        </span>
        <button type="button" className="print" onClick={downloadPdf} disabled={busy}>
          {busy ? "⏳ جاري التجهيز…" : "⬇️ تنزيل PDF"}
        </button>
      </div>
      <p className="note">
        نزّلي الملف ثم اطبعيه من أي جهاز: صفحات A4 مضبوطة، أربع بطاقات في كل صفحة.
      </p>

      <div className="pages" ref={pagesRef}>
        {pages.map((group, pi) => (
          <div key={pi} className="page">
            {group.map((r) => (
              <div key={r.token} className="cell">
                <div className="card">
                  <div className="top">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img className="logo" src="/logo.png" alt="" />
                    <div className="brand">جمعية الماهر بالقرآن وعلومه</div>
                    <div className="app">💎 عضوية المتميزات</div>
                    <div className="invite">بطاقة دعوة خاصة لكِ</div>
                  </div>
                  {qrs[r.token] ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img className="qr" src={qrs[r.token]} alt="" data-code={r.token} />
                  ) : (
                    <span className="qr" />
                  )}
                  {r.points > 0 && (
                    <div className="pts">
                      رصيد البطاقة <b>{ar(r.points)}</b> نقطة
                    </div>
                  )}
                  <div className="code">{prettyToken(r.token)}</div>
                  <div className="hint">
                    افتحي تطبيق الماهر ثم ⚙️ الإعدادات ثم «عندي بطاقة عضوية»
                    <br />
                    وصوّري هذا الباركود أو اكتبي الرمز، فتنضمّين للعضوية
                  </div>
                  <div className="no">{ar(r.no)}</div>
                </div>
              </div>
            ))}
          </div>
        ))}
      </div>
    </main>
  );
}
