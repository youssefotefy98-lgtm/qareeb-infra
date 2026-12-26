"use client";

import { useEffect, useRef, useState } from "react";
import { sendOrigin } from "@/lib/origin";
import { useT } from "@/components/I18n";

type Msg = { from: "bot" | "me"; text: string };

function sessionId() {
  try {
    let id = localStorage.getItem("qareeb_chat");
    if (!id) { id = crypto.randomUUID(); localStorage.setItem("qareeb_chat", id); }
    return id;
  } catch { return crypto.randomUUID(); }
}

/** Floating "book by chat" window: the same bot that will answer on WhatsApp */
export default function ChatWidget({ startOpen = false, mode = "booking" }: { startOpen?: boolean; mode?: "booking" | "hiring" }) {
  const { t: say } = useT();
  const [open, setOpen] = useState(startOpen);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [options, setOptions] = useState<string[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const sid = useRef<string>("");
  const end = useRef<HTMLDivElement>(null);

  async function send(t: string, show = true) {
    if (!sid.current) sid.current = sessionId();
    if (show) setMsgs((m) => [...m, { from: "me", text: t }]);
    setText(""); setOptions([]); setBusy(true);
    try {
      const r = await fetch("/api/bot", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ channel: "web", session: sid.current, text: t, mode }) });
      const j = await r.json();
      setMsgs((m) => [...m, ...(j.messages || []).map((x: string) => ({ from: "bot" as const, text: x }))]);
      setOptions(j.options || []);
      const booked = mode === "booking" && (j.messages || []).join(" ").match(/\/t\/([0-9a-f-]{36})/);
      if (booked) sendOrigin(booked[1]);   // written once, and only on a request made just now
    } catch {
      setMsgs((m) => [...m, { from: "bot", text: say("النت فصل. جرّب تاني.") }]);
    }
    setBusy(false);
  }

  // other buttons on the page open the chat, optionally with a first question ("عايز أعرف سعر غيار الجروح")
  const pending = useRef<string | null>(null);
  useEffect(() => {
    const onOpen = (e: Event) => { pending.current = (e as CustomEvent<{ text?: string }>).detail?.text || null; setOpen(true); };
    window.addEventListener("qareeb:chat", onOpen);
    if (window.location.hash === "#chat") setOpen(true);
    return () => window.removeEventListener("qareeb:chat", onOpen);
  }, []);
  useEffect(() => {
    if (!open) return;
    (async () => {
      if (msgs.length === 0) await send("ابدأ", false);
      const t = pending.current; pending.current = null;
      if (t) await send(t);
    })();
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth" }); }, [msgs, options]);

  const linkify = (t: string) => t.split(/(https?:\/\/\S+)/g).map((p, i) => (/^https?:\/\//.test(p) ? <a key={i} href={p} target="_blank" rel="noreferrer">{p.includes("/t/") ? say("لينك متابعة طلبك") : p.includes("/join/") ? say("لينك تقديمك") : p.endsWith("/join") ? say("صفحة التقديم") : p}</a> : p));

  return (
    <>
      {!open && <button className="chat-fab" onClick={() => setOpen(true)} aria-label={mode === "hiring" ? say("اسأل عن الشغل") : say("احجز بالشات")}>💬 {mode === "hiring" ? say("اسأل عن الشغل") : say("احجز بالشات")}</button>}
      {open && (
        <div className="chat-box" role="dialog" aria-label={mode === "hiring" ? say("أسئلة الشغل") : say("حجز بالشات")}>
          <div className="chat-head">
            <div className="row" style={{ gap: 8 }}><img src="/logo-mark.svg" alt="" width={28} height={28} style={{ background: "#fff", borderRadius: 8, padding: 2 }} /><div><b>{say("{brand}")}</b><div className="small" style={{ opacity: .85 }}>{say("مساعد آلي بيرد في ثواني")}</div></div></div>
            <div className="row" style={{ gap: 4 }}>
              <button className="chat-x" onClick={() => send("ابدأ من الأول")} title={say("ابدأ من الأول")}>↺</button>
              <button className="chat-x" onClick={() => setOpen(false)} aria-label={say("إغلاق")}>✕</button>
            </div>
          </div>
          <div className="chat-body">
            {msgs.map((m, i) => <div key={i} className={"chat-msg " + m.from}>{linkify(m.text)}</div>)}
            {busy && <div className="chat-msg bot typing">{say("بيكتب…")}</div>}
            {options.length > 0 && !busy && (
              <div className="chat-opts">{options.map((o) => <button key={o} onClick={() => send(o)}>{o}</button>)}</div>
            )}
            <div ref={end} />
          </div>
          <form className="chat-input" onSubmit={(e) => { e.preventDefault(); if (text.trim() && !busy) send(text.trim()); }}>
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder={say("اكتب هنا…")} disabled={busy} />
            <button className="btn btn-primary btn-sm" disabled={busy || !text.trim()}>{say("ابعت")}</button>
          </form>
        </div>
      )}
    </>
  );
}
