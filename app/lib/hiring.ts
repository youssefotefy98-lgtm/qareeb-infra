/** Shared hiring labels (application form, admin board, bot) */
export const HIRE_CATEGORIES = [
  { key: "technician", label: "ممرض/ة (دبلوم أو فني تمريض)" },
  { key: "specialist", label: "أخصائي/ة تمريض (بكالوريوس)" },
  { key: "aide", label: "مساعد/ة تمريض أو مرافق مرضى" },
];
export const CATEGORY_SHORT: Record<string, string> = { technician: "ممرض", specialist: "أخصائي تمريض", aide: "مساعد تمريض" };
export const SKILLS = ["حقن ومحاليل", "تركيب كانيولا", "غيار جروح", "قسطرة", "رعاية مسنين", "شيفتات 12/24 ساعة", "رعاية مركزة ICU", "أجهزة تنفس وشفط", "تغذية بالرايل"];
export const STAGES: { key: string; label: string; hint: string }[] = [
  { key: "screening", label: "مستني يختار ميعاد", hint: "عدّى الفرز، اتبعتله لينك يختار ميعاد الإنترفيو" },
  { key: "interview", label: "إنترفيو محدد", hint: "على كاليندر الإنترفيو بلينك Meet" },
  { key: "documents", label: "اتقبل: الورق والعقد", hint: "اتعمله حساب، بيرفع ورقه ويوافق على العقد" },
  { key: "accepted", label: "شغال", hint: "ورقه اتراجع" },
  { key: "applied", label: "ماعدّاش الفرز", hint: "خارج المناطق أو من غير ترخيص، تقدر تعدّيه بإيدك" },
  { key: "rejected", label: "اترفض", hint: "يقدر يقدم تاني بعد 90 يوم" },
];
