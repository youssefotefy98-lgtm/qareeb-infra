/** Shared hiring labels (application form, applicant page, nurse app, admin board, bot) */
export const HIRE_CATEGORIES = [
  { key: "technician", label: "ممرض/ة (دبلوم أو فني تمريض)" },
  { key: "specialist", label: "أخصائي/ة تمريض (بكالوريوس)" },
  { key: "aide", label: "مساعد/ة تمريض أو مرافق مرضى" },
];
export const CATEGORY_SHORT: Record<string, string> = { technician: "ممرض", specialist: "أخصائي تمريض", aide: "مساعد تمريض" };
export const SKILLS = ["حقن ومحاليل", "تركيب كانيولا", "غيار جروح", "قسطرة", "رعاية مسنين", "شيفتات 12/24 ساعة", "رعاية مركزة ICU", "أجهزة تنفس وشفط", "تغذية بالرايل"];

/** The five steps everyone sees, from applying to the first request. The same names are used everywhere. */
export const STEPS = [
  { title: "التقديم", what: "تملا بياناتك في دقيقتين" },
  { title: "الإنترفيو", what: "أونلاين، حوالي 20 دقيقة" },
  { title: "الأورينتيشن", what: "تتعرف على شغلنا والتطبيق وقواعد الزيارة" },
  { title: "الورق والفيش والعقد", what: "ترفعهم من التطبيق ونراجعهم" },
  { title: "التفعيل", what: "حسابك يشتغل وتوصلك الطلبات" },
];
/** Which step (0 to 4) a database stage belongs to; 5 = all done. "screening" has applied and is on the interview step. */
export const STEP_OF: Record<string, number> = { applied: 0, screening: 1, interview: 1, orientation: 2, documents: 3, accepted: 5, rejected: -1 };

/** Interview score sheet, 100 points. A zero on a `must` question means no, whatever the total. */
export const PASS_SCORE = 70;
export const INTERVIEW_QUESTIONS: { key: string; q: string; look: string; points: number; must?: boolean }[] = [
  { key: "experience", q: "احكيلي عن آخر حالة اشتغلت عليها", look: "خبرة حقيقية وتفاصيل", points: 20 },
  { key: "prescription", q: "وصلت ولقيت الدوا من غير روشتة، تعمل إيه؟", look: "ما يديش حاجة، ويكلم الإدارة", points: 25, must: true },
  { key: "emergency", q: "المريض تعب فجأة وإنت في البيت، تعمل إيه؟", look: "إسعاف 123، ثم الإدارة والأهل", points: 25, must: true },
  { key: "loyalty", q: "العميل قالك ناخد رقمك ونتعامل من بره", look: "يرفض بأدب", points: 10 },
  { key: "calm", q: "الأهل اتعصبوا عليك، تتصرف إزاي؟", look: "هدوء واحترام", points: 10 },
  { key: "punctual", q: "المظهر والالتزام بالميعاد", look: "حضر في وقته", points: 10 },
];
export function interviewResult(s: Record<string, number>) {
  const answered = INTERVIEW_QUESTIONS.filter((x) => s[x.key] !== undefined).length;
  const total = INTERVIEW_QUESTIONS.reduce((t, x) => t + (s[x.key] || 0), 0);
  const failedMust = INTERVIEW_QUESTIONS.filter((x) => x.must && s[x.key] === 0);
  return { total, done: answered === INTERVIEW_QUESTIONS.length, failedMust, pass: total >= PASS_SCORE && failedMust.length === 0 };
}

/** What the orientation covers, so every session is the same whoever runs it */
export const ORIENTATION_TOPICS = [
  "مين إحنا، والعميل مستني مننا إيه",
  "التطبيق: قبول الطلب، اتحركت، وصلت، بدأت، التقرير",
  "الفلوس: نصيبه، القبض كل أسبوعين، تسجيل الكاش قدام العميل",
  "دخول البيت: الاستئذان، غسل الإيدين، خصوصية المريض",
  "مواقف: روشتة ناقصة، أهل متوترين، حالة اتدهورت",
  "كتابة تقرير يفهمه الأهل",
];
