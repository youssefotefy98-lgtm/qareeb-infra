"use client";

import { PAPERS, type PaperKind } from "@/lib/providers";
import { useT } from "@/components/I18n";

/** The papers of the person who is coming, each opening as a photo with the private details covered */
export default function Papers({ token, list }: { token: string; list: { id: string; kind: PaperKind }[] }) {
  const { t, all } = useT();
  return (
    <div className="papers">
      <b>{t("الورق اللي بيثبت الترخيص")}</b>
      {list.map((x) => <a key={x.id} href={`/api/paper?t=${token}&d=${x.id}`} target="_blank" rel="noreferrer">{all(PAPERS)[x.kind]}<span>{t("شوف الورقة")}</span></a>)}
      <div className="small muted">{t("غطّينا البيانات الشخصية زي الرقم القومي والعنوان. الورق ليك إنت بس، فماتنشرهوش.")}</div>
    </div>
  );
}
