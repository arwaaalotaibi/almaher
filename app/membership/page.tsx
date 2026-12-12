"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { halaqaTitle, useApp } from "@/lib/store";
import { RoleOnly } from "@/components/admin-only";
import { Field, inputCls, PageHeader, PrimaryBtn, Sheet, useHydrated } from "@/components/ui";
import { MemberCardFace } from "@/components/membership";
import { confirmDanger } from "@/lib/confirm";
import {
  addPoints,
  createCards,
  deleteCard,
  loadMembershipAdmin,
  prettyToken,
  printMemberCards,
  removeMember,
  setCardVoid,
  type MemberCard,
  type MembershipAdminData,
} from "@/lib/membership";

const ar = (n: number) => n.toLocaleString("ar-EG");
const toInt = (s: string) =>
  parseInt(s.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[^\d]/g, ""), 10) || 0;
const dayLabel = (iso: string) =>
  new Date(iso).toLocaleDateString("ar-u-ca-gregory-nu-arab", { day: "numeric", month: "long" });

/** 💎 عضوية المتميزات — الإدارة: صنع البطاقات وطباعتها، ومتابعة العضوات وأرصدتهن */
export default function MembershipPage() {
  return (
    <RoleOnly roles={["admin"]}>
      <Inner />
    </RoleOnly>
  );
}

