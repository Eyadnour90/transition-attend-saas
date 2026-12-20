// Display only known user-facing messages; never surface raw provider errors or credentials.
export function authErrorText(error:unknown,lang:'ar'|'en',context:'account'|'subscriber'='account'){
 const e=error as{code?:string;message?:string;name?:string}|null;
 const code=e?.code||'',message=e?.message||'';
 const say=(ar:string,en:string)=>lang==='ar'?ar:en;
 if(message==='SUBSCRIBER_NOT_REGISTERED')return say('هذا الإيميل غير مسجل لدينا كمشترك. استخدم رابط شركتك للدخول كموظف.','This email is not registered as a subscriber. Use your company link to sign in as an employee.');
 if(context==='subscriber'&&(code==='email_not_confirmed'||message==='VERIFY_EMAIL_FIRST'||/email not confirmed/i.test(message)))return say('هذا الإيميل غير مسجل لدينا. أكمل الاشتراك والدفع أولًا.','This email is not registered with us. Complete your subscription and payment first.');
 if(code==='email_not_confirmed'||message==='VERIFY_EMAIL_FIRST'||/email not confirmed/i.test(message))return say('أكّد بريدك الإلكتروني من رسالة حضوري أولًا، ثم سجّل الدخول. راجع الرسائل غير المرغوب فيها أيضًا.','Confirm your email using the Hodoory message first, then sign in. Check your spam folder too.');
 if(message==='ACCOUNT_EXISTS')return say('الإيميل مستخدم بالفعل أو مرتبط بموظف. سجّل الدخول بحسابك الحالي.','This email already belongs to an account or invited employee. Sign in with your existing account.');
 if(message==='WEAK_PASSWORD')return say('كلمة المرور لازم تكون 10 أحرف على الأقل وفيها حرف كبير وحرف صغير بالإنجليزي ورقم ورمز.','The password needs at least 10 characters with an uppercase letter, a lowercase letter, a number and a symbol.');
 if(message==='CHECKOUT_RATE_LIMIT')return say('محاولات دفع كثيرة. انتظر قليلًا ثم حاول مرة أخرى.','Too many payment attempts. Wait before trying again.');
 if(message==='CHECKOUT_IN_PROGRESS')return say('في صفحة دفع لسه بتتجهّز. حاول بعد دقيقة.','A payment page is still being prepared. Try again in a minute.');
 if(message==='INVALID_ENROLLMENT')return say('راجع البيانات وكلمة المرور (10 أحرف على الأقل).','Check your details and password (at least 10 characters).');
 if(message==='ENROLLMENT_RATE_LIMIT')return say('محاولات كثيرة. انتظر قليلًا ثم حاول مرة أخرى.','Too many attempts. Wait before trying again.');
 if(message==='PAYMOB_UNAVAILABLE')return say('تعذر فتح Paymob. الاشتراك لم يتفعّل ولم يتم تأكيد الدفع.','Unable to open Paymob. Your subscription and payment are not confirmed.');
 if(code==='invalid_credentials')return say('البريد الإلكتروني أو كلمة المرور غير صحيحين.','The email or password is incorrect.');
 if(code==='weak_password')return say('اختَر كلمة مرور أقوى، بطول ١٠ أحرف على الأقل.','Choose a stronger password with at least 10 characters.');
 if(message==='PASSWORD_MISMATCH')return say('كلمتا المرور غير متطابقتين.','Passwords do not match.');
 if(code==='over_request_rate_limit'||code==='over_email_send_rate_limit')return say('طلبات كثيرة في وقت قصير. انتظر قليلًا ثم حاول مرة أخرى.','Too many requests. Wait a little, then try again.');
 if(message==='TERMS_REQUIRED')return say('وافق على الشروط والأحكام وإشعار الخصوصية أولًا.','Accept the Terms and Conditions and Privacy Notice first.');
 if(message==='INVALID_PROFILE')return say('راجع بيانات الشركة والحقول المطلوبة ثم حاول مرة أخرى.','Check the company details and required fields, then try again.');
 if(message==='NOT_CONNECTED'||e?.name==='TypeError'||/failed to fetch|network request failed/i.test(message))return say('تعذر الاتصال بالخدمة. تأكد من الإنترنت وحاول مرة أخرى.','Unable to connect. Check your internet connection and retry.');
 return say('تعذر إكمال الخطوة. راجع البيانات أو تواصل مع دعم حضوري.','Unable to complete this step. Check your details or contact Hodoory support.');
}


