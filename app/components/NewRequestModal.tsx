"use client";

import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { cairoLocalToIso, errorText } from "@/lib/format";
import { useT } from "@/components/I18n";
import { numberFrom, typedProblem } from "@/lib/numbers";

type Zone = { id: number; name_ar: string };
type Service = { id: number; name_ar: string; kind: string };
type Partner = { id: string; name: string; code: string };
type Patient = { id: string; full_name: string; address: string; zone_id: number | null };
type PkgOpt = { id: number; name_ar: string; service_id: number; sessions: number; total: number; discount: number };
type Customer = { id: string; full_name: string; partner_id: string | null; patients: Patient[] };

const empty = {
  phone: "", customerName: "", source: "phone", partnerId: "",
  patientId: "new", patientName: "", age: "", gender: "", diagnosis: "", allergies: "", address: "", zoneId: "",
  serviceId: "", packageId: "", when: "", urgent: false, promo: "", note: "",
};

export default function NewRequestModal({ onClose, onCreated, phone = "" }: { onClose: () => void; onCreated: (id: string) => void; phone?: string }) {
  const { t } = useT();
  const supabase = supabaseBrowser();
  const [zones, setZones] = useState<Zone[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [partners, setPartners] = useState<Partner[]>([]);
  const [pkgs, setPkgs] = useState<PkgOpt[]>([]);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [f, setF] = useState({ ...empty, phone });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k: keyof typeof empty, v: string | boolean) => setF((s) => ({ ...s, [k]: v }));

  useEffect(() => {
    supabase.from("zones").select("id, name_ar").eq("active", true).order("id").then(({ data }: { data: Zone[] | null }) => setZones(data || []));
    supabase.from("services").select("id, name_ar, kind").eq("active", true).order("kind").order("id").then(({ data }: { data: Service[] | null }) => setServices(data || []));
    supabase.from("partners").select("id, name, code").eq("active", true).order("name").then(({ data }: { data: Partner[] | null }) => setPartners(data || []));
    supabase.rpc("public_packages", {}).then(({ data }: { data: PkgOpt[] | null }) => setPkgs(data || []));
  }, [supabase]);

  async function lookup() {
    const phone = f.phone.trim();
    if (phone.length < 10) return;
    const { data } = await supabase.from("customers")
      .select("id, full_name, partner_id, patients(id, full_name, address, zone_id)").eq("phone", phone).maybeSingle();
    const c = data as Customer | null;
    setCustomer(c);
    if (c) {
      setF((s) => ({
        ...s, customerName: c.full_name, partnerId: s.partnerId || c.partner_id || "",
        patientId: c.patients?.[0]?.id || "new",
      }));
    }
  }

  // opened from a customer's page: their details are filled in
  useEffect(() => { if (phone) lookup(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (f.patientId === "new" && typedProblem("age", f.age)) { setError(typedProblem("age", f.age)!); return; }
    setBusy(true); setError("");
    try {
      let customerId = customer?.id;
      if (!customerId) {
        const { data, error } = await supabase.from("customers").insert({
          full_name: f.customerName.trim(), phone: f.phone.trim(),
          source: f.source, partner_id: f.partnerId || null,
        }).select("id").single();
        if (error) throw error;
        customerId = data.id;
      }
      let patientId = f.patientId;
      if (patientId === "new") {
        const { data, error } = await supabase.from("patients").insert({
          customer_id: customerId, full_name: f.patientName.trim(), age: numberFrom(f.age),
          gender: f.gender || null, diagnosis: f.diagnosis || null, allergies: f.allergies || null,
          address: f.address.trim(), zone_id: f.zoneId ? Number(f.zoneId) : null,
        }).select("id").single();
        if (error) throw error;
        patientId = data.id;
      }
      const { data, error } = await supabase.from("requests").insert({
        customer_id: customerId, patient_id: patientId, service_id: Number(f.serviceId),
        source: f.partnerId ? "partner" : f.source, partner_id: f.partnerId || null,
        scheduled_at: cairoLocalToIso(f.when), urgent: f.packageId ? false : f.urgent,
        promo_code: f.packageId ? null : f.promo.trim() || null, admin_note: f.note.trim() || null,
        package_id: f.packageId ? Number(f.packageId) : null,
      }).select("id").single();
      if (error) throw error;
      onCreated(data.id);
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  const newPatient = f.patientId === "new";

  return (
    <div className="backdrop" onClick={onClose}>
      <form className="card card-pad modal stack" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <div className="row-between">
          <h2>{t("طلب جديد")}</h2>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>{t("إغلاق")}</button>
        </div>
        {error && <div className="alert alert-danger">{error}</div>}

        <h3 className="section-title">{t("العميل")}</h3>
        <div className="grid-3">
          <div className="field">
            <label>{t("الموبايل")}</label>
            <input className="input" inputMode="tel" required value={f.phone} onChange={(e) => set("phone", e.target.value)} onBlur={lookup} placeholder="01xxxxxxxxx" />
          </div>
          <div className="field">
            <label>{t("الاسم")}</label>
            <input className="input" required value={f.customerName} disabled={!!customer} onChange={(e) => set("customerName", e.target.value)} />
          </div>
          <div className="field">
            <label>{t("جه منين")}</label>
            <select className="select" value={f.source} onChange={(e) => set("source", e.target.value)}>
              <option value="phone">{t("تليفون")}</option>
              <option value="whatsapp">{t("واتساب")}</option>
              <option value="admin">{t("الإدارة")}</option>
            </select>
          </div>
        </div>
        {customer && <div className="alert alert-info">{t("عميل موجود قبل كده ({x} مريض مسجل).", { x: customer.patients?.length || 0 })}</div>}
        <div className="field">
          <label>{t("الشريك (لو جه عن طريق صيدلية أو عيادة)")}</label>
          <select className="select" value={f.partnerId} onChange={(e) => set("partnerId", e.target.value)}>
            <option value="">{t("— مفيش —")}</option>
            {partners.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.code})</option>)}
          </select>
        </div>

        <h3 className="section-title">{t("المريض")}</h3>
        {customer && customer.patients?.length > 0 && (
          <div className="field">
            <label>{t("اختار المريض")}</label>
            <select className="select" value={f.patientId} onChange={(e) => set("patientId", e.target.value)}>
              {customer.patients.map((p) => <option key={p.id} value={p.id}>{p.full_name} · {p.address}</option>)}
              <option value="new">{t("+ مريض جديد")}</option>
            </select>
          </div>
        )}
        {newPatient && (
          <>
            <div className="grid-3">
              <div className="field">
                <label>{t("اسم المريض")}</label>
                <input className="input" required value={f.patientName} onChange={(e) => set("patientName", e.target.value)} />
              </div>
              <div className="field">
                <label>{t("السن")}</label>
                <input className="input" inputMode="numeric" value={f.age} onChange={(e) => set("age", e.target.value)} />
                {typedProblem("age", f.age) && <span className="small" role="alert" style={{ color: "var(--danger)" }}>{typedProblem("age", f.age)}</span>}
              </div>
              <div className="field">
                <label>{t("النوع")}</label>
                <select className="select" value={f.gender} onChange={(e) => set("gender", e.target.value)}>
                  <option value="">—</option>
                  <option value="male">{t("ذكر")}</option>
                  <option value="female">{t("أنثى")}</option>
                </select>
              </div>
            </div>
            <div className="grid-2">
              <div className="field">
                <label>{t("المنطقة")}</label>
                <select className="select" required value={f.zoneId} onChange={(e) => set("zoneId", e.target.value)}>
                  <option value="">{t("اختار")}</option>
                  {zones.map((z) => <option key={z.id} value={z.id}>{t(z.name_ar)}</option>)}
                </select>
              </div>
              <div className="field">
                <label>{t("العنوان بالتفصيل")}</label>
                <input className="input" required value={f.address} onChange={(e) => set("address", e.target.value)} placeholder={t("الحي، العمارة، الدور، الشقة")} />
              </div>
            </div>
            <div className="grid-2">
              <div className="field">
                <label>{t("التشخيص (اختياري)")}</label>
                <input className="input" value={f.diagnosis} onChange={(e) => set("diagnosis", e.target.value)} />
              </div>
              <div className="field">
                <label>{t("حساسية من أدوية (اختياري)")}</label>
                <input className="input" value={f.allergies} onChange={(e) => set("allergies", e.target.value)} />
              </div>
            </div>
          </>
        )}

        <h3 className="section-title">{t("الخدمة")}</h3>
        <div className="grid-2">
          <div className="field">
            <label>{t("الخدمة")}</label>
            <select className="select" required value={f.serviceId} onChange={(e) => { set("serviceId", e.target.value); set("packageId", ""); }}>
              <option value="">{t("اختار")}</option>
              {services.map((s) => <option key={s.id} value={s.id}>{t(s.name_ar)}</option>)}
            </select>
          </div>
          {pkgs.some((p) => String(p.service_id) === f.serviceId) && (
            <div className="field">
              <label>{t("مرة واحدة ولا باقة؟")}</label>
              <select className="select" value={f.packageId} onChange={(e) => set("packageId", e.target.value)}>
                <option value="">{t("مرة واحدة")}</option>
                {pkgs.filter((p) => String(p.service_id) === f.serviceId).map((p) => (
                  <option key={p.id} value={p.id}>{t("{name_ar} · {x} ج (-{x2}%)", { name_ar: t(p.name_ar), x: Number(p.total).toLocaleString("en-US"), x2: Math.round(Number(p.discount) * 100) })}</option>
                ))}
              </select>
            </div>
          )}
          <div className="field">
            <label>{f.packageId ? t("أول يوم") : t("الميعاد")}</label>
            <input className="input" type="datetime-local" required value={f.when} onChange={(e) => set("when", e.target.value)} />
          </div>
        </div>
        <div className="grid-2">
          {!f.packageId && <div className="field">
            <label>{t("كود خصم (اختياري)")}</label>
            <input className="input ltr" style={{ display: "block" }} value={f.promo} onChange={(e) => set("promo", e.target.value.toUpperCase())} />
          </div>}
          <div className="field">
            <label>{t("ملاحظة للممرض (اختياري)")}</label>
            <input className="input" value={f.note} onChange={(e) => set("note", e.target.value)} />
          </div>
        </div>
        {!f.packageId && <label className="check">
          <input type="checkbox" checked={f.urgent} onChange={(e) => set("urgent", e.target.checked)} />
          {t("طلب عاجل (الزيارات السريعة بتزيد 30%)")}
        </label>}

        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="btn" onClick={onClose}>{t("إلغاء")}</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? t("بيسجل...") : t("سجّل الطلب")}</button>
        </div>
      </form>
    </div>
  );
}
