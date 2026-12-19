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

/**
 * "1201 Frankford Avenue, Philadelphia" and "1201 N Frankford Ave" are the same building: same
 * house number and street name. Lets a second room at a venue ("Kung Fu Necktie – KFN") or a
 * spelled-out address stay at one venue.
 */
export function sameStreetAddress(a: string, b: string): boolean {
  const key = (s: string) => {
    const m = /^\s*(\d+)\s+(?:(?:n|s|e|w|north|south|east|west)\.?\s+)?([a-z0-9]+)/i.exec(s);
    return m ? `${m[1]} ${m[2]!.toLowerCase()}` : null;
  };
  const ka = key(a);
  return ka !== null && ka === key(b);
}
