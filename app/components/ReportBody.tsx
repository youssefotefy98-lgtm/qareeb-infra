import { vitalsOf, type Vitals } from "@/lib/report";

/** What the nurse wrote in one report, the same for the family and for management */
export default function ReportBody({ vitals, medications, notes }: { vitals: Vitals | null; medications: string[]; notes: string | null }) {
  const readings = vitalsOf(vitals);
  return (
    <div className="report">
      {readings.length > 0 && <dl className="report-vitals">{readings.map((x) => <div key={x.key}><dt>{x.label}</dt><dd className="ltr">{x.value}</dd></div>)}</dl>}
      {medications.length > 0 && <div><b>العلاج اللي اتاخد</b><ul>{medications.map((m, i) => <li key={i}>{m}</li>)}</ul></div>}
      {notes && <div><b>ملاحظات</b><p>{notes}</p></div>}
    </div>
  );
}
