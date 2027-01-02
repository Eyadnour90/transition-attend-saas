# مساعد دعم حضوري (الرد التلقائي)

رسالة عميل أو زائر ← trigger في الداتابيز ← edge function `support-bridge?a=fire` ← مهمة Claude «دعم حضوري» ← `talk.py` بيرد جوه نفس المحادثة بتوكن شغّال للمحادثة دي بس.

- `rules.md`: القواعد. `knowledge.md`: المعلومات (**متولّد**: `node --experimental-strip-types scripts/build-support-knowledge.mjs` بعد أي تغيير في `lib/help.ts` أو `website/content.mjs` أو `support-assistant/facts.md`).
- الأعطال بتروح لمهمة تانية منفصلة «تصليح أعطال حضوري» بوصف من غير بيانات العميل.
- الريبو ده Public: **ممنوع هنا أي توكن أو بيانات عميل.**
