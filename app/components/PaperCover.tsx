"use client";

import { useEffect, useRef, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import { inArabic } from "@/lib/i18n";
import { useT } from "@/components/I18n";

type Box = { x: number; y: number; w: number; h: number };
const MAX = 1800;

/** Management covers the private details on a paper and saves the copy the family opens. The original is not touched. */
export default function PaperCover({ doc, label, onDone, onClose }: { doc: { id: string; file_path: string }; label: string; onDone: () => void; onClose: () => void }) {
  const { t } = useT();
  const supabase = supabaseBrowser();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [img, setImg] = useState<ImageBitmap | null>(null);
  const [boxes, setBoxes] = useState<Box[]>([]);
  const [draft, setDraft] = useState<Box | null>(null);
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    (async () => {
      const { data } = await supabase.storage.from("nurse-docs").download(doc.file_path);
      try { const b = await createImageBitmap(data!); if (live) setImg(b); } catch { if (live) setError(t("الصورة دي مش بتفتح هنا (ممكن تكون PDF). اطلب منه يرفعها صورة عادية.")); }
    })();
    return () => { live = false; };
  }, [supabase, doc.file_path, t]);

  useEffect(() => {
    const c = canvas.current;
    if (!c || !img) return;
    const k = Math.min(1, MAX / Math.max(img.width, img.height));
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    const g = c.getContext("2d")!;
    g.drawImage(img, 0, 0, c.width, c.height);
    // the copy says whose it is, so it is no use to anyone else
    g.save(); g.globalAlpha = 0.22; g.fillStyle = "#0F5468"; g.textAlign = "center";
    const one = inArabic("{brand} · للاطلاع فقط"), mark = `${one} · ${one}`;
    const size = Math.max(16, Math.round(c.width / 22)); g.font = `700 ${size}px sans-serif`;
    g.translate(c.width / 2, c.height / 2); g.rotate(-Math.PI / 7);
    for (let y = -c.height; y <= c.height; y += size * 5) g.fillText(mark, 0, y);
    g.restore();
    g.fillStyle = "#111";
    for (const b of draft ? [...boxes, draft] : boxes) g.fillRect(b.x * c.width, b.y * c.height, b.w * c.width, b.h * c.height);
  }, [img, boxes, draft]);

  const at = (e: React.PointerEvent) => { const r = canvas.current!.getBoundingClientRect(); const cut = (n: number) => Math.min(1, Math.max(0, n));
    return { x: cut((e.clientX - r.left) / r.width), y: cut((e.clientY - r.top) / r.height) }; };
  const from = useRef<{ x: number; y: number } | null>(null);
  const area = (e: React.PointerEvent): Box => { const a = from.current!, b = at(e); return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) }; };

  async function save() {
    setBusy(true); setError("");
    try {
      const blob = await new Promise<Blob | null>((ok) => canvas.current!.toBlob(ok, "image/jpeg", 0.85));
      const path = `${doc.id}/${crypto.randomUUID()}.jpg`, files = supabase.storage.from("nurse-shown");
      const up = await files.upload(path, blob!, { contentType: "image/jpeg" });
      if (up.error) throw up.error;
      const { data: old, error } = await supabase.rpc("review_paper", { p_doc: doc.id, p_action: "show", p_path: path });
      if (error) { await files.remove([path]); throw error; }
      if (old) await files.remove([old as string]);
      onDone();
    } catch (e) { setError(errorText(e)); setBusy(false); }
  }

  return (
    <div className="stack cover" role="group" aria-label={label}>
      <b>{t("جهّز نسخة العميل: {x}", { x: label })}</b>
      <div className="small muted">{t("ارسم بإيدك أو بالماوس فوق الرقم القومي والعنوان وأي رقم موبايل، والمكان بيتغطى بالأسود. الصورة الأصلية بتفضل عندك زي ما هي.")}</div>
      {img && <canvas ref={canvas} aria-label={t("صورة الورقة")}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); from.current = at(e); }}
        onPointerMove={(e) => { if (from.current) setDraft(area(e)); }}
        onPointerUp={(e) => { if (!from.current) return; const b = area(e); from.current = null; setDraft(null); if (b.w > 0.005 && b.h > 0.005) { setBoxes((x) => [...x, b]); setSure(false); } }}
        onPointerCancel={() => { from.current = null; setDraft(null); }} />}
      {error && <div className="alert alert-danger small">{error}</div>}
      {img && <label className="check small"><input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} />{" "}{t("راجعت الصورة، والرقم القومي والعنوان مش باينين")}</label>}
      <div className="row">
        {img && <button type="button" className="btn btn-primary" disabled={busy || !sure} onClick={save}>{busy ? t("بيحفظ...") : t("اعرضها للعميل")}</button>}
        {boxes.length > 0 && <button type="button" className="btn" disabled={busy} onClick={() => setBoxes((x) => x.slice(0, -1))}>{t("شيل آخر تغطية")}</button>}
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={onClose}>{t("رجوع")}</button>
      </div>
    </div>
  );
}
