import { decode } from "he";

/** Every JSON-LD node on a page, with @graph and nested arrays flattened. */
export function extractJsonLd(html: string): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  const re = /<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi;
  for (const m of html.matchAll(re)) {
    const body = m[1]!.trim().replace(/^<!\[CDATA\[|\]\]>$/g, "");
    let data: unknown;
    try {
      data = JSON.parse(body);
    } catch {
      try {
        // Some themes HTML-escape the JSON or leave raw control characters in strings.
        data = JSON.parse(decode(body).replace(/[\u0000-\u001f]+/g, " "));
      } catch {
        continue;
      }
    }
    flatten(data, out);
  }
  return out;
}

function flatten(node: unknown, out: Record<string, unknown>[]) {
  if (Array.isArray(node)) return node.forEach((n) => flatten(n, out));
  if (!node || typeof node !== "object") return;
  const obj = node as Record<string, unknown>;
  if (Array.isArray(obj["@graph"])) flatten(obj["@graph"], out);
  out.push(obj);
  // ItemList pages wrap events: itemListElement[].item
  if (Array.isArray(obj.itemListElement)) {
    for (const el of obj.itemListElement) {
      const item = (el as Record<string, unknown>)?.item;
      flatten(item ?? el, out);
    }
  }
  // Some sites nest a list of events under a Place or Organization.
  for (const key of ["event", "events", "subEvent"]) if (obj[key]) flatten(obj[key], out);
}

const EVENT_TYPES = new Set([
  "event", "businessevent", "childrensevent", "comedyevent", "courseinstance", "danceevent", "deliveryevent",
  "educationevent", "eventseries", "exhibitionevent", "festival", "foodevent", "hackathon", "literaryevent",
  "musicevent", "publicationevent", "saleevent", "screeningevent", "socialevent", "sportsevent",
  "theaterevent", "visualartsevent",
]);

export function types(node: Record<string, unknown>): string[] {
  const t = node["@type"];
  return (Array.isArray(t) ? t : [t]).filter((x): x is string => typeof x === "string").map((x) => x.replace(/^.*[/#]/, "").toLowerCase());
}

export function isEventNode(node: Record<string, unknown>): boolean {
  return types(node).some((t) => EVENT_TYPES.has(t)) && typeof node.startDate === "string";
}

/** First string in a schema.org value that may be a string, object with name/url, or array. */
export function str(value: unknown, key: "name" | "url" | "@id" = "name"): string | undefined {
  if (typeof value === "string") return value.trim() || undefined;
  if (typeof value === "number") return String(value);
  if (Array.isArray(value)) {
    for (const v of value) {
      const s = str(v, key);
      if (s) return s;
    }
    return undefined;
  }
  if (value && typeof value === "object") {
    const v = (value as Record<string, unknown>)[key];
    return typeof v === "string" ? v.trim() || undefined : undefined;
  }
  return undefined;
}
