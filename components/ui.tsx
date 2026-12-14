"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";

/** لتفادي اختلاف SSR عن localStorage — نعرض المحتوى بعد التركيب */
export function useHydrated(): boolean {
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  return hydrated;
}

/* شارة فضّية مثل «حلقات مسجد الياقوت» في البوستر */
export function Ribbon({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div className={`ribbon mx-auto w-fit rounded-xl px-8 py-2.5 ${className}`}>
      <span className="font-kufi text-lg font-semibold text-white drop-shadow-sm">
        {children}
      </span>
    </div>
  );
}

/* رأس برقوقي بزخرفة ذهبية — نفس رأس رئيسية الطالبة، لجهة الإدارة والمعلّمات */
export function PlumHead({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={`relative -mx-4 overflow-hidden rounded-b-[30px] px-5 pt-9 text-white ${className}`}
      style={{ background: "linear-gradient(140deg,#3b2531,#7d5a6c)" }}
    >
      <svg className="absolute inset-0 h-full w-full" aria-hidden="true">
        <defs>
          <pattern id="plum-head-pat" width="44" height="44" patternUnits="userSpaceOnUse">
            <g fill="none" stroke="#e6cf9a" strokeWidth="1" opacity=".22">
              <rect x="10" y="10" width="24" height="24" />
              <rect x="10" y="10" width="24" height="24" transform="rotate(45 22 22)" />
            </g>
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#plum-head-pat)" />
      </svg>
      <div className="relative">{children}</div>
    </div>
  );
}

/* عنوان قسم: معيّن ذهبي وخط رفيع — كما في رئيسية الطالبة */
export function GoldHeading({ children }: { children: ReactNode }) {
  return (
    <h2 className="mb-2 flex items-center gap-2 px-1 font-kufi text-[13px] font-bold text-plum-700">
      <span className="h-1.5 w-1.5 rotate-45 bg-gold" />
      {children}
      <span className="h-px flex-1 bg-gold/35" />
    </h2>
  );
}

/* صندوق اسم بنفسجي مثل البوستر */
export function NameBox({
  children,
  onClick,
  className = "",
}: {
  children: ReactNode;
  onClick?: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`name-box w-full rounded-lg px-4 py-3 text-center font-kufi text-base font-medium text-white transition active:scale-[0.98] ${className}`}
    >
      {children}
    </button>
  );
}

