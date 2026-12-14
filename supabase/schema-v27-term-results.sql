-- v27 — 📜 نتائج الفصول المغلقة: جدول خاص، الطالبة لا تقرأ منه إلا صفّها
--
-- عند «فصل جديد» تحفظ الإدارة نتيجة كل طالبة في الفصل المنتهي (ترتيبها في حلقتها، نقاطها،
-- أوجه حفظها، حضورها، نجومها). أرشيف الفصول (almaher_terms) تقرؤه كل الطالبات، فلو حُفظت
-- النتائج فيه لأمكن لطالبة أن تقرأ ترتيب زميلاتها؛ لذلك تُحفظ هنا بسياسات تحصر كل طالبة في صفّها.
-- آمن للتشغيل أكثر من مرة. لا يغيّر أي بيانات موجودة.

create table if not exists public.almaher_term_results (
  term_id    text not null,          -- almaher_terms.id
  student_id text not null,
  halaqa_id  text not null,
  term_start date not null,
  rank       integer not null default 0,   -- 0 = بلا نقاط
  of_count   integer not null default 0,   -- عدد من لهنّ نقاط في الحلقة
  points     integer not null default 0,
  faces      numeric not null default 0,
  attends    integer not null default 0,
  stars      integer not null default 0,
  created_at timestamptz not null default now(),
  primary key (term_id, student_id)
);
create index if not exists almaher_term_results_student_idx on public.almaher_term_results (student_id);

alter table public.almaher_term_results enable row level security;

-- الإدارة: كل شيء
drop policy if exists staff_all on public.almaher_term_results;
create policy staff_all on public.almaher_term_results for all to authenticated
  using (public.almaher_role() = 'admin') with check (public.almaher_role() = 'admin');

-- المعلّمة: تقرأ نتائج طالبات حلقاتها فقط
drop policy if exists teacher_read on public.almaher_term_results;
create policy teacher_read on public.almaher_term_results for select to authenticated
  using (public.almaher_role() = 'teacher' and halaqa_id in (select public.almaher_teacher_halaqas()));

-- الطالبة: صفّها هي فقط
drop policy if exists student_read on public.almaher_term_results;
create policy student_read on public.almaher_term_results for select to authenticated
  using (public.almaher_role() = 'student' and student_id = public.almaher_my_student());
