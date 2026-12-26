import Link from "@/components/LangLink";
import { getT } from "@/lib/i18n-server";
import { LOGO } from "@/lib/site";

export default async function LegalPage({ title, updated, children }: { title: string; updated: string; children: React.ReactNode }) {
  const { t, lang } = await getT();
  return (
    <div className="lp" style={{ paddingBottom: 0 }}>
      <div className="legal">
        <Link href="/" className="row" style={{ gap: 8, marginBottom: 18, color: "var(--ink)" }}>
          <img src={LOGO[lang].plain} alt={t("{brand}")} style={{ height: 44, width: "auto" }} />
        </Link>
        <h1>{title}</h1>
        <div className="muted small">{t("آخر تحديث: {updated}", { updated })}</div>
        {children}
        <p style={{ marginTop: 30 }}><Link href="/book" className="btn btn-primary">{t("اطلب ممرض")}</Link></p>
      </div>
    </div>
  );
}
