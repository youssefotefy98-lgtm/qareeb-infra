/** Supplies ordered from a partner pharmacy: shared types and wording */
export type SupplyStatus = "needs_pharmacy" | "waiting_family" | "sent" | "accepted" | "on_the_way" | "delivered" | "refused" | "expired" | "cancelled";
export type SupplyLine = { name: string; unit: string; qty: number; price: number | null };

export const SUPPLY_STATUS: Record<SupplyStatus, { label: string; chip: string }> = {
  needs_pharmacy: { label: "محتاج صيدلية", chip: "chip-danger" },
  waiting_family: { label: "مستني موافقة الأهل", chip: "chip-warning" },
  sent: { label: "عند الصيدلية، مستنيين ردها", chip: "chip-warning" },
  accepted: { label: "الصيدلية بتجهّز", chip: "chip-info" },
  on_the_way: { label: "في الطريق", chip: "chip-info" },
  delivered: { label: "وصل##order", chip: "chip-success" },
  refused: { label: "الأهل مش محتاجينه", chip: "" },
  expired: { label: "الأهل ماردوش", chip: "" },
  cancelled: { label: "اتلغى", chip: "" },
};
