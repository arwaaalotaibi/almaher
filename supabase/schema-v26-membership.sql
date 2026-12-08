-- ============================================================
--  الماهر v26 — 💎 عضوية المتميزات
--  بطاقات جاهزة مجهولة الصاحبة: لكل بطاقة باركود ورمز ورصيد نقاط.
--  أول طالبة تفتح البطاقة تنضم إلى العضوية ويُضاف رصيد البطاقة إلى رصيدها،
--  ثم تُقفل البطاقة. إن كانت عضوة من قبل فرصيد البطاقة هدية تُضاف إلى رصيدها.
--  منفصلة تماماً عن سجلات التسميع ونقاط السباق والنجوم.
--  الطالبة لا تكتب في هذه الجداول: تقرأ عضويتها وحركات رصيدها فقط،
--  وتفتح البطاقة عبر دالة آمنة. الإدارة وحدها تصنع البطاقات وتعدّل الرصيد.
--  آمن لإعادة التشغيل.
-- ============================================================

-- ١) البطاقات
create table if not exists public.almaher_member_cards (
  id          uuid primary key default gen_random_uuid(),
  no          integer generated always as identity unique,   -- الرقم المطبوع على البطاقة
  token       text not null unique,                          -- سرّ الباركود (١٠ خانات)
  points      integer not null default 0 check (points between 0 and 100000),
  batch       text,                                          -- اسم الدفعة
  void        boolean not null default false,                -- ملغاة
  student_id  text references public.almaher_students(id) on delete set null,
  claimed_at  timestamptz,
  created_at  timestamptz not null default now()
);

-- ٢) العضوات
create table if not exists public.almaher_members (
  student_id  text primary key references public.almaher_students(id) on delete cascade,
  no          integer generated always as identity unique,   -- رقم العضوية
  card_id     uuid references public.almaher_member_cards(id) on delete set null,
  joined_at   timestamptz not null default now()
);

-- ٣) حركات الرصيد (الرصيد = مجموعها)
create table if not exists public.almaher_member_ledger (
  id          uuid primary key default gen_random_uuid(),
  student_id  text not null references public.almaher_students(id) on delete cascade,
  points      integer not null,
  reason      text not null default '',
  card_id     uuid references public.almaher_member_cards(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index if not exists almaher_member_ledger_student on public.almaher_member_ledger (student_id);

alter table public.almaher_member_cards  enable row level security;
alter table public.almaher_members       enable row level security;
alter table public.almaher_member_ledger enable row level security;

-- الإدارة: كل شيء
drop policy if exists admin_all on public.almaher_member_cards;
create policy admin_all on public.almaher_member_cards for all to authenticated
  using (public.almaher_role() = 'admin') with check (public.almaher_role() = 'admin');
drop policy if exists admin_all on public.almaher_members;
create policy admin_all on public.almaher_members for all to authenticated
  using (public.almaher_role() = 'admin') with check (public.almaher_role() = 'admin');
drop policy if exists admin_all on public.almaher_member_ledger;
create policy admin_all on public.almaher_member_ledger for all to authenticated
  using (public.almaher_role() = 'admin') with check (public.almaher_role() = 'admin');

-- الطالبة: تقرأ عضويتها وحركات رصيدها فقط (البطاقات لا تُقرأ أبداً)
drop policy if exists student_own_read on public.almaher_members;
create policy student_own_read on public.almaher_members for select to authenticated
  using (public.almaher_role() = 'student' and student_id = public.almaher_my_student());
drop policy if exists student_own_read on public.almaher_member_ledger;
create policy student_own_read on public.almaher_member_ledger for select to authenticated
  using (public.almaher_role() = 'student' and student_id = public.almaher_my_student());

-- ٤) فتح البطاقة من جهاز الطالبة
--    status: joined (انضمّت الآن) · gift (عضوة من قبل، أُضيف الرصيد) · mine (بطاقتها هي من قبل)
--            used (فتحتها غيرها) · void (ملغاة) · invalid (لا توجد) · no_student (الجهاز غير مربوط بطالبة)
create or replace function public.almaher_member_claim(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  sid  text;
  tok  text;
  c    public.almaher_member_cards%rowtype;
  was  boolean;
  bal  integer;
  mno  integer;
begin
  select student_id into sid from public.almaher_student_devices where uid = auth.uid();
  if sid is null then
    return jsonb_build_object('status', 'no_student');
  end if;
  tok := upper(regexp_replace(coalesce(p_token, ''), '[^A-Za-z0-9]', '', 'g'));
  if length(tok) < 8 then
    return jsonb_build_object('status', 'invalid');
  end if;

  select * into c from public.almaher_member_cards where token = tok for update;
  if not found then
    return jsonb_build_object('status', 'invalid');
  end if;
  if c.void then
    return jsonb_build_object('status', 'void');
  end if;
  if c.student_id is not null then
    return jsonb_build_object('status', case when c.student_id = sid then 'mine' else 'used' end);
  end if;

  was := exists (select 1 from public.almaher_members where student_id = sid);
  update public.almaher_member_cards set student_id = sid, claimed_at = now() where id = c.id;
  if not was then
    insert into public.almaher_members (student_id, card_id) values (sid, c.id)
      on conflict (student_id) do nothing;
  end if;
  if c.points > 0 then
    insert into public.almaher_member_ledger (student_id, points, reason, card_id)
      values (sid, c.points, case when was then 'بطاقة هدية' else 'رصيد الترحيب' end, c.id);
  end if;

  select coalesce(sum(points), 0) into bal from public.almaher_member_ledger where student_id = sid;
  select no into mno from public.almaher_members where student_id = sid;
  return jsonb_build_object(
    'status', case when was then 'gift' else 'joined' end,
    'points', c.points,
    'balance', bal,
    'member_no', mno
  );
end $$;

revoke all on function public.almaher_member_claim(text) from public;
grant execute on function public.almaher_member_claim(text) to authenticated;

-- للتحقق بعد التشغيل
select tablename, policyname, cmd from pg_policies
  where tablename in ('almaher_member_cards', 'almaher_members', 'almaher_member_ledger')
  order by tablename, policyname;
