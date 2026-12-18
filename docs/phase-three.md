# حضوري — المرحلة الثالثة، فرع الاختبار

المرحلة الثانية مؤجلة بالكامل. لا تفعّل هذه التغييرات على بيانات حقيقية قبل مراجعة الصلاحيات وتجربة الهواتف واعتماد طريقة الحساب.

- 44 و45. التحقق الاختياري للموظف داخل شركة Premium من المالك. نموذج محلي وتحدي حركة رأس عشوائي مع صورة التسجيل الأخيرة. لا يوجد اعتماد لمقاومة الفيديو أو الانتحال المتقدم.
- 46 و47. وقت استلام الخادم، حداثة الإحداثيات ومنع إعادة القراءة، مراجعة الانتقال غير المنطقي ورمز فرع متغيّر. لا يثبت المتصفح وحده مصدر إشارة GPS.
- 48. استيراد CSV بعد معاينة المالك.
- 49 إلى 53. التناوب، فترتان في يوم واحد، التبديل الإداري، الاستراحات والجدول الشهري. يوم واحد بسجل دخول وخروج وفاصل. لا تمتد الفترتان عبر منتصف الليل.
- 54 إلى 57. الهجين والميداني والفروع المتعددة والمواعيد المؤقتة.
- 58 و59. التفعيل للموظف والشهر. كل دقيقة كاملة مدفوعة مرة واحدة، وتستمر التسويات النقدية والأقساط دون جمع أجر الساعة مع الراتب الشهري أو خصومات التأخير أو تكرار الإضافي. راجع الأجر والسياسة قبل التفعيل. يستمر النظام الشهري تلقائيا في الشهر التالي ما لم يحدد سعر جديد.
- 60. تفويض مراجعة الطلبات لمدير بديل من الفرع نفسه.

## Private verification service

Run scripts/private-face with Python 3.12 on trusted private infrastructure under your control. Install requirements.txt. Set SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, APP_ORIGIN and FACE_KEY (Fernet). Keep keys outside the repository and browser. Run uvicorn app:app --workers 1 --host 127.0.0.1 behind HTTPS with body limits (8 MiB), per-user throttling and no body logging. Configure the static build with NEXT_PUBLIC_PRIVATE_FACE_URL pointing only to that private origin. Leave unset until tested. Keep a secure recovery copy of the encryption key. Never remove service access with enrolled employees until removing their profiles. Only enroll with permission. Delete templates when access ends. Review model terms and retention before rollout.

Apply phase-three.sql then attendance-completion.sql after phase one. Run check.py with the scikit-image astronaut.png test fixture and validate live users and replay attacks on real devices before use. Enrollment records encrypted descriptors. Normal attendance photos retain the existing storage policy. Challenge frames are transient. The Python model supersedes the earlier synthetic verify.mjs prototype.
