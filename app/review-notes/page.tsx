"use client";

import { useEffect, useState } from "react";
import { useForceLight } from "@/components/theme-toggle";
import { NOTES_PRINT_KEY } from "@/lib/exam-review";

interface Payload {
  scope: string;
  rows: { where: string; type: string; text: string }[];
}
const ar = (n: number) => n.toLocaleString("ar-EG");
const count = (n: number) => (n === 1 ? "موضع واحد" : n === 2 ? "موضعان" : n <= 10 ? `${ar(n)} مواضع` : `${ar(n)} موضعاً`);

/** 🖨️ ورقة «مواضع أخطائي» — تُطبع أو تُحفظ صورة لمراجعتها قبل الاختبار (خاصة بالطالبة) */
export default function ReviewNotesPrint() {
  useForceLight(); // 🖨️ الطباعة فاتحة دائماً
  const [data, setData] = useState<Payload | null | undefined>(undefined);

  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem(NOTES_PRINT_KEY);
      setData(raw ? (JSON.parse(raw) as Payload) : null);
    } catch {
      setData(null);
    }
  }, []);

  const back = () => {
    if (window.history.length > 1) window.history.back();
    else window.location.assign("/");
  };

  if (data === undefined) return <main className="p-8" />;
  if (!data || !Array.isArray(data.rows) || data.rows.length === 0) {
    return (
      <main className="mx-auto max-w-md px-4 py-16 text-center">
        <p className="text-3xl">📒</p>
        <p className="mt-2 font-kufi font-bold text-plum-800">لا توجد مواضع للطباعة</p>
        <p className="mt-1 text-sm text-silver-600">ارجعي إلى «مراجعتي» وافتحي «مواضع أخطائي» من جديد</p>
        <button type="button" onClick={back} className="mt-5 rounded-xl bg-plum-600 px-5 py-2.5 text-sm font-bold text-white">
          → رجوع
        </button>
      </main>
    );
  }

  return (
    <main className="rn">
      <style>{`
        .rn{font-family:'Amiri','Traditional Arabic','Geeza Pro','Times New Roman',serif;color:#3a2a32;background:#fff;min-height:100dvh;padding:0 0 34px}
        .rn .bar{position:sticky;top:0;z-index:10;display:flex;gap:10px;justify-content:space-between;background:#f2efec;padding:12px 14px;border-bottom:1px solid #e0d6dc}
        .rn .bar button{font-family:inherit;font-size:17px;font-weight:700;border:none;border-radius:12px;padding:11px 20px;cursor:pointer}
        .rn .back{background:#e8dfe4;color:#5d3f4e}
        .rn .print{background:#5d3f4e;color:#fff}
        .rn .sheet{padding:22px 16px;max-width:820px;margin:0 auto}
        .rn h1{font-size:27px;color:#5d3f4e;text-align:center;margin:0}
        .rn .sub{text-align:center;font-size:15px;color:#7d6a74;margin:4px 0 14px;border-bottom:2px solid #a8894f;padding-bottom:10px}
        .rn table{width:100%;border-collapse:collapse;font-size:17px}
        .rn th{background:#5d3f4e;color:#fff;padding:8px 6px;font-size:15px;text-align:right}
        .rn td{border-bottom:1px solid #e0d6dc;padding:9px 6px;vertical-align:top}
        .rn td.n{width:34px;color:#7d6a74;text-align:center}
        .rn td.w{font-weight:700;white-space:nowrap}
        .rn td.c{width:44px;text-align:center}
        .rn .box{display:inline-block;width:20px;height:20px;border:2px solid #7d5a6c;border-radius:5px}
        .rn .foot{text-align:center;font-size:15px;color:#7d6a74;margin-top:16px}
        @media print{.rn .bar{display:none}.rn{padding:0}.rn .sheet{padding:0}@page{margin:14mm}}
      `}</style>
      <div className="bar">
        <button type="button" className="back" onClick={back}>
          → رجوع
        </button>
        <button type="button" className="print" onClick={() => window.print()}>
          🖨️ طباعة
        </button>
      </div>
      <div className="sheet">
        <h1>📒 مواضع أخطائي</h1>
        <p className="sub">
          {data.scope} · {count(data.rows.length)}
        </p>
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>الموضع</th>
              <th>النوع</th>
              <th>ملاحظتي</th>
              <th>أتقنتُه</th>
            </tr>
          </thead>
          <tbody>
            {data.rows.map((r, i) => (
              <tr key={i}>
                <td className="n">{ar(i + 1)}</td>
                <td className="w">{r.where}</td>
                <td>{r.type}</td>
                <td>{r.text}</td>
                <td className="c">
                  <span className="box" />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="foot">ثبّت الله القرآن في صدركِ 🤍</p>
      </div>
    </main>
  );
}
