/**
 * Districts with their own page (/areas/[slug]) for local searches such as "تمريض منزلي في مدينة نصر".
 * `near` links each page to its neighbours, `alt` holds other spellings people search with.
 * Only districts inside the governorates Qareeb serves (القاهرة، الجيزة).
 */
export type Area = { slug: string; name: string; gov: "القاهرة" | "الجيزة"; near: string[]; alt?: string[] };

export const AREAS: Area[] = [
  { slug: "nasr-city", name: "مدينة نصر", gov: "القاهرة", near: ["heliopolis", "new-cairo", "nozha", "ain-shams"], alt: ["الحي السابع", "الحي العاشر", "عباس العقاد"] },
  { slug: "heliopolis", name: "مصر الجديدة", gov: "القاهرة", near: ["nasr-city", "nozha", "ain-shams"], alt: ["الكوربة", "روكسي", "الماظة"] },
  { slug: "nozha", name: "النزهة", gov: "القاهرة", near: ["heliopolis", "nasr-city", "new-cairo"], alt: ["شيراتون", "ألماظة"] },
  { slug: "new-cairo", name: "التجمع الخامس", gov: "القاهرة", near: ["rehab", "madinaty", "nasr-city", "maadi"], alt: ["القاهرة الجديدة", "التجمع الأول", "التجمع"] },
  { slug: "rehab", name: "الرحاب", gov: "القاهرة", near: ["new-cairo", "madinaty", "shorouk"] },
  { slug: "madinaty", name: "مدينتي", gov: "القاهرة", near: ["rehab", "shorouk", "new-cairo"] },
  { slug: "shorouk", name: "الشروق", gov: "القاهرة", near: ["madinaty", "rehab", "new-cairo"] },
  { slug: "maadi", name: "المعادي", gov: "القاهرة", near: ["mokattam", "helwan", "new-cairo"], alt: ["زهراء المعادي", "دجلة", "المعادي الجديدة"] },
  { slug: "mokattam", name: "المقطم", gov: "القاهرة", near: ["maadi", "nasr-city", "new-cairo"] },
  { slug: "helwan", name: "حلوان", gov: "القاهرة", near: ["maadi", "mokattam"], alt: ["15 مايو"] },
  { slug: "ain-shams", name: "عين شمس", gov: "القاهرة", near: ["heliopolis", "nasr-city", "shubra"], alt: ["المطرية", "الزيتون"] },
  { slug: "shubra", name: "شبرا", gov: "القاهرة", near: ["ain-shams", "downtown", "zamalek"], alt: ["روض الفرج", "شبرا مصر"] },
  { slug: "downtown", name: "وسط البلد", gov: "القاهرة", near: ["zamalek", "garden-city", "shubra"], alt: ["عابدين", "السيدة زينب"] },
  { slug: "garden-city", name: "جاردن سيتي والمنيل", gov: "القاهرة", near: ["downtown", "zamalek", "dokki"], alt: ["المنيل", "قصر العيني"] },
  { slug: "zamalek", name: "الزمالك", gov: "القاهرة", near: ["downtown", "mohandessin", "agouza"] },
  { slug: "mohandessin", name: "المهندسين", gov: "الجيزة", near: ["dokki", "agouza", "zamalek"], alt: ["جامعة الدول العربية", "ميت عقبة"] },
  { slug: "dokki", name: "الدقي", gov: "الجيزة", near: ["mohandessin", "agouza", "garden-city", "haram"] },
  { slug: "agouza", name: "العجوزة", gov: "الجيزة", near: ["mohandessin", "dokki", "zamalek"] },
  { slug: "haram", name: "الهرم", gov: "الجيزة", near: ["faisal", "hadayek-ahram", "dokki"], alt: ["الطالبية", "العمرانية"] },
  { slug: "faisal", name: "فيصل", gov: "الجيزة", near: ["haram", "dokki", "hadayek-ahram"] },
  { slug: "hadayek-ahram", name: "حدائق الأهرام", gov: "الجيزة", near: ["haram", "faisal", "october"] },
  { slug: "october", name: "6 أكتوبر", gov: "الجيزة", near: ["sheikh-zayed", "hadayek-ahram"], alt: ["أكتوبر", "الحي المتميز"] },
  { slug: "sheikh-zayed", name: "الشيخ زايد", gov: "الجيزة", near: ["october", "mohandessin"] },
];

export const areaBySlug = (slug: string) => AREAS.find((a) => a.slug === slug);
