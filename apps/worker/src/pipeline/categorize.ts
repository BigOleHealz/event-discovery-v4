import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { CATEGORIES, CATEGORY_IDS, type CategoryId } from "@event-discovery/db/categories";
import { z } from "zod";

/** Ordered keyword rules; first match wins. Tested against titles plus a little description. */
const RULES: [CategoryId, RegExp][] = [
  ["comedy", /\b(comedy|comedian|stand[- ]?up|improv|open mic comedy|roast)\b/i],
  ["family", /\b(kids?|children'?s?|family|storytime|story time|toddlers?|preschool|puppet|santa|easter egg|after[- ]school|day[- ]off camp|summer camp|nature nook|school['’]s out)\b/i],
  ["festivals-fairs", /\b(festival|fest|fair|parade|carnival|block party|holiday market|christmas village|flea market)\b/i],
  ["food-drink", /\b(food|beer|wine|tasting|brunch|dinner|cocktail|brew|bbq|chef|cook(ing)?|culinary|happy hour)\b/i],
  ["sports", /\b(vs\.?|versus|game day|marathon|5k|10k|half marathon|tournament|76ers|eagles|phillies|flyers|union|wrestling|boxing|ufc)\b/i],
  ["outdoors-fitness", /\b(yoga|run club|bike ride|hike|hiking|tai chi|zumba|fitness|bootcamp|walking tour|nature walk|kayak|skating|ice rink|bird(ing)?|bird count|nature)\b/i],
  ["film", /\b(film|movie|screening|cinema|documentary)\b/i],
  ["tech-business", /\b(startup|founders?|networking|tech|hackathon|ai\b|developer|webinar|entrepreneur|pitch night|career fair)\b/i],
  ["nightlife", /\b(dj|dance party|club night|rave|drag|burlesque|karaoke|after ?party|late night|techno|house music)\b/i],
  ["education-talks", /\b(lecture|talk|author|book (club|signing|launch)|reading|workshop|classes|class(?! of)|seminar|panel|discussion|course|lesson|tutoring|esl|conversation group)\b/i],
  ["arts-theatre", /\b(theat(er|re)|musical|play|opera|ballet|dance|orchestra|symphony|exhibit(ion)?|gallery|museum|art show|poetry|broadway)\b/i],
  ["music", /\b(concert|live music|band|jazz|blues|choir|quartet|recital|tour|album|acoustic|hip[- ]hop|rock|punk|metal|folk|singer)\b/i],
  ["community", /\b(volunteer|day of service|workday|clean[- ]?up|community|town hall|meetup|support group|cleanup|farmers'? market|vigil|rally)\b/i],
];

/**
 * Category for an event at a known venue. Band names trip keyword rules ("Cannibal Kids" is not
 * a family show), so a venue can limit which rule matches may override its default.
 */
export function categoryAtVenue(
  venue: { categoryId?: CategoryId; defaultCategoryId?: CategoryId; ruleCategories?: CategoryId[] },
  title: string,
  description?: string,
): CategoryId | undefined {
  if (venue.categoryId) return venue.categoryId;
  const rule = categorizeByRules(title, description);
  if (rule && (!venue.ruleCategories || venue.ruleCategories.includes(rule))) return rule;
  return venue.defaultCategoryId;
}

/** Cheap first pass: keyword rules. Returns undefined when nothing matches. */
export function categorizeByRules(title: string, description?: string): CategoryId | undefined {
  for (const [id, re] of RULES) if (re.test(title)) return id;
  if (description) {
    const head = description.slice(0, 200);
    for (const [id, re] of RULES) if (re.test(head)) return id;
  }
  return undefined;
}

export type Classifiable = { key: string; title: string; description?: string; venueName?: string };

/** Haiku 5.5, as the plan says: the cheapest model, called only for events the rules can't place. */
const MODEL = process.env.CATEGORY_MODEL || "claude-haiku-5-5";
const BATCH = 25;

const Output = z.object({
  results: z.array(z.object({ key: z.string(), category: z.enum(CATEGORY_IDS) })),
});

/**
 * Classify events with Claude, in batches of 25. Returns a map key → category.
 * Without credentials (ANTHROPIC_API_KEY) it returns an empty map and the
 * caller falls back to "other".
 */
export async function categorizeWithLlm(items: Classifiable[], log: (m: string) => void): Promise<Map<string, CategoryId>> {
  const result = new Map<string, CategoryId>();
  if (!items.length || !process.env.ANTHROPIC_API_KEY) return result;
  const client = new Anthropic();
  const categoryList = CATEGORIES.map((c) => `- ${c.id}: ${c.name}`).join("\n");

  for (let i = 0; i < items.length; i += BATCH) {
    const batch = items.slice(i, i + BATCH);
    const lines = batch.map((e) =>
      JSON.stringify({ key: e.key, title: e.title, venue: e.venueName, description: e.description?.slice(0, 300) }),
    );
    try {
      const response = await client.messages.parse({
        model: MODEL,
        max_tokens: 4000,
        output_config: { effort: "low", format: zodOutputFormat(Output) },
        system:
          "You sort Philadelphia event listings into exactly one category each for a map app. " +
          "Pick the category a person browsing the map would expect. Use \"other\" only when none fits.\n\n" +
          `Categories:\n${categoryList}`,
        messages: [{ role: "user", content: `Classify each event (one JSON object per line). Return every key.\n\n${lines.join("\n")}` }],
      });
      if (response.stop_reason === "refusal") {
        log(`classifier refused a batch (${response.stop_details?.category ?? "no category"})`);
        continue;
      }
      for (const r of response.parsed_output?.results ?? []) result.set(r.key, r.category);
    } catch (err) {
      if (err instanceof Anthropic.AuthenticationError) {
        log("classifier: ANTHROPIC_API_KEY was rejected; skipping LLM categories");
        return result;
      }
      if (err instanceof Anthropic.APIError) log(`classifier batch failed: ${err.status} ${err.message}`);
      else log(`classifier batch failed: ${(err as Error).message}`);
    }
  }
  return result;
}
