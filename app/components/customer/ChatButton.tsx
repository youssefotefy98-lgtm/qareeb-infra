"use client";

/** A button anywhere on a public page that opens the chat, optionally sending a first question */
export default function ChatButton({ text, children, className = "btn btn-primary" }: { text?: string; children: React.ReactNode; className?: string }) {
  return (
    <button type="button" className={className} onClick={() => window.dispatchEvent(new CustomEvent("qareeb:chat", { detail: { text } }))}>
      {children}
    </button>
  );
}
