# CLAUDE.md: حضوري (Hodoory) — اقرا ده قبل أي شغل

> المرجع المشترك لأي Claude بيشتغل على حضوري. **أي شغل يخلص يتسجّل هنا في نفس الرفعة** (قسم «سجل الشغل»). ملف الاستلام الكامل (155 بند) عند أياد: `Hodoory-Master-Handoff`، والمراجعة الكاملة ومقارنة دوامي في الدوك: https://claude.ai/artifact/M8gixwgU7pQGTFufmv6e3j

## أساسيات
- **المالك:** أياد نور. الرد دايمًا **بالعربي المصري**. ماتطلبش منه باسوردات أو مفاتيح في الشات (بيحطها بنفسه في Supabase/GitHub Secrets).
- **حضوري منفصل تمامًا** عن دوامي (السعودية، `dwaami-Sa/dwaami-saudi`) وعن Transition Attendance القديم. ماتنقلش أسعار أو نصوص سعودية. تقدر تنقل **أفكار وحلول** دوامي (نفس البنية: Supabase + Hostinger static + schema `attend_private`).
- **التقنية:** Next.js 16 static export ← Hostinger (`app.hodoory.com`). Supabase `pemnpcomfhlbflxkaiur` (eu-west-1). كل push على `main` بيشغّل 495+ اختبار + اختبارات متصفح وبعدين ينشر لوحده.
- **قبل الرفع:** `npm run typecheck` و`npm test` و`node scripts/build-hostinger.mjs`.
- **ممنوع من غير تكليف صريح:** تحويل الدفع لـ Live (مستني موافقة Paymob)، مزامنة ترانزيشن، إغلاق النظام القديم، البنود 124–126، وباقي المرحلة 2. (دورة الاشتراك في وضع Test اتعملت بتكليف أياد 2026-12-20، شوف «الدفع والاشتراك» تحت.)
- **أي حذف في الإنتاج** بموافقة أياد قبلها.
- **الداتابيز:** المصدر الوحيد هو `supabase/migrations/` (كل ملف = migration اتطبّقت على الإنتاج بالظبط، والاختبار `tests/db-rebuild.test.mjs` بيأكد إن كل الدوال مطابقين لبصمة الإنتاج). أي تغيير = migration جديدة بالخطوات اللي في `supabase/migrations/README.md`. ملفات `supabase/*.sql` القديمة تاريخية، ماتشغّلهاش.

## قرارات أياد الثابتة (2026-12-20)
- **الدفع:** متوقف لحد موافقة Paymob. بعدها يتعمل زي دوامي بالظبط (مفيش حساب من غير دفع، جنيه التفعيل منفصل عن التجديد، إيصالات، تذكير، إلغاء، تجديد تلقائي).
- **الإيميلات:** Resend زي دوامي بالظبط.
- **الملفات:** Cloudflare R2 مع ضغط تلقائي وقت الرفع زي دوامي.
- **مزامنة ترانزيشن:** التشييك كل ساعة، والمزامنة الفعلية مرة في اليوم 23:55 القاهرة. فاضلة لحد ما موظفين ترانزيشن ينقلوا بالكامل على حضوري.

