"use client";

import { MAX_ARTIST_NAME, type UpcomingArtist } from "@event-discovery/db/types";
import { useEffect, useId, useState } from "react";
import { formatDay } from "./event-format";

const ROW =
  "flex min-h-11 w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-neutral-100 focus-visible:bg-neutral-100 md:min-h-8 md:py-1 md:text-xs dark:hover:bg-neutral-800 dark:focus-visible:bg-neutral-800";

/** The artists someone likes, and a box to add more. Typing offers artists with a show coming up; any other name can be added too. */
export function ArtistPicker({
  artists,
  error,
  onAdd,
  onRemove,
}: {
  artists: string[];
  error: string | null;
  onAdd: (name: string) => void;
  onRemove: (name: string) => void;
}) {
  const [text, setText] = useState("");
  const [found, setFound] = useState<UpcomingArtist[]>([]);
  const inputId = useId();
  const typed = text.replace(/\s+/g, " ").trim();

  useEffect(() => {
    if (!typed) return;
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/artists?${new URLSearchParams({ q: typed })}`, { signal: ctrl.signal })
        .then((r) => (r.ok ? (r.json() as Promise<{ artists: UpcomingArtist[] }>) : { artists: [] }))
        .then((r) => setFound(r.artists))
        // Suggestions are a help only: the typed name can always be added.
        .catch(() => {});
    }, 200);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [typed]);

  const has = (name: string) => artists.some((a) => a.toLowerCase() === name.toLowerCase());
  // The last answers stay up while the next ones load, so the list doesn't flicker.
  const suggestions = typed ? found.filter((a) => !has(a.name)) : [];
  const offerTyped = typed !== "" && !has(typed) && !suggestions.some((a) => a.name.toLowerCase() === typed.toLowerCase());

  function add(name: string) {
    setText("");
    setFound([]);
    if (name && !has(name)) onAdd(name);
  }

  return (
    <form
      className="mt-3"
      data-testid="artist-picker"
      onSubmit={(e) => {
        e.preventDefault();
        add(typed);
      }}
    >
      <label htmlFor={inputId} className="block font-semibold">
        Bands and artists you like
      </label>
      {artists.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-2 md:gap-1.5">
          {artists.map((name) => (
            <li key={name} className="max-w-full">
              <button
                type="button"
                onClick={() => onRemove(name)}
                aria-label={`Remove ${name}`}
                className="flex min-h-11 max-w-full items-center gap-2 rounded-full border border-neutral-900 bg-neutral-900 px-4 text-sm text-white md:min-h-0 md:px-2.5 md:py-1 md:text-xs dark:border-neutral-100 dark:bg-neutral-100 dark:text-neutral-900"
              >
                <span className="truncate">{name}</span>
                <span aria-hidden>×</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <input
        id={inputId}
        type="text"
        enterKeyHint="done"
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="words"
        maxLength={MAX_ARTIST_NAME}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Add a band or artist"
        className="mt-2 h-11 w-full rounded-full border bg-white px-4 text-base md:h-8 md:px-3 md:text-xs dark:bg-neutral-900"
      />
      {(suggestions.length > 0 || offerTyped) && (
        // In the page rather than floating, because the phone sheet would cut a floating list off.
        <ul className="mt-1 overflow-hidden rounded-2xl border" aria-label="Suggestions">
          {suggestions.map((a) => (
            <li key={a.name} className="border-b last:border-b-0">
              <button type="button" className={ROW} onClick={() => add(a.name)}>
                <span className="min-w-0 truncate">{a.name}</span>
                <span className="shrink-0 text-xs text-neutral-600 dark:text-neutral-400">Next show {formatDay(a.nextStartsAt)}</span>
              </button>
            </li>
          ))}
          {offerTyped && (
            <li>
              <button type="submit" className={ROW}>
                <span className="min-w-0 truncate">
                  Add <strong>{typed}</strong>
                </span>
              </button>
            </li>
          )}
        </ul>
      )}
      {error && (
        <p className="mt-2 text-xs text-red-600 dark:text-red-400" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
