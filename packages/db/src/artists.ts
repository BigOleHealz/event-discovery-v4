/** Letters that Unicode normalisation doesn't split into a base letter and an accent. */
const FOLDED: Record<string, string> = { æ: "ae", œ: "oe", ø: "o", ß: "ss", ł: "l", đ: "d", ð: "d", þ: "th" };

/**
 * The form in which artist names are stored and compared: two names are the same artist when their
 * keys are equal. Ignores case, accents, punctuation, spaces and a leading "The", so "The AC/DC" is
 * "acdc". Always the whole name: "Low" is not "Low Cut Connie".
 */
export function artistKey(name: string): string {
  const lower = name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().trim();
  const words = lower
    .replace(/[æœøßłđðþ]/g, (c) => FOLDED[c]!)
    // Stylised letters: "A$AP", "P!nk".
    .replace(/\$(?=\p{L})/gu, "s")
    .replace(/(?<=\p{L})!(?=\p{L})/gu, "i")
    .replace(/[&+]/g, " and ")
    .replace(/^the\s+(?=\S)/, "");
  // A name with no letters or digits, such as "!!!", is kept as written.
  return words.replace(/[^\p{L}\p{N}]+/gu, "") || lower;
}

/** Most artists one person can add. */
export const MAX_ARTISTS_PER_USER = 200;
