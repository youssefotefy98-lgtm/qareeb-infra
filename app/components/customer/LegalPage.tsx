import Link from "@/components/LangLink";
import { getT } from "@/lib/i18n-server";

export default async function LegalPage({ title, updated, children }: { title: string; updated: string; children: React.ReactNode }) {
  const { t } = await getT();
  return (
    <div className="lp" style={{ paddingBottom: 0 }}>
      <div className="legal">
        <Link href="/" className="row" style={{ gap: 8, marginBottom: 18, color: "var(--ink)" }}>
          <img src="/logo-mark.svg" alt="" width={32} height={32} /> <b>{t("{brand}")}</b>
        </Link>
        <h1>{title}</h1>
        <div className="muted small">{t("آخر تحديث: {updated}", { updated })}</div>
        {children}
        <p style={{ marginTop: 30 }}><Link href="/book" className="btn btn-primary">{t("اطلب ممرض")}</Link></p>
      </div>
    </div>
  );
}
