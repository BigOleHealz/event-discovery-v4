import { describe, expect, it } from "vitest";
import { artistKey } from "./artists";

describe("artistKey", () => {
  it.each([
    ["AC/DC", "acdc"],
    ["The Beatles", "BEATLES"],
    ["L.A. Guns", "LA Guns"],
    ["Beyoncé", "beyonce"],
    ["Æther Realm", "Aether Realm"],
    ["A$AP Rocky", "ASAP Rocky"],
    ["P!nk", "Pink"],
    ["Iron & Wine", "Iron and Wine"],
    ["Guns N’ Roses", "Guns N' Roses"],
    ["blink-182", "Blink 182"],
  ])("treats %s and %s as the same artist", (a, b) => expect(artistKey(a)).toBe(artistKey(b)));

  it.each([
    ["Low", "Low Cut Connie"],
    ["Low", "Lowe"],
    ["Air", "Air Supply"],
    ["Fleetwood Mac", "Fleetwood Mac Tribute"],
  ])("keeps %s and %s apart", (a, b) => expect(artistKey(a)).not.toBe(artistKey(b)));

  it("always gives a key, even for names made of symbols or just The", () => {
    expect(artistKey("!!!")).toBe("!!!");
    expect(artistKey("The The")).toBe("the");
    expect(artistKey("Кино")).toBe("кино");
    expect(artistKey("  ")).toBe("");
  });
});
