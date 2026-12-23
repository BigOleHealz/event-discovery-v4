"use client";

import { useState } from "react";
import { DANGER } from "@/app/invite/ui";
import { authClient } from "@/lib/auth-client";

export function DeleteButton() {
  const [state, setState] = useState<"idle" | "deleting" | "failed">("idle");

  async function deleteAccount() {
    setState("deleting");
    const { error } = await authClient.deleteUser().catch(() => ({ error: true }));
    if (error) return setState("failed");
    // A full load, so no page kept in memory still shows the person as signed in.
    window.location.replace("/account/deleted");
  }

  return (
    <>
      {state === "failed" && (
        <p role="alert" className="text-red-700 dark:text-red-400">
          We couldn&apos;t delete your account. Check your connection, reload the page and try again.
        </p>
      )}
      <button type="button" className={DANGER} disabled={state === "deleting"} onClick={deleteAccount}>
        {state === "deleting" ? "Deleting…" : "Delete my account"}
      </button>
    </>
  );
}
