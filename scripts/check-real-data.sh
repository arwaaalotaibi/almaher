#!/bin/sh
# فحص قبل الرفع على بيانات الطالبات الحقيقية — قراءة فقط.
# يجلب الحلقات والخطط والتسميع (بلا أسماء) إلى مجلد مؤقت، يشغّل scripts/check-real-data.ts، ثم يحذف المجلد.
# يحتاج Supabase CLI مسجَّل الدخول. الاستعمال: sh scripts/check-real-data.sh
set -e
cd "$(dirname "$0")/.."
export PATH="/opt/homebrew/bin:$PATH"
REF=rpsxmqtxoapfcbbkckgv
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
q() { supabase db query --linked --project-ref "$REF" --output-format json "$1" 2>/dev/null > "$2"; }
q "select id,mosque,day,term_start,term_sessions,sard_date,exam_date from almaher_halaqas" "$TMP/h.json"
q "select id,halaqa_id,teacher_id,track,plan from almaher_students" "$TMP/s.json"
q "select id,student_id,log_date,attended,parts,faces from almaher_sessions" "$TMP/r.json"
npx tsc --outDir "$TMP/out" --module commonjs --target es2020 --lib es2020,dom --skipLibCheck --esModuleInterop --jsx react-jsx scripts/check-real-data.ts
NODE_PATH="$PWD/node_modules" NEXT_PUBLIC_SUPABASE_URL="http://localhost" NEXT_PUBLIC_SUPABASE_ANON_KEY="x" node "$TMP/out/scripts/check-real-data.js" "$TMP"
