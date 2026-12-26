"use client";

import { useCallback, useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { dateTime, errorText } from "@/lib/format";

type Row = { rank: number; nurse_id: string; name: string; avatar_path: string | null; visits: number; points: number; rating: number | null; is_me: boolean };
type Hist = { reason: string; points: number; created_at: string; request_code: number | null };
const REASON: Record<string, string> = { on_time_complete: "زيارة في ميعادها", five_star: "تقييم 5 نجوم", late: "تأخير", low_rating: "تقييم ضعيف", urgent_cover: "غطيت طلب عاجل", violation: "مخالفة", dropout: "رجوع في شيفت من غير عذر", dropout_excused: "العذر اتقبل" };

/** Points and the leaderboard: top 3 with photos, top 10, everyone's rank */
export default function PointsBoard() {
  const supabase = supabaseBrowser();
  const [period, setPeriod] = useState<"month" | "all">("month");
  const [rows, setRows] = useState<Row[]>([]);
  const [hist, setHist] = useState<Hist[]>([]);
  const [all, setAll] = useState(false);
  const [msg, setMsg] = useState("");
  const [uploading, setUploading] = useState(false);
  const url = (p: string | null) => (p ? supabase.storage.from("avatars").getPublicUrl(p).data.publicUrl : null);

  const load = useCallback(async () => {
    const [a, b] = await Promise.all([supabase.rpc("leaderboard", { p_period: period }), supabase.rpc("my_points_history")]);
    setRows((a.data as Row[]) || []); setHist((b.data as Hist[]) || []);
  }, [supabase, period]);
  useEffect(() => { load(); }, [load]);

  const me = rows.find((r) => r.is_me);
  const top3 = rows.slice(0, 3);
  const order = [top3[1], top3[0], top3[2]].filter(Boolean);   // podium: 2nd, 1st, 3rd
  const list = all ? rows.slice(3) : rows.slice(3, 10);

  async function upload(f: File) {
    setUploading(true); setMsg("");
    const { data: { user } } = await supabase.auth.getUser();
    const path = `${user?.id}/${Date.now()}.${(f.type.split("/")[1] || "jpg").replace("jpeg", "jpg")}`;
    const up = await supabase.storage.from("avatars").upload(path, f, { contentType: f.type, upsert: true });
    const set = up.error ? up : await supabase.rpc("set_my_avatar", { p_path: path });
    setUploading(false);
    if (set.error) setMsg(errorText(set.error)); else load();
  }
  // a photo that fails to load falls back to the first letter instead of a broken image
  const [broken, setBroken] = useState<Record<string, true>>({});
  const avatar = (r: Row, size: number) => url(r.avatar_path) && !broken[r.nurse_id]
    ? <img src={url(r.avatar_path)!} alt="" width={size} height={size} className="lb-av" style={{ width: size, height: size }}
        onError={() => setBroken((b) => ({ ...b, [r.nurse_id]: true }))} />
    : <span className="lb-av lb-initial" style={{ width: size, height: size, fontSize: size / 2.4 }}>{r.name.slice(0, 1)}</span>;

  return (
    <>
      <header className="m-head">
        <h1>النقاط والترتيب</h1>
        {me && <div className="sub">ترتيبك <b>#{me.rank}</b> من {rows.length} · {me.visits} زيارة · {me.points} نقطة</div>}
      </header>
      <div className="m-body">
        <div className="seg">
          <button className={period === "month" ? "on" : ""} onClick={() => setPeriod("month")}>الشهر ده</button>
          <button className={period === "all" ? "on" : ""} onClick={() => setPeriod("all")}>من الأول</button>
        </div>
        {order.length > 0 && (
          <div className="lb-podium">
            {order.map((r) => (
              <div key={r.nurse_id} className={"lb-pod lb-" + r.rank + (r.is_me ? " me" : "")}>
                <div className="lb-medal">{r.rank === 1 ? "🥇" : r.rank === 2 ? "🥈" : "🥉"}</div>
                {avatar(r, r.rank === 1 ? 76 : 60)}
                <b>{r.name}</b>
                <span className="small">{r.visits} زيارة</span>
                <div className="lb-step">{r.rank}</div>
              </div>
            ))}
          </div>
        )}
        <div className="m-card" style={{ padding: 0 }}>
          {list.map((r) => (
            <div key={r.nurse_id} className={"lb-row" + (r.is_me ? " me" : "")}>
              <span className="lb-rank">{r.rank}</span>
              {avatar(r, 36)}
              <b style={{ flex: 1 }}>{r.name}{r.is_me ? " (إنت)" : ""}</b>
              <span className="small">{r.visits} زيارة · {r.points} نقطة</span>
            </div>
          ))}
          {!all && rows.length > 10 && <button className="btn btn-ghost btn-block" onClick={() => setAll(true)}>شوف الترتيب كله ({rows.length})</button>}
          {me && me.rank > 10 && !all && (
            <div className="lb-row me"><span className="lb-rank">{me.rank}</span>{avatar(me, 36)}<b style={{ flex: 1 }}>{me.name} (إنت)</b><span className="small">{me.visits} زيارة</span></div>
          )}
        </div>

        <div className="m-card stack">
          <b>صورتك</b>
          <div className="small muted">بتظهر في الترتيب للزملاء، وللعملاء وهما بيختاروا مقدم الخدمة. حط صورة واضحة لوشك.</div>
          <label className="btn">{uploading ? "بيرفع..." : "📷 غيّر صورتي"}<input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); }} /></label>
          {msg && <div className="alert alert-danger small">{msg}</div>}
        </div>

        <div className="m-card">
          <b>إزاي بتكسب نقاط؟</b>
          <ul className="small" style={{ margin: "8px 0 0", paddingInlineStart: 18, lineHeight: 1.9 }}>
            <li>زيارة خلصت في ميعادها: <b>+5</b></li>
            <li>تقييم 5 نجوم: <b>+10</b></li>
            <li>تأخير أكتر من 10 دقايق: <b>-5</b> · تقييم ضعيف: <b>-10</b></li>
            <li>النقاط الأعلى بتاخد الطلبات الأول.</li>
          </ul>
        </div>
        {hist.length > 0 && (
          <div className="m-card">
            <b>آخر نقاطك</b>
            {hist.map((h, i) => (
              <div key={i} className="row-between small" style={{ padding: "6px 0", borderBottom: "1px solid var(--border)" }}>
                <span>{REASON[h.reason] || h.reason}{h.request_code ? ` · طلب #${h.request_code}` : ""}<div className="muted">{dateTime(h.created_at)}</div></span>
                <b style={{ color: h.points >= 0 ? "var(--success)" : "var(--danger)" }}>{h.points > 0 ? "+" : ""}{h.points}</b>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
