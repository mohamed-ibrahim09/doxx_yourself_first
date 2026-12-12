// Tiny EN/AR switch for UI chrome only (nav, buttons, section titles). Findings, AI output and long copy stay in English.
import { useSyncExternalStore } from 'react';

export type Lang = 'en' | 'ar';
const KEY = 'dyf:lang';

const AR = {
  'nav.local': 'فحص محلي', 'nav.scan': 'فحص جديد', 'nav.history': 'ملفات القضايا', 'nav.admin': 'مركز القيادة',
  'nav.signin': 'تسجيل الدخول', 'nav.signout': 'تسجيل الخروج',
  'scan.title': 'فحص جديد', 'scan.choose': 'اختر صورة', 'scan.drop': 'أسقط الدليل هنا', 'scan.stages': 'مراحل التحليل', 'scan.elapsed': 'الوقت المنقضي',
  'scan.tap': 'اضغط للاختيار', 'scan.keep': 'ابقِ الصورة على هذا الجهاز', 'scan.retry': 'حاول مرة أخرى', 'scan.another': 'اختر صورة أخرى', 'scan.cancel': 'إلغاء',
  'scan.uploading': 'جارٍ الرفع', 'scan.analysing': 'جارٍ تحليل الصورة', 'scan.failed': 'تعذّر إكمال الفحص', 'scan.opening': 'جارٍ فتح تقريرك', 'scan.slow': 'يستغرق وقتاً أطول من المعتاد. ما زال العمل جارياً.',
  'dossier.title': 'ملف القضية', 'dossier.report': 'تقرير للطباعة', 'dossier.another': 'افحص صورة أخرى',
  'dossier.hide': 'إخفاء القيم الحساسة', 'dossier.markDone': 'تحديد كمُصلَح', 'dossier.reopen': 'إعادة فتح',
  'dossier.status': 'الحالة', 'dossier.open': 'مفتوحة', 'dossier.fixed': 'مُصلَحة', 'dossier.statusNote': 'تُحفظ حالة القضية في هذا المتصفح فقط',
  'dossier.replay': 'إعادة الفحص', 'dossier.skip': 'تخطي العرض', 'dossier.safeCopy': 'احصل على النسخة الآمنة',
  'dossier.nFinding': 'نتيجة', 'dossier.nFindings': 'نتائج', 'dossier.none': 'لا نتائج', 'dossier.by': 'حلّلها', 'dossier.confidence': 'ثقة',
  'dossier.findings': 'النتائج', 'dossier.attacker': 'ماذا سيستنتج المهاجم', 'dossier.stranger': 'ما الذي يمكن لغريب أن يستنتجه عنك',
  'dossier.compare': 'قبل وبعد', 'dossier.use': 'استخدم النسخة الآمنة', 'dossier.share': 'احصل على رابط آمن', 'dossier.burn': 'احرق الأصل',
  'dossier.where': 'أين تضعك هذه الصورة', 'dossier.how': 'كيف فحصنا', 'dossier.meta': 'بيانات الملف', 'dossier.notes': 'ملاحظات خاصة',
  'tab.findings': 'النتائج', 'tab.fix': 'أصلحها', 'tab.where': 'الموقع والتفاصيل', 'tab.ask': 'اسأل المحلل',
  'sev.critical': 'حرجة', 'sev.high': 'عالية', 'sev.medium': 'متوسطة', 'sev.low': 'منخفضة',
  'risk.low': 'خطر منخفض', 'risk.medium': 'خطر متوسط', 'risk.high': 'خطر عالٍ', 'risk.critical': 'خطر حرج',
  'fix.title': 'أصلحها', 'fix.all': 'علّم الكل كمنجز', 'fix.saved': 'تم تحديد القضية كمُصلَحة',
  'fix.of': 'من', 'fix.fixed': 'تم إصلاحه', 'fix.safeq': 'هل النشر آمن؟', 'fix.yes': 'نعم، تمت معالجة كل البنود', 'fix.not': 'ليس بعد', 'fix.left': 'متبقٍ', 'fix.auto': 'أنجزها التطبيق',
  'history.title': 'ملفات القضايا',
  'intake.new': 'قضية جديدة', 'intake.photo': 'صورة القضية', 'intake.replace': 'استبدال', 'intake.remove': 'إزالة',
  'intake.drop': 'أسقط صورة هنا', 'intake.where': 'أين ستذهب هذه الصورة؟', 'intake.optional': 'اختياري', 'intake.helper': 'يقيّم الذكاء الاصطناعي الخطر لهذا الجمهور.',
  'intake.helperLocal': 'لا يعمل الذكاء الاصطناعي في وضع الجهاز فقط.',
  'intake.public': 'وسائل التواصل العامة', 'intake.work': 'ملف العمل', 'intake.friends': 'الأصدقاء والعائلة', 'intake.market': 'السوق أو المواعدة',
  'intake.start': 'ابدأ الفحص', 'intake.check': 'افحص على هذا الجهاز', 'intake.privacy': 'رفع مشفّر، الرابط صالح 60 ثانية. تُحذف الأصول تلقائياً بعد 24 ساعة.',
  'intake.fields': 'بيانات القضية', 'intake.keepNote': 'يقرأ البيانات الوصفية ويزيلها في متصفحك. بلا رفع وبلا تحليل ذكاء اصطناعي.',
  'intake.before': 'قبل الفحص', 'intake.reading': 'جارٍ القراءة على هذا الجهاز…', 'intake.gps': 'إحداثيات GPS مضمّنة', 'intake.nogps': 'بلا GPS',
  'intake.tags': 'وسوم مخفية', 'intake.nometa': 'لا بيانات وصفية قابلة للقراءة', 'intake.onDevice': 'قُرئت في متصفحك. لم يُرفع شيء.',
  'intake.lineGps': 'يحمل هذا الملف موقع GPS. سيزيله الفحص من النسخة الآمنة.',
  'intake.lineTags': 'لا موقع في الملف، لكنه يحمل وسوماً مخفية. سيزيلها الفحص من النسخة الآمنة.',
  'intake.lineNone': 'لا بيانات وصفية قابلة للقراءة. يفحص الفحص ما يظهر في الصورة نفسها.',
  'scan.for': 'يُفحص من أجل', 'brief.title': 'موجز المحلل', 'brief.for': 'لأجل',
  'ask.title': 'اسأل المحلل', 'ask.s1': 'أين يمكن تحديد موقعها؟', 'ask.s2': 'ما الذي أصلحه أولاً؟', 'ask.s3': 'هل النشر آمن؟',
  'ask.ph': 'اسأل عن هذه القضية', 'ask.send': 'اسأل', 'ask.typing': 'المحلل يكتب', 'ask.retry': 'أعد المحاولة', 'ask.you': 'أنت', 'ask.analyst': 'المحلل',
  'ask.left': 'أسئلة متبقية', 'ask.left1': 'سؤال متبقٍ', 'ask.none': 'انتهت أسئلة هذه القضية.', 'ask.notReady': 'اسأل بعد اكتمال تحليل هذه القضية.',
  'ask.empty': 'لا أسئلة بعد. جرّب أحد الاقتراحات.',
  'fix.no': 'لا', 'fix.yes2': 'نعم، تمت معالجة كل ما علّمته. هذه قائمتك وليست فحصاً جديداً.', 'fix.q2': 'هل النشر آمن؟',
  'fix.quip2': '# منتصف الطريق. قائمة المهاجم بدأت تقصر.', 'fix.ach': 'تم فتح إنجاز: غير قابل للملاحقة (لهذه الصورة)',
  'fix.reopen': '# أُعيد فتح القضية. يحدث ذلك.', 'fix.tickTip': 'علّم فقط ما فعلته فعلاً. وضع الصدق مفعّل.',
  'recheck.title': 'أعد فحص النسخة الآمنة', 'recheck.btn': 'أعد الفحص الآن', 'recheck.running': 'جارٍ تجهيز النسخة الآمنة', 'keep.title': 'ما نحتفظ به وما نحذفه',
  'fix.loadq1': 'نحدّق في البكسلات...', 'nf.title': '404: هذه الصفحة ليست في الملف.',
} as const;
type Key = keyof typeof AR;

let lang: Lang = 'en';
try { if (window.localStorage.getItem(KEY) === 'ar') lang = 'ar'; } catch { /* storage unavailable */ }
const subs = new Set<() => void>();
function apply() {
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
}
apply();

export function setLang(l: Lang) {
  lang = l;
  try { if (l === 'ar') window.localStorage.setItem(KEY, 'ar'); else window.localStorage.removeItem(KEY); } catch { /* ignore */ }
  apply();
  subs.forEach((f) => f());
}

/** `t(key, english)`: English text lives at the call site; Arabic comes from the map above. */
export function useLang() {
  const l = useSyncExternalStore((cb) => { subs.add(cb); return () => { subs.delete(cb); }; }, () => lang);
  const t = (k: Key, en: string) => (l === 'ar' ? AR[k] : en);
  return { lang: l, t, toggle: () => setLang(l === 'ar' ? 'en' : 'ar') };
}