function Inner() {
  const { students, halaqas } = useApp();
  const hydrated = useHydrated();
  const [data, setData] = useState<MembershipAdminData | null | undefined>(undefined);
  const [tab, setTab] = useState<"cards" | "members">("cards");
  const [count, setCount] = useState("10");
  const [points, setPoints] = useState("100");
  const [batch, setBatch] = useState("");
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<string | null>(null); // العضوة المفتوحة
  const [delta, setDelta] = useState("");
  const [reason, setReason] = useState("");

  const reload = useCallback(async () => {
    setData(await loadMembershipAdmin());
  }, []);
  useEffect(() => {
    void reload();
  }, [reload]);

  const nameOf = useCallback(
    (id: string | null) => students.find((s) => s.id === id)?.name ?? "طالبة محذوفة",
    [students]
  );
  const halaqaOf = useCallback(
    (id: string) => {
      const h = halaqas.find((x) => x.id === students.find((s) => s.id === id)?.halaqaId);
      return h ? halaqaTitle(h) : "";
    },
    [students, halaqas]
  );

  const balances = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of data?.ledger ?? []) m.set(r.studentId, (m.get(r.studentId) ?? 0) + r.points);
    return m;
  }, [data]);

  /** البطاقات مجموعةً بالدفعة (الأحدث أولاً). كل مرة صُنعت فيها بطاقات دفعة مستقلة ولو تكرر الاسم،
      فتُطبع آخر دفعة وحدها (بطاقات المرة الواحدة تشترك في وقت صنعها) */
  const batches = useMemo(() => {
    const out: { key: string; name: string; made: string; cards: MemberCard[] }[] = [];
    for (const c of data?.cards ?? []) {
      const name = c.batch || "بلا اسم";
      const key = `${name}|${c.createdAt}`;
      let g = out.find((x) => x.key === key);
      if (!g) out.push((g = { key, name, made: c.createdAt, cards: [] }));
      g.cards.push(c);
    }
    return out;
  }, [data]);

  if (!hydrated || data === undefined) return <main className="mx-auto max-w-2xl px-4 pt-10" />;

  if (data === null) {
    return (
      <main className="mx-auto max-w-2xl px-4 pb-24 pt-10">
        <PageHeader title="💎 عضوية المتميزات" back="/" />
        <div className="card rounded-2xl p-6 text-center">
          <p className="text-3xl">🛠️</p>
          <p className="mt-2 font-kufi font-bold text-plum-800">العضوية لم تُفعَّل في قاعدة البيانات بعد</p>
          <p className="mt-1 text-sm text-silver-600">تحتاج تشغيل ملف التهيئة مرة واحدة، أو تأكدي من الاتصال</p>
          <button type="button" onClick={() => void reload()} className="mt-4 text-sm font-bold text-plum-700 underline">
            🔄 إعادة المحاولة
          </button>
        </div>
      </main>
    );
  }

  const cards = data.cards;
  const opened = cards.filter((c) => c.studentId).length;
  const waiting = cards.filter((c) => !c.studentId && !c.void).length;
  const totalBalance = [...balances.values()].reduce((s, n) => s + n, 0);

  const make = async () => {
    const n = toInt(count);
    const p = toInt(points);
    if (busy) return;
    if (n < 1 || n > 200) {
      window.alert("عدد البطاقات من ١ إلى ٢٠٠");
      return;
    }
    if (p > 100000) {
      window.alert("الرصيد كبير جداً");
      return;
    }
    setBusy(true);
    const ok = await createCards(n, p, batch.trim());
    setBusy(false);
    if (!ok) {
      window.alert("تعذّر صنع البطاقات، حاولي من جديد");
      return;
    }
    setBatch("");
    await reload();
  };

  const act = async (fn: () => Promise<boolean>) => {
    if (busy) return;
    setBusy(true);
    const ok = await fn();
    setBusy(false);
    if (!ok) window.alert("تعذّر التنفيذ، حاولي من جديد");
    await reload();
  };

  const member = picked ? data.members.find((m) => m.studentId === picked) : undefined;
  const memberLedger = picked ? data.ledger.filter((r) => r.studentId === picked) : [];

  const applyDelta = async (sign: 1 | -1) => {
    const n = toInt(delta);
    if (!picked || n < 1) {
      window.alert("اكتبي عدد النقاط");
      return;
    }
    await act(() => addPoints(picked, sign * n, reason.trim() || (sign > 0 ? "إضافة من الإدارة" : "خصم من الإدارة")));
    setDelta("");
    setReason("");
  };

  return (
    <main className="mx-auto max-w-2xl px-4 pb-24 pt-10">
      <PageHeader title="💎 عضوية المتميزات" back="/" />

      <div className="mb-4 grid grid-cols-4 gap-2 text-center">
        {[
          { n: data.members.length, l: "عضوة" },
          { n: waiting, l: "بطاقة تنتظر" },
          { n: opened, l: "بطاقة فُتحت" },
          { n: totalBalance, l: "مجموع الأرصدة" },
        ].map((x) => (
          <div key={x.l} className="card rounded-2xl px-1 py-3">
            <p className="font-kufi text-xl font-bold text-plum-800">{ar(x.n)}</p>
            <p className="text-[10px] font-bold text-silver-600">{x.l}</p>
          </div>
        ))}
      </div>

      <div className="mb-5 flex gap-1.5 rounded-2xl bg-cream p-1.5">
        {(
          [
            { k: "cards", l: "🎟️ البطاقات" },
            { k: "members", l: "💎 العضوات" },
          ] as const
        ).map((t) => (
          <button
            key={t.k}
            type="button"
            onClick={() => setTab(t.k)}
            className={`flex-1 rounded-xl py-2.5 font-kufi text-sm font-bold transition ${
              tab === t.k ? "bg-plum-600 text-white shadow" : "text-silver-600"
            }`}
          >
            {t.l}
          </button>
        ))}
      </div>

      {tab === "cards" && (
        <>
          <section className="card mb-5 rounded-2xl p-4">
            <h2 className="mb-3 font-kufi text-base font-bold text-plum-800">➕ بطاقات جديدة</h2>
            <div className="grid grid-cols-2 gap-3">
              <Field label="عدد البطاقات">
                <input value={count} onChange={(e) => setCount(e.target.value)} inputMode="numeric" className={inputCls} />
              </Field>
              <Field label="رصيد كل بطاقة">
                <input value={points} onChange={(e) => setPoints(e.target.value)} inputMode="numeric" className={inputCls} />
              </Field>
            </div>
            <Field label="اسم الدفعة، اختياري">
              <input
                value={batch}
                onChange={(e) => setBatch(e.target.value)}
                placeholder="مثال: حفل التكريم"
                className={inputCls}
              />
            </Field>
            <PrimaryBtn onClick={() => void make()} className={busy ? "opacity-60" : ""}>
              {busy ? "⏳ لحظة…" : "اصنعي البطاقات"}
            </PrimaryBtn>
            <p className="mt-2 text-center text-[11px] text-silver-600">
              البطاقة بلا صاحبة: أول طالبة تفتحها تنضم للعضوية ويُضاف الرصيد لها، ثم تُقفل
            </p>
          </section>

          {batches.length === 0 && (
            <p className="rounded-2xl bg-cream px-4 py-6 text-center text-sm text-silver-600">لا توجد بطاقات بعد</p>
          )}

          {batches.map((g) => {
            const printable = g.cards.filter((c) => !c.studentId && !c.void);
            return (
              <section key={g.key} className="mb-5">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <h2 className="font-kufi text-sm font-bold text-plum-800">
                    {g.name}، {ar(g.cards.length)} بطاقة
                    <span className="mt-0.5 block text-[11px] font-bold text-silver-600">
                      صُنعت {dayLabel(g.made)}، من رقم {ar(Math.min(...g.cards.map((c) => c.no)))} إلى {ar(Math.max(...g.cards.map((c) => c.no)))}
                    </span>
                  </h2>
                  {printable.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        printMemberCards(
                          [...printable].sort((a, b) => a.no - b.no).map((c) => ({ no: c.no, token: c.token, points: c.points }))
                        )
                      }
                      className="rounded-xl bg-plum-600 px-3 py-1.5 text-xs font-bold text-white"
                    >
                      🖨️ اطبعي {ar(printable.length)} لم تُفتح
                    </button>
                  )}
                </div>
                <ul className="grid gap-1.5">
                  {g.cards.map((c) => (
                    <li key={c.id} className="card flex items-center justify-between gap-2 rounded-xl px-3 py-2.5">
                      <span className="min-w-0">
                        <span className="block text-sm font-bold text-plum-800">
                          بطاقة {ar(c.no)}، رصيدها {ar(c.points)} نقطة
                        </span>
                        <span className="block truncate text-[11px] text-silver-600">
                          {c.studentId ? (
                            <>
                              ✅ فتحتها {nameOf(c.studentId)}
                              {c.claimedAt ? `، ${dayLabel(c.claimedAt)}` : ""}
                            </>
                          ) : c.void ? (
                            "🚫 ملغاة"
                          ) : (
                            <>
                              ⏳ لم تُفتح، <span dir="ltr">{prettyToken(c.token)}</span>
                            </>
                          )}
                        </span>
                      </span>
                      {c.studentId && (
                        <button
                          type="button"
                          onClick={() => {
                            if (!confirmDanger(`حذف البطاقة ${ar(c.no)} من القائمة. عضوية ${nameOf(c.studentId)} ورصيدها لا يتأثران`)) return;
                            void act(() => deleteCard(c.id));
                          }}
                          className="shrink-0 rounded-lg bg-red-50 px-2.5 py-1.5 text-[11px] font-bold text-red-700"
                        >
                          حذف
                        </button>
                      )}
                      {!c.studentId && (
                        <span className="flex shrink-0 gap-1.5">
                          <button
                            type="button"
                            onClick={() => void act(() => setCardVoid(c.id, !c.void))}
                            className="rounded-lg bg-cream px-2.5 py-1.5 text-[11px] font-bold text-plum-700"
                          >
                            {c.void ? "تفعيل" : "إلغاء"}
                          </button>
                          {c.void && (
                            <button
                              type="button"
                              onClick={() => void act(() => deleteCard(c.id))}
                              className="rounded-lg bg-red-50 px-2.5 py-1.5 text-[11px] font-bold text-red-700"
                            >
                              حذف
                            </button>
                          )}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </>
      )}

      {tab === "members" &&
        (data.members.length === 0 ? (
          <p className="rounded-2xl bg-cream px-4 py-6 text-center text-sm text-silver-600">
            لا توجد عضوات بعد. أول بطاقة تُفتح تضيف صاحبتها هنا
          </p>
        ) : (
          <ul className="grid gap-1.5">
            {[...data.members]
              .sort((a, b) => (balances.get(b.studentId) ?? 0) - (balances.get(a.studentId) ?? 0))
              .map((m) => (
                <li key={m.studentId}>
                  <button
                    type="button"
                    onClick={() => setPicked(m.studentId)}
                    className="card flex w-full items-center justify-between gap-3 rounded-xl px-4 py-3 text-start transition active:scale-[0.99]"
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-kufi text-sm font-bold text-plum-800">{nameOf(m.studentId)}</span>
                      <span className="block truncate text-[11px] text-silver-600">
                        عضوية {ar(m.no)}، {halaqaOf(m.studentId)}
                      </span>
                    </span>
                    <span className="shrink-0 font-kufi text-lg font-bold text-plum-800">
                      {ar(balances.get(m.studentId) ?? 0)}
                      <span className="ms-1 text-[10px] font-bold text-silver-600">نقطة</span>
                    </span>
                  </button>
                </li>
              ))}
          </ul>
        ))}

      <Sheet open={!!member} onClose={() => setPicked(null)} title="💎 بطاقة العضوة">
        {member && (
          <>
            <MemberCardFace
              name={nameOf(member.studentId)}
              no={member.no}
              balance={balances.get(member.studentId) ?? 0}
              joinedAt={member.joinedAt}
            />
            <h3 className="mb-2 mt-5 font-kufi text-sm font-bold text-plum-800">تعديل الرصيد</h3>
            <div className="grid grid-cols-[1fr_2fr] gap-2">
              <input
                value={delta}
                onChange={(e) => setDelta(e.target.value)}
                inputMode="numeric"
                placeholder="النقاط"
                className={inputCls}
              />
              <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="السبب" className={inputCls} />
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => void applyDelta(1)}
                className="rounded-xl bg-emerald-600 py-2.5 font-kufi text-sm font-bold text-white"
              >
                ➕ أضيفي
              </button>
              <button
                type="button"
                onClick={() => void applyDelta(-1)}
                className="rounded-xl bg-amber-600 py-2.5 font-kufi text-sm font-bold text-white"
              >
                ➖ اخصمي
              </button>
            </div>

            <h3 className="mb-2 mt-5 font-kufi text-sm font-bold text-plum-800">حركات الرصيد</h3>
            {memberLedger.length === 0 ? (
              <p className="rounded-xl bg-cream px-4 py-3 text-center text-sm text-silver-600">لا توجد حركات</p>
            ) : (
              <ul className="grid gap-1.5">
                {memberLedger.map((r) => (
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

            <button
              type="button"
              onClick={() => {
                if (!confirmDanger(`إخراج ${nameOf(member.studentId)} من العضوية وحذف رصيدها`)) return;
                const id = member.studentId;
                setPicked(null);
                void act(() => removeMember(id));
              }}
              className="mt-6 w-full rounded-xl border border-red-200 bg-red-50 py-2.5 text-sm font-bold text-red-700"
            >
              إخراجها من العضوية
            </button>
          </>
        )}
      </Sheet>
    </main>
  );
}
