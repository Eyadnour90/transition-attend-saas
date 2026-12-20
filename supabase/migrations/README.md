# supabase/migrations — مصدر قاعدة البيانات الوحيد

**الفولدر ده هو المصدر الوحيد لقاعدة بيانات حضوري من 2026-12-20.** كل ملف هنا هو نفس الـ SQL بالظبط اللي اتطبّق على الإنتاج (`pemnpcomfhlbflxkaiur`)، متصدّر من `supabase_migrations.schema_migrations`، وبنفس رقم الـ version والاسم.

- **اتأكدنا:** بناء داتابيز فاضية من الملفات دي (`node scripts/db-rebuild.mjs`) بيطلّع كل الدوال (190 وقت التصدير) في `attend_private` و`public` **مطابقين حرفيًا** للإنتاج. الاختبار `tests/db-rebuild.test.mjs` بيعيد التأكيد ده مع كل push، وبيقارن بـ `supabase/production-functions.json` (sha256 لكل دالة من الإنتاج).
- **ملفات `supabase/*.sql` القديمة** (schema.sql، phase-one.sql، …) تاريخية، والاختبارات القديمة لسه بتستخدمها. **ماتعدّلهاش ولا تشغّلها على الإنتاج.** أي تغيير جديد يبقى migration هنا.

## إزاي تعمل تغيير في الداتابيز
1. اكتب الـ SQL. لو بتعدّل دالة، ابدأ من تعريفها الحالي (`pg_get_functiondef`) واكتبها كاملة بـ `create or replace`، **مش** استبدال نص جوه الداتابيز.
2. جرّبه محليًا: ضيف الملف مؤقتًا هنا وشغّل `node scripts/db-rebuild.mjs` (لازم يعدّي من غير أخطاء).
3. طبّقه على الإنتاج بـ `apply_migration` (بموافقة أياد لأي حذف). ده بيسجّل version جديد.
4. سمّي الملف هنا بنفس `<version>_<name>.sql` اللي اتسجّل في الإنتاج، ومحتواه نفس الـ SQL بالظبط.
5. شغّل `node scripts/db-rebuild.mjs --snapshot` عشان يتحدّث `production-functions.json`، واتأكد إن الإنتاج مطابق بالاستعلام ده (لازم يطلّع نفس الـ hashes):
   ```sql
   select n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||')' sig,
          encode(sha256(convert_to(btrim(regexp_replace(pg_get_functiondef(p.oid), '\s+', ' ', 'g')),'UTF8')),'hex') h
   from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname in ('attend_private','public') and p.prokind in ('f','p') order by 1;
   ```
6. `npm test` وبعدين push.

**ماتعملش تغيير في الإنتاج بـ `execute_sql`** إلا لو قراءة أو صيانة مالهاش أثر على الشكل (زي `reindex`). لو حصل غلط واتعمل تغيير مباشر، سجّله فورًا كـ migration (زي `20261220134445_record_report_functions` و`20261220134454_cron_history_cleanup`).

## حدود
- الاختبار بيقارن **الدوال** بس. الجداول والفهارس والصلاحيات بتتبني من نفس الملفات، لكن مش متقارنة hash بالإنتاج لسه.
- البناء المحلي بيستخدم PGlite وبدائل وهمية لخدمات Supabase (auth، storage، realtime، vault، pg_cron، pg_net) في `scripts/db-rebuild.mjs`. ده بيثبت إن الـ SQL سليم ومكتمل، مش إن الخدمات نفسها شغّالة.
- عمليات صيانة 2026-12-20 اللي مالهاش أثر على الشكل ومش هتتكرر: `reindex table concurrently` لـ `attend_private.records` و`attend_private.employees`، و`vacuum full cron.job_run_details`، ومسح 3 شركات تجربة (`qa-live-20261109-17464175`) و13 موظف و10 حسابات تجربة بموافقة أياد. الداتابيز نزلت من 188MB لـ 52MB.