/* رأس الصفحات الداخلية مع زر رجوع اختياري */
export function PageHeader({ title, back }: { title: string; back?: string }) {
  // رمز ملوّن قديم في أول العنوان لا يُعرض (توحيد الشكل مع واجهة الطالبة)
  const clean = title.replace(/^[^\p{L}\p{N}«(]+/u, "");
  return (
    <header
      className="relative mb-5 flex items-center gap-3 overflow-hidden rounded-3xl px-4 py-3.5 text-white"
      style={{ background: "linear-gradient(140deg,#3b2531,#7d5a6c)" }}
    >
      <svg className="absolute inset-0 h-full w-full" aria-hidden="true">
        <defs>
          <pattern id="page-head-pat" width="44" height="44" patternUnits="userSpaceOnUse">
            <g fill="none" stroke="#e6cf9a" strokeWidth="1" opacity=".22">
              <rect x="10" y="10" width="24" height="24" />
              <rect x="10" y="10" width="24" height="24" transform="rotate(45 22 22)" />
            </g>
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#page-head-pat)" />
      </svg>
      {back && (
        <Link
          href={back}
          className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/15 text-[#e6cf9a] transition active:scale-95"
          aria-label="رجوع"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m9 18 6-6-6-6" />
          </svg>
        </Link>
      )}
      <h1 className="relative min-w-0 font-kufi text-xl font-bold">{clean}</h1>
    </header>
  );
}

/* نافذة سفلية (Sheet) */
export function Sheet({
  open,
  onClose,
  children,
  title,
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  title?: string;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
      <div
        className="absolute inset-0 bg-plum-900/40 backdrop-blur-[2px]"
        onClick={onClose}
      />
      <div className="sheet-anim relative z-10 max-h-[88dvh] w-full overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:max-w-lg sm:rounded-3xl">
        <div className="mb-3 flex items-center justify-between">
          {title ? (
            <h2 className="font-kufi text-xl font-bold text-plum-800">{title}</h2>
          ) : (
            <span />
          )}
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-cream text-plum-700"
            aria-label="إغلاق"
          >
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/**
 * شاشة كاملة برأس برقوقي وسهم رجوع (تصميم القوس).
 * زر الرجوع في الجهاز يغلقها: تُضاف خطوة في السجل عند فتحها وتُزال عند إغلاقها.
 */
export function FullSheet({
  onClose,
  children,
  title,
  icon,
}: {
  onClose: () => void;
  children: ReactNode;
  title: string;
  icon?: ReactNode;
}) {
  const alive = useRef(false);
  const pushed = useRef(false);
  const popped = useRef(false);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    alive.current = true;
    if (!pushed.current) {
      pushed.current = true;
      window.history.pushState({ full: 1 }, "", window.location.href);
    }
    const onPop = () => {
      popped.current = true;
      close.current();
    };
    window.addEventListener("popstate", onPop);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      alive.current = false;
      window.removeEventListener("popstate", onPop);
      document.body.style.overflow = prev;
      // أُغلقت من داخلها لا بزر الرجوع: تُزال خطوتها من السجل
      window.setTimeout(() => {
        if (!alive.current && !popped.current) window.history.back();
      }, 0);
    };
  }, []);
  return (
    <div className="student-ui fixed inset-0 z-50 overflow-y-auto overscroll-contain bg-cream" role="dialog" aria-modal="true" aria-label={title}>
      <div className="mx-auto max-w-2xl">
        <div className="relative overflow-hidden rounded-b-[26px] px-4 pb-5 pt-6 text-white" style={{ background: "linear-gradient(140deg,#3b2531,#7d5a6c)" }}>
          <svg className="absolute inset-0 h-full w-full" aria-hidden="true">
            <defs>
              <pattern id="full-pat" width="44" height="44" patternUnits="userSpaceOnUse">
                <g fill="none" stroke="#e6cf9a" strokeWidth="1" opacity=".22">
                  <rect x="10" y="10" width="24" height="24" />
                  <rect x="10" y="10" width="24" height="24" transform="rotate(45 22 22)" />
                </g>
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill="url(#full-pat)" />
          </svg>
          <div className="relative flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => window.history.back()}
              aria-label="رجوع"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/15 transition active:scale-95"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m9 18 6-6-6-6" />
              </svg>
            </button>
            {icon && <span className="text-gold">{icon}</span>}
            <h2 className="min-w-0 flex-1 truncate font-kufi text-xl font-bold">{title}</h2>
          </div>
        </div>
        <div className="px-4 pb-16 pt-5">{children}</div>
      </div>
    </div>
  );
}

export function Field({
  label,
  children,
}: {
  label: string;
  /** رمز قديم كان يُعرض قبل العنوان — لم يعد يُعرض (توحيد الشكل) */
  icon?: string;
  children: ReactNode;
}) {
  return (
    <label className="mb-3 block">
      <span className="mb-1 block text-sm font-bold text-plum-700">
        {label}
      </span>
      {children}
    </label>
  );
}

export const inputCls =
  "w-full rounded-xl border border-cream-dark bg-cream/50 px-3 py-2.5 text-ink outline-none focus:border-plum-500 focus:bg-white";

export function PrimaryBtn({
  children,
  onClick,
  type = "button",
  className = "",
}: {
  children: ReactNode;
  onClick?: () => void;
  type?: "button" | "submit";
  className?: string;
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      className={`w-full rounded-xl bg-plum-600 py-3 font-kufi text-base font-bold text-white transition active:scale-[0.98] ${className}`}
    >
      {children}
    </button>
  );
}

export function DangerBtn({
  children,
  onClick,
}: {
  children: ReactNode;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full rounded-xl border border-red-200 bg-red-50 py-2.5 text-sm font-bold text-red-700 transition active:scale-[0.98]"
    >
      {children}
    </button>
  );
}
