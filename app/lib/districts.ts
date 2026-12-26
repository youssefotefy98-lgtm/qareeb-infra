/** Common districts, offered as suggestions while typing (the customer can type any district) */
export const DISTRICTS = [
  "مدينة نصر", "مصر الجديدة", "النزهة", "التجمع الخامس", "التجمع الأول", "الرحاب", "مدينتي", "الشروق", "بدر", "العبور",
  "المعادي", "زهراء المعادي", "حلوان", "المقطم", "وسط البلد", "الزمالك", "جاردن سيتي", "شبرا", "عين شمس", "المطرية",
  "الزيتون", "حدائق القبة", "السلام", "المرج", "القاهرة الجديدة", "مدينة المستقبل",
  "الدقي", "المهندسين", "العجوزة", "الهرم", "فيصل", "إمبابة", "بولاق الدكرور", "الشيخ زايد", "6 أكتوبر", "حدائق الأهرام",
  "المنيل", "الجيزة", "العمرانية", "الوراق", "المنيب",
];

/** What was typed, as the Arabic name when it is a district we know: the team and the nurses read it in Arabic */
export function districtInArabic(typed: string, t: (s: string) => string) {
  const v = typed.trim().toLowerCase();
  return DISTRICTS.find((d) => t(d).toLowerCase() === v) ?? typed;
}
