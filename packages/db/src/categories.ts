/**
 * The single list of event categories. "Type" and "category" are the same thing
 * in this app. Colours are used for map pins and filter chips.
 *
 * Changing ids here needs a migration of existing events; adding one only needs
 * `pnpm db:seed:reference` (it upserts categories).
 */
export const CATEGORIES = [
  { id: "music", name: "Music", color: "#7c3aed" },
  { id: "nightlife", name: "Nightlife", color: "#db2777" },
  { id: "arts-theatre", name: "Arts & theatre", color: "#dc2626" },
  { id: "comedy", name: "Comedy", color: "#ea580c" },
  { id: "film", name: "Film", color: "#a16207" },
  { id: "food-drink", name: "Food & drink", color: "#ca8a04" },
  { id: "sports", name: "Sports", color: "#16a34a" },
  { id: "outdoors-fitness", name: "Outdoors & fitness", color: "#059669" },
  { id: "family", name: "Family & kids", color: "#0891b2" },
  { id: "community", name: "Community", color: "#2563eb" },
  { id: "education-talks", name: "Talks & learning", color: "#4f46e5" },
  { id: "tech-business", name: "Tech & business", color: "#475569" },
  { id: "festivals-fairs", name: "Festivals & fairs", color: "#be185d" },
  { id: "other", name: "Other", color: "#6b7280" },
] as const;

export type CategoryId = (typeof CATEGORIES)[number]["id"];

export const CATEGORY_IDS = CATEGORIES.map((c) => c.id) as [CategoryId, ...CategoryId[]];

const byId = new Map<string, (typeof CATEGORIES)[number]>(CATEGORIES.map((c) => [c.id, c]));

export function categoryColor(id: string): string {
  return byId.get(id)?.color ?? "#6b7280";
}

export function categoryName(id: string): string {
  return byId.get(id)?.name ?? "Other";
}

export function isCategoryId(id: string): id is CategoryId {
  return byId.has(id);
}
