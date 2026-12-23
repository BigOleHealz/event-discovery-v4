import { describe, expect, it } from "vitest";
import { artistsOf } from "../src/pipeline/artists";

const music = (title: string, performers?: string[]) => artistsOf({ title, performers, categoryId: "music" });

describe("artistsOf", () => {
  // Titles from the import of 23 Dec 2026, unless marked.
  it.each<[string, string[]]>([
    ["Dinosaur Jr.", ["Dinosaur Jr."]],
    ["An Evening With Yo La Tengo", ["Yo La Tengo"]],
    ["Cleo Reed: When the Sun Goes Down Tour", ["Cleo Reed"]],
    ["RICKY GREY PRESENTS: ERROL HOLDEN LIVE AT CITY WINERY PHILADELPHIA", ["ERROL HOLDEN"]],
    ["moe. (Run 1)", ["moe."]],
    ["Pianist Brandon Goldberg & His Trio", ["Brandon Goldberg"]],
    ["Hurray For The Riff Raff", ["Hurray For The Riff Raff"]],
    ["SPIRIT OF THE BEEHIVE", ["SPIRIT OF THE BEEHIVE"]],
    ["Earth, Wind & Fire", ["Earth, Wind & Fire"]], // made up
    ["Iron & Wine", ["Iron & Wine"]], // made up
  ])("reads one act from %s", (title, names) => expect(music(title)).toEqual(names));

  it.each<[string, string[]]>([
    ["Marcy Playground + Wheatus", ["Marcy Playground", "Wheatus"]],
    ["Colin Hay with Chris Trapper", ["Colin Hay", "Chris Trapper"]],
    ["SOAK x Land of Talk", ["SOAK", "Land of Talk"]],
    ["Submersion NYE 2026 w/ Mickman, Thought Process, Schmoop & more!", ["Submersion", "Mickman", "Thought Process", "Schmoop"]],
    ["Andy Falco & Travis Book (of The Infamous Stringdusters) Play Garcia", ["Andy Falco & Travis Book", "Andy Falco", "Travis Book"]],
  ])("reads every act on the bill of %s", (title, names) => expect(music(title)).toEqual(names));

  it.each<[string, string[]]>([
    ["TELL ME LIES a Celebration of Fleetwood Mac", []],
    ["The Music of Tom Verlaine", []],
    ["Dave Matthews Tribute Band", []],
    ["Splintered Sunlight: Grateful Dead Tribute", ["Splintered Sunlight"]],
    ["York Street Hustle plays Amy Winehouse", ["York Street Hustle"]],
    ["Crystal Ship: Tribute to the Doors + Who's Next: Tribute to the Who", ["Crystal Ship", "Who's Next"]],
    ['The Royal Scam "A Steely Dan Tribute"', ["The Royal Scam"]],
    ["The REvival: A Tribute to the Music of Tony Toni Tone' feat. B Golden", ["The REvival", "B Golden"]],
    ["Dead (MCR Tribute) ~ Y2K(Linkin Park Tribute)", []],
    // Made up:
    ["A Tribute to Nirvana + Pearl Jam", []],
    ["The Beatles: A Tribute", []],
    ["Elton John: The Elton John Experience", []],
    ["Nirvana + Pearl Jam Tribute", []],
  ])("never takes the honoured artist from %s", (title, names) => expect(music(title)).toEqual(names));

  it("adds the performers a source names, but not for the artist a tribute honours", () => {
    expect(music("Haken", ["with Thank You Scientist, Einar Solberg"])).toEqual(["Haken", "Thank You Scientist", "Einar Solberg"]);
    expect(music("Badfish: A Tribute to Sublime", ["Badfish", "Sublime"])).toEqual(["Badfish"]);
    expect(music("Windhand", ["Organization"])).toEqual(["Windhand"]);
    expect(music("GoGo Penguin", ["GOGO PENGUIN"])).toEqual(["GoGo Penguin"]);
  });

  it("reads titles for music only, and nothing for theatre, film and sports", () => {
    expect(artistsOf({ title: "Emo Night", categoryId: "nightlife" })).toEqual([]);
    expect(artistsOf({ title: "Bill Bellamy", performers: ["Bill Bellamy"], categoryId: "comedy" })).toEqual(["Bill Bellamy"]);
    expect(artistsOf({ title: "Chicago", performers: ["Chicago"], categoryId: "arts-theatre" })).toEqual([]);
  });
});
