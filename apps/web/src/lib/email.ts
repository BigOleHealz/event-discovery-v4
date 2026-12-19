import "server-only";

export const emailConfigured = Boolean(process.env.RESEND_API_KEY);

/** Sends one email through Resend's REST API. Throws on failure. */
export async function sendEmail(msg: { to: string; subject: string; html: string; text: string }) {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new Error("RESEND_API_KEY is not set");
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      // onboarding@resend.dev only delivers to your own address until you verify a domain.
      from: process.env.RESEND_FROM ?? "Event Discovery <onboarding@resend.dev>",
      ...msg,
      to: [msg.to],
    }),
  });
  if (!res.ok) throw new Error(`Resend responded ${res.status}`);
}
