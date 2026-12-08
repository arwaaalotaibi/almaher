/* 💎 عضوية المتميزات — بطاقات جاهزة مجهولة الصاحبة برصيد نقاط.
   أول طالبة تفتح البطاقة تنضم إلى العضوية ويُضاف رصيدها. منفصلة عن سجلات التسميع
   ونقاط السباق والنجوم. الجداول والدالة في supabase/schema-v26-membership.sql */

import { supabase } from "./supabase";

/** حروف واضحة لا تلتبس (بلا O/0 و I/1 و L) */
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const TOKEN_LEN = 10;
const PENDING_KEY = "almaher-pending-card";

export interface MemberCard {
  id: string;
  no: number;
  token: string;
  points: number;
  batch: string | null;
  void: boolean;
  studentId: string | null;
  claimedAt: string | null;
  createdAt: string;
}

export interface Member {
  studentId: string;
  no: number;
  joinedAt: string;
}

export interface LedgerRow {
  id: string;
  studentId: string;
  points: number;
  reason: string;
  createdAt: string;
}

export type ClaimStatus = "joined" | "gift" | "mine" | "used" | "void" | "invalid" | "no_student" | "error";

export interface ClaimResult {
  status: ClaimStatus;
  points?: number;
  balance?: number;
  memberNo?: number;
}

export function newCardToken(): string {
  const buf = new Uint32Array(TOKEN_LEN);
  crypto.getRandomValues(buf);
  let out = "";
  for (let i = 0; i < TOKEN_LEN; i++) out += ALPHABET[buf[i] % ALPHABET.length];
  return out;
}

/** تنظيف ما تكتبه الطالبة أو ما يأتي من الرابط */
export function cleanToken(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** الرمز كما يُطبع: خمس خانات ثم خمس */
export function prettyToken(token: string): string {
  return token.length > 5 ? `${token.slice(0, 5)}-${token.slice(5)}` : token;
}

export function cardLink(token: string): string {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  return `${origin}/?card=${token}`;
}

/** البطاقة التي فُتح رابطها ولم تُفعَّل بعد (تنتظر دخول الطالبة) */
export function stashPendingCard(token: string) {
  try {
    const t = cleanToken(token);
    if (t.length >= 8) window.localStorage.setItem(PENDING_KEY, t);
  } catch {
    /* تخزين معطّل */
  }
}

export function peekPendingCard(): string | null {
  try {
    return window.localStorage.getItem(PENDING_KEY);
  } catch {
    return null;
  }
}

export function clearPendingCard() {
  try {
    window.localStorage.removeItem(PENDING_KEY);
  } catch {
    /* تخزين معطّل */
  }
}

/** فتح البطاقة من جهاز الطالبة */
export async function claimCard(token: string): Promise<ClaimResult> {
  const { data, error } = await supabase.rpc("almaher_member_claim", { p_token: cleanToken(token) });
  if (error || !data || typeof data !== "object") return { status: "error" };
  const d = data as { status?: ClaimStatus; points?: number; balance?: number; member_no?: number };
  return { status: d.status ?? "error", points: d.points, balance: d.balance, memberNo: d.member_no };
}

/** عضوية الطالبة ورصيدها وحركاتها — null إن لم تكن عضوة (أو لم تُنشأ الجداول بعد) */
export async function loadMyMembership(
  studentId: string
): Promise<{ member: Member; balance: number; ledger: LedgerRow[] } | null> {
  const m = await supabase
    .from("almaher_members")
    .select("student_id,no,joined_at")
    .eq("student_id", studentId)
    .maybeSingle();
  if (m.error || !m.data) return null;
  const l = await supabase
    .from("almaher_member_ledger")
    .select("id,student_id,points,reason,created_at")
    .eq("student_id", studentId)
    .order("created_at", { ascending: false });
  const ledger = (l.data ?? []).map(toLedger);
  return {
    member: { studentId: m.data.student_id, no: m.data.no, joinedAt: m.data.joined_at },
    balance: ledger.reduce((s, r) => s + r.points, 0),
    ledger,
  };
}

interface LedgerDb {
  id: string;
  student_id: string;
  points: number;
  reason: string;
  created_at: string;
}
const toLedger = (r: LedgerDb): LedgerRow => ({
  id: r.id,
  studentId: r.student_id,
  points: r.points,
  reason: r.reason,
  createdAt: r.created_at,
});

/* ================== الإدارة ================== */

export interface MembershipAdminData {
  cards: MemberCard[];
  members: Member[];
  ledger: LedgerRow[];
}

/** كل البطاقات والعضوات والحركات — null إن تعذّر (الجداول لم تُنشأ أو لا اتصال) */
export async function loadMembershipAdmin(): Promise<MembershipAdminData | null> {
  const [c, m, l] = await Promise.all([
    supabase
      .from("almaher_member_cards")
      .select("id,no,token,points,batch,void,student_id,claimed_at,created_at")
      .order("no", { ascending: false })
      .limit(5000),
    supabase.from("almaher_members").select("student_id,no,joined_at").order("no").limit(5000),
    supabase
      .from("almaher_member_ledger")
      .select("id,student_id,points,reason,created_at")
      .order("created_at", { ascending: false })
      .limit(10000),
  ]);
  if (c.error || m.error || l.error) return null;
  return {
    cards: (c.data ?? []).map((r) => ({
      id: r.id,
      no: r.no,
      token: r.token,
      points: r.points,
      batch: r.batch,
      void: r.void,
      studentId: r.student_id,
      claimedAt: r.claimed_at,
      createdAt: r.created_at,
    })),
    members: (m.data ?? []).map((r) => ({ studentId: r.student_id, no: r.no, joinedAt: r.joined_at })),
    ledger: (l.data ?? []).map(toLedger),
  };
}

export async function createCards(count: number, points: number, batch: string): Promise<boolean> {
  const rows = Array.from({ length: count }, () => ({ token: newCardToken(), points, batch: batch || null }));
  const { error } = await supabase.from("almaher_member_cards").insert(rows);
  return !error;
}

export async function setCardVoid(id: string, v: boolean): Promise<boolean> {
  const { error } = await supabase.from("almaher_member_cards").update({ void: v }).eq("id", id);
  return !error;
}

/** حذف بطاقة من القائمة. حذف بطاقة مفتوحة لا يمسّ عضوية صاحبتها ولا رصيدها */
export async function deleteCard(id: string): Promise<boolean> {
  const { error } = await supabase.from("almaher_member_cards").delete().eq("id", id);
  return !error;
}

export async function addPoints(studentId: string, points: number, reason: string): Promise<boolean> {
  const { error } = await supabase
    .from("almaher_member_ledger")
    .insert({ student_id: studentId, points, reason });
  return !error;
}

/** إخراج طالبة من العضوية مع حذف رصيدها */
export async function removeMember(studentId: string): Promise<boolean> {
  const a = await supabase.from("almaher_member_ledger").delete().eq("student_id", studentId);
  if (a.error) return false;
  const b = await supabase.from("almaher_members").delete().eq("student_id", studentId);
  return !b.error;
}

/* ================== طباعة البطاقات ================== */

export const PRINT_MEMBER_CARDS_KEY = "almaher-print-member-cards";

export interface PrintMemberCard {
  no: number;
  token: string;
  points: number;
}

export function printMemberCards(cards: PrintMemberCard[]) {
  try {
    window.sessionStorage.setItem(PRINT_MEMBER_CARDS_KEY, JSON.stringify(cards));
  } catch {
    /* تخزين غير متاح — الصفحة ستعرض رسالة */
  }
  window.location.assign("/print-member-cards");
}
