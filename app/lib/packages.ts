/** Package groups and helpers shared by the site, the booking flow and the bot */
export type Pkg = {
  id: number; slug: string; name_ar: string; grp: "aide" | "shifts" | "icu" | "courses";
  service_id: number; service: string; kind: string; hours: number;
  sessions: number; every_days: number; discount: number;
  single_price: number; unit_price: number; total: number; list_total: number; saving: number; first_payment: number;
  blurb: string | null;
};

export const PKG_GROUPS: { key: Pkg["grp"]; title: string; sub: string }[] = [
  { key: "aide", title: "باقات مساعد تمريض", sub: "رعاية يومية للمريض وكبار السن: زيارات أو شيفتات 12 و24 ساعة" },
  { key: "shifts", title: "باقات هوم شيفت تمريض", sub: "ممرض مرخّص في البيت 12 أو 24 ساعة، أسبوع أو شهر" },
  { key: "icu", title: "رعاية مركزة في البيت (ICU)", sub: "ممرضين رعاية مركزة للحالات على أجهزة: تنفس، مونيتور، شفط، رايل" },
  { key: "courses", title: "كورسات علاج", sub: "حقن ومحاليل أو غيار جروح على كذا جلسة بسعر أقل" },
];

export const pct = (d: number) => `${Math.round(Number(d) * 100)}%`;
export const cadence = (p: Pick<Pkg, "sessions" | "every_days" | "kind">) =>
  `${p.sessions} ${p.kind === "quick" ? "جلسة" : "يوم"}${p.every_days > 1 ? " · يوم بعد يوم" : p.kind === "quick" ? " · كل يوم" : ""}`;
