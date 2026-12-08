"use client";

import { useRef, useState } from "react";

/**
 * Read-only field plus a copy button. Clipboard access can be unavailable in
 * some browsers, so the text is selected as a fallback.
 */
export function CopyField({ value, label = "Copy link" }: { value: string; label?: string }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<"idle" | "copied" | "manual">("idle");

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setState("copied");
      setTimeout(() => setState("idle"), 2500);
    } catch {
      inputRef.current?.select();
      setState("manual");
    }
  }

  return (
    <div className="stack" style={{ gap: "6px" }}>
      <div className="row">
        <input
          ref={inputRef}
          className="input"
          value={value}
          readOnly
          aria-label="Review link"
          onFocus={(event) => event.currentTarget.select()}
          style={{ minWidth: "260px", flex: 1 }}
        />
        <button type="button" className="btn btn-secondary btn-sm" onClick={copy}>
          {state === "copied" ? "Copied" : label}
        </button>
      </div>
      {state === "manual" ? (
        <span className="subtle">Automatic copy was blocked. The link is selected — press Ctrl+C or Cmd+C.</span>
      ) : null}
    </div>
  );
}
