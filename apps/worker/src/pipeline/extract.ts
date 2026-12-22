import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { titleTokens } from "../lib/text";

/** Haiku 5.5, as the plan says for per-page extraction; override with EXTRACT_MODEL after comparing on real pages. */
const MODEL = process.env.EXTRACT_MODEL || "claude-haiku-5-5";
/** About 40k tokens of page text; event listings fit well inside this. */
export const MAX_CHARS = 160_000;

const ExtractedEvent = z.object({
  title: z.string(),
  /** Local Philadelphia time, "YYYY-MM-DDTHH:MM", or "YYYY-MM-DD" when no time is shown. */
  start: z.string(),
  end: z.string().nullable(),
  url: z.string().nullable(),
  venueName: z.string().nullable(),
  address: z.string().nullable(),
  priceMin: z.number().nullable(),
  priceMax: z.number().nullable(),
  soldOutOrCancelled: z.enum(["no", "sold_out", "cancelled", "postponed"]),
  description: z.string().nullable(),
});
export type ExtractedEvent = z.infer<typeof ExtractedEvent>;

const Output = z.object({ events: z.array(ExtractedEvent) });

export type ExtractInput = { pageUrl: string; venueName: string; text: string; today: Date };

/**
 * Ask Claude to list the events on a rendered page that has no structured data.
 * The plan's last resort: it costs a model call per page, so adapters try JSON-LD first.
 * Returns null without credentials (ANTHROPIC_API_KEY).
 */
export async function extractEventsWithLlm(input: ExtractInput, client?: Pick<Anthropic, "messages">): Promise<ExtractedEvent[] | null> {
  if (!client && !process.env.ANTHROPIC_API_KEY) return null;
  const anthropic = client ?? new Anthropic();
  const text = input.text.slice(0, MAX_CHARS);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", weekday: "long", year: "numeric", month: "2-digit", day: "2-digit" }).format(input.today);

  const response = await anthropic.messages.parse({
    model: MODEL,
    max_tokens: 16000,
    output_config: { effort: "low", format: zodOutputFormat(Output) },
    system:
      "You read the text of an event listings web page and return the events it lists, exactly as the page states them. " +
      "Never invent an event, a date or a price. Skip anything that is not a dated public event (gift cards, memberships, " +
      "past-events archives, navigation). Dates are local Philadelphia time. When the page omits the year, use the next " +
      "occurrence on or after today. Use null for anything the page does not say. Keep descriptions under 200 characters " +
      "and in your own words.",
    messages: [
      {
        role: "user",
        content:
          `Today is ${today}. Page: ${input.pageUrl} (venue: ${input.venueName}). ` +
          `Links appear as [text](url); use the event's own link for url.\n\n<page>\n${text}\n</page>`,
      },
    ],
  });
  if (response.stop_reason === "refusal") throw new Error(`extraction refused (${response.stop_details?.category ?? "no category"})`);
  if (response.stop_reason === "max_tokens") throw new Error("extraction hit max_tokens; split the page");
  const events = response.parsed_output?.events ?? [];
  // Drop anything whose title isn't on the page: a cheap guard against made-up events.
  const pageTokens = new Set(titleTokens(text));
  return events.filter((e) => {
    const tokens = titleTokens(e.title);
    return tokens.length > 0 && tokens.filter((t) => pageTokens.has(t)).length / tokens.length >= 0.8;
  });
}
