export type ParsedLocation = {
  name: string;
  address?: string;
  city?: string;
  region?: string;
  postalCode?: string;
};

/**
 * Split a free-text location such as Google Calendar's
 * "LOVE Park, 1599 John F Kennedy Blvd, Philadelphia, PA 19102, USA" into parts.
 * When the text starts with a street number there is no place name, so the
 * street address doubles as the name.
 */
export function parseLocationText(text: string): ParsedLocation | null {
  const parts = text
    .replace(/\s+/g, " ")
    .split(/\s*,\s*/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (!parts.length) return null;
  if (/^(usa|united states)$/i.test(parts.at(-1)!)) parts.pop();

  let region: string | undefined;
  let postalCode: string | undefined;
  const stateZip = /^([A-Z]{2})(?:\s+(\d{5})(?:-\d{4})?)?$/.exec(parts.at(-1) ?? "");
  if (stateZip && parts.length > 1) {
    region = stateZip[1];
    postalCode = stateZip[2];
    parts.pop();
  }
  const city = region && parts.length > 1 ? parts.pop() : undefined;

  const streetIdx = parts.findIndex((p) => /^\d+[A-Za-z]?\s+\S/.test(p));
  if (streetIdx === 0) {
    return { name: parts[0]!, address: parts.join(", "), city, region, postalCode };
  }
  const name = parts[0]!;
  const address = streetIdx > 0 ? parts.slice(streetIdx).join(", ") : parts.slice(1).join(", ") || undefined;
  return { name, address, city, region, postalCode };
}
