"use client";

import { useState } from "react";
import { SECONDARY } from "./ui";

/** Copies the full address of `path` on this site, and shows it to copy by hand where the browser blocks the clipboard. */
export function CopyLinkButton({ path }: { path: string }) {
  const [state, setState] = useState<"idle" | "copied" | "blocked">("idle");
  const [url, setUrl] = useState("");

  async function copy() {
    const url = new URL(path, window.location.origin).href;
    setUrl(url);
    try {
      await navigator.clipboard.writeText(url);
      setState("copied");
    } catch {
      setState("blocked");
    }
  }

  return (
    <>
      <button type="button" className={SECONDARY} onClick={copy}>
        {state === "copied" ? "Link copied" : "Copy link"}
      </button>
      {state === "blocked" && <LinkToCopy url={url} />}
    </>
  );
}

export function LinkToCopy({ url }: { url: string }) {
  return (
    <label className="block text-sm">
      Copy this link:
      <input
        readOnly
        value={url}
        onFocus={(e) => e.target.select()}
        className="mt-1 min-h-11 w-full rounded-lg border border-neutral-400 px-3 text-base dark:border-neutral-600"
      />
    </label>
  );
}