## الدفع والاشتراك (Paymob **Test**، من 2026-12-20)
- **مفيش حساب من غير دفع:** `billing-enroll` (`begin`) مابيعملش مستخدم ولا شركة. البيانات بتتحفظ في `attend_private.signups` (الباسورد **bcrypt hash بس**، من `npm:bcryptjs` في الفانكشن)، والدفعة `setup` بـ **100 قرش (جنيه)**. لما Paymob يأكد (`billing-webhook` ← `callback`) الدفعة بتتسجّل وبعدها `_shared/signup.ts` (`provisionSignup`) بيعمل المستخدم بـ `auth.admin.createUser({password_hash})` ويعمل الشركة (`provision` ← `enrollment_start` + `activate_trial` 15 يوم). نفس الخطوة بتتكرر لوحدها من صفحة الرجوع ومن `maintenance` كل 5 دقايق (`due_provision`). لو الإيميل اتسجّل في النص: `conflict` والدفعة `review` (ترجع بإيدك).
- **محاولات التسجيل اللي مادفعتش** بتتمسح بعد 24 ساعة (`cleanup` في `maintenance`).
- **الدخول التلقائي بعد الدفع:** سر في المتصفح (`lib/enrollment.ts`، localStorage 24 ساعة). `finish` ← `consume` مرة واحدة خلال يوم، ولو الجلسة ماتعملتش `release` (اتصلّح عيب إن الرمز كان بيتستهلك قبل الجلسة). الصفحة الرئيسية بتسأل `status` لوحدها (فتح/رجوع/تاب) لو Paymob مارجّعش العميل، وبتعرض «الدفع لم ينجح» + «أعد المحاولة بنفس البيانات» (`retry`).
- **إيصالات:** `billing_attempts.receipt_no` من `attend_private.receipt_seq` (بيبدأ 1001) + `period_start/end` + `card_mask`. صفحة الاشتراك (`components/subscription.tsx`) فيها جدول وطباعة (إيصال دفع، مش فاتورة ضريبية).
- **ترقية:** `checkout_prepare(...,'upgrade')`: مجانًا وفورًا في فترة البداية، غير كده 10 جنيه × الأيام الباقية (أقل حاجة جنيه)، والتاريخ مايتغيرش. التخفيض عن طريق الدعم بس (`DOWNGRADE_VIA_SUPPORT`).
- **بطاقة محفوظة + تجديد تلقائي:** callback من نوع `TOKEN` (HMAC على 8 حقول) ← `saved_cards`. الخصم: `_shared/renew.ts` (Intention بـ MOTO ← `payments/pay` بالـ token)، والشهر بيتفعّل من الـ webhook الموقّع بس. `maintenance` بيخصم الشركات `due` (قبل الانتهاء بـ 12 ساعة، مرة كل 20 ساعة). **مستني من Paymob:** تفعيل حفظ الكارت ورقم Integration من نوع MOTO، ويتحط كـ `motoIntegrationId` جوه secret الـ vault `hodoory_paymob_test_v1` (من غيره: `AUTO_RENEW_NOT_CONFIGURED` والزرار مش بيظهر).
- **تذكير وقفل:** `BillingReminder` للمالك (قبل الانتهاء بأسبوع، وبيوم، وفي أيام السماح، مرة لكل واحدة). المهلة زي ما هي: 3 أيام للمدفوع، صفر للتجربة (`is_live`). شاشة القفل (`LockActions`): جدّد بالبطاقة المحفوظة / ادفع / خروج.
- **إلغاء:** `hodoory_billing(t,'cancel',{reason,note,password})`: سبب إجباري + كلمة المرور بتتأكد في الداتابيز (5 محاولات كل 10 دقايق). `resume` قبل الانتهاء. أي دفعة تجديد بتلغي الإلغاء، والمدة من يوم الدفع. البيانات بتفضل (مفيش حذف بعد 90 يوم لسه، ده بند منفصل).
- **شركات خاصة:** `hodoory_billing(t,'special',{on})` لصاحب المنصة بس (من صفحة الاشتراك جوه الشركة): `billingStatus='exempt'` و`expiresAt` 2099. لما تتشال الشركة بتاخد 7 أيام على الأقل.
- **إيميلات:** بتتحط في `attend_private.mail_outbox` (cancelled/resumed/renewed/card_failed) ومستنية ربط Resend.
- **الاختبارات:** `tests/billing-lifecycle.test.mjs` (على الداتابيز المبنية من الـ migrations)، `tests/paymob-token.test.mjs`، و`tests/ui/pricing.spec.mjs` في CI (التسجيل جنيه، التجديد بسعر الباقة).

## سجل الشغل (الأحدث فوق)
- **2026-12-20 — دورة الاشتراك (البنود 2–9 من مقارنة دوامي، بتكليف أياد):** 3 migrations (`20261220154022_billing_lifecycle_tables`، `20261220154116_billing_signup_after_payment`، `20261220154233_billing_ledger_and_owner`) اتطبّقوا على الإنتاج، و199 دالة مطابقين للبصمة. اترفعت `billing-enroll` v3 و`billing-webhook` v3 و`billing-checkout` v3 و`maintenance` v5 (واتأكدت إن المرفوع هو نفس الريبو). **اتصلّح:** التسجيل في الإنتاج كان واقف لأن `billing-enroll` المرفوعة كانت بتستنى نسخة الشروط القديمة `2026-11-04.1`، والتسجيل كان بيجهّز سعر الباقة كامل بدل الجنيه. تجربة كاملة على الإنتاج جوه transaction اترجعت (تسجيل ← دفع ← حساب وشركة ← 15 يوم ← إيصال 1001 ← دخول)، والعدّاد رجع 1001. التفاصيل في قسم «الدفع والاشتراك».
- **2026-12-20 — تنظيف أول شاشة:** `AppActions` بقى فيه `compact` (في الصفحة الرئيسية قبل الدخول وصفحة دخول الشركة): الزراير أصغر في سطر واحد، و«رجوع» و«تحديث» أيقونات بس على الموبايل (بـ aria-label). زرار «التنبيهات» مابيظهرش خالص لو مفيش `onNotifications` ولا `notificationHint` (يعني قبل الدخول). اتجرّب في Chrome محلي (390 و1280).
- **2026-12-20 — التحديث التدريجي («مفيش جديد = مفيش تحميل»، زي `dwaami_sync`):**
  - migration `20261220141342_workspace_change_counter`: جدول `attend_private.tenant_revs` (عدّاد تغييرات لكل شركة) + constraint trigger مؤجّل `zz_tenant_rev` على 63 جدول من جداول الشركة، بيزوّد العدّاد مرة واحدة لكل transaction وقت الـ commit (فمفيش deadlock). جداول مستبعدة لأنها ضوضاء أو مش في الـ workspace: `clock_codes` (كود الـ QR بيتغيّر كل 90 ثانية)، `client_health`، `ask_events`، `billing_attempts`، `payment_events`، `manager_days`، `hr5_events`، `transition_import_rows`، `transition_sync_items`، `trial_claims`، `terms_acceptances`، وجداول الـ worker والـ tour. `messages` بتتربط بالشركة عن طريق `tickets`، و`grants_chain` عن طريق `employees`.
  - `public.hodoory_sync(p_tenant, p_rev)`: بيرجّع `{rev, unchanged}` بعد نفس فحص الصلاحية بتاع الـ workspace.
  - الواجهة (`refresh` في `workspace.tsx` + `checkWorkspace` في `lib/transport.ts`): قبل أي قراءة كاملة بتسأل عن العدّاد. التحديث في الخلفية (كل 30 ثانية / Realtime / الرجوع للتاب) بيتوقف لو مفيش جديد، وبيعمل قراءة كاملة على الأقل كل 5 دقايق (عشان الحاجات اللي بتتغيّر بالوقت زي اليوم والاشتراك) وبعد أي حفظ أو تغيير شهر. لو `hodoory_sync` فشل لأي سبب بيرجع للقراءة الكاملة زي الأول. **أي جدول جديد للشركة لازم ياخد نفس الـ trigger** (الـ DO block في الـ migration).
  - اتجرّب: `tests/workspace-sync.test.mjs` (PGlite)، وعلى الإنتاج جوه transaction واترجعت (تعديلين ← العدّاد زاد واحد بس)، والمهام الخلفية شغّالة بعدها.
- **2026-12-20 — الداتابيز بقت ليها مصدر واحد:**
  - اتصدّرت الـ 90 migration من الإنتاج (`supabase_migrations.schema_migrations`) لـ `supabase/migrations/` بنفس الأرقام والأسماء. مفيش أسرار جوه (اتفحصت).
  - `scripts/db-rebuild.mjs` بيبني داتابيز فاضية منهم في PGlite (بدائل لخدمات Supabase) في حوالي 3 ثواني. النتيجة: 190 دالة مطابقين حرفيًا للإنتاج.
  - كان فيه دالتين في الإنتاج مش في الـ history (`attend_private.reports` و`public.hodoory_reports`، اتطبّقوا قبل كده من `reports.sql` بره الـ migrations). اتسجّلوا كـ migration بنفس التعريف (`20261220134445`)، ومفيش حاجة اتغيّرت (الصلاحيات اتأكدت). ومهمة تنظيف سجل الـ cron اتسجّلت كمان (`20261220134454`).
  - `supabase/production-functions.json` = بصمة الإنتاج، و`tests/db-rebuild.test.mjs` بيفشل لو الـ migrations والإنتاج اختلفوا.
- **2026-12-20 — تجربة الموبايل والثبات (المرحلة ب):**
  - `lib/client.ts`: كل `createClient` بقى بـ `lock: processLock` بدل قفل المتصفح بين التابات (اللي كان ممكن يوقّف التطبيق على اللوجو أو بعد الدخول، زي اللي حصل في دوامي 13 ديسمبر). أي `createClient` جديد لازم ياخد نفس الـ lock.
  - زرار الرجوع في الموبايل (`popstate` في `workspace.tsx`، `hwBack`): بيقفل القايمة أو النافذة الأول، وبعدين يرجع للشاشة اللي قبلها، ولما مايبقاش فيه حاجة يخرج.
  - التحديث التلقائي (`components/account-health.tsx`): لما `hodoory-release.json` يتغيّر، التطبيق يعمل reload لوحده لو مفيش حد بيكتب أو نافذة مفتوحة، وإلا يظهر شريط «نسخة جديدة» ويتحدّث أول ما التطبيق يروح الخلفية. مرة واحدة كل دقيقتين لنفس النسخة.
  - شاشة الإنقاذ (`app/layout.tsx`، `RESCUE`): لو ملفات `/_next/` مااتحمّلتش أو التطبيق مابدأش في 12 ثانية، بيعمل تحديث كامل مرة، ولو اتكررت خلال 90 ثانية تظهر شاشة «في تحديث جديد لحضوري» بزرار. `window.__hdAlive` بيتحط من `Runtime`. **ماتستخدمش `\/` جوه الـ template string** (بيتحوّل لـ `/` ويكسر السكريبت).
  - التثبيت (`components/install-guide.tsx`): نافذة خطوات بأيقونة التطبيق (آيفون / أندرويد / كمبيوتر / جوه واتساب-إنستجرام-فيسبوك)، وشريط تحت على الموبايل بعد 2.5 ثانية ولو اتقفل مايرجعش 7 أيام (`hodoory-install-bar-hidden-until`)، والزرار بيختفي لو التطبيق متثبّت. لو المتصفح بيدعم التثبيت المباشر، دوسة واحدة بتفتح نافذته.
  - كارت «رابط الموظفين» (`components/join-card.tsx`): كامل في الموظفين والإعدادات، ومختصر في الرئيسية، للمالك (مش في الجولة). نسخ + واتساب + تحذير من `app.hodoory.com` العادي + 4 خطوات.
  - اختبارات: `tests/mobile-stability.test.mjs`، واتجرّب كله في Chrome محلي (390px و1280px).
- **2026-12-20 — الداتابيز:** 188MB ← 52MB (تفاصيل في `supabase/migrations/README.md`).
