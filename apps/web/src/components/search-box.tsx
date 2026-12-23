"use client";

import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { hasKeywords, MAX_KEYWORDS_LENGTH } from "@/lib/filters";
import { PLACE_MESSAGES } from "@/lib/places";
import type { SearchPlace } from "./filters-panel";

const CHOICE =
  "flex min-h-12 w-full items-center gap-3 px-4 py-2 text-left hover:bg-neutral-100 focus-visible:bg-neutral-100 md:min-h-10 md:text-sm dark:hover:bg-neutral-800 dark:focus-visible:bg-neutral-800";
const ICON = "h-5 w-5 shrink-0 text-neutral-500 dark:text-neutral-400";

/**
 * One box for both kinds of search. Typing offers two named choices: find events with these words
 * (also what Enter does), or move the map to the place with this name.
 */
export function SearchBox({
  keywords,
  onSearchEvents,
  onSearchPlace,
  onNotice,
}: {
  /** The keyword search in effect, "" for none. */
  keywords: string;
  onSearchEvents: (keywords: string) => void;
  onSearchPlace: SearchPlace;
  onNotice: (message: string | null) => void;
}) {
  const [text, setText] = useState(keywords);
  const [open, setOpen] = useState(false);
  // The search can also be changed from outside the box, for example from the empty list.
  const [shown, setShown] = useState(keywords);
  if (shown !== keywords) {
    setShown(keywords);
    if (keywords) setText(keywords);
  }
  const inputRef = useRef<HTMLInputElement>(null);
  const choicesId = useId();
  // On a slow connection people type before the page is ready to listen, and React would then empty the box.
  // Pressing Enter that early makes the browser submit the form itself, which loads the page again with `?q=`.
  const pickUpEarlyWords = useEffectEvent(() => {
    const input = inputRef.current;
    const submitted = new URLSearchParams(window.location.search).get("q")?.trim() ?? "";
    if (submitted) {
      window.history.replaceState(null, "", "/");
      if (hasKeywords(submitted)) onSearchEvents(submitted.slice(0, MAX_KEYWORDS_LENGTH));
    } else if (input?.value) {
      setText(input.value);
      setOpen(document.activeElement === input);
    }
  });
  useEffect(() => {
    void (async () => pickUpEarlyWords())();
  }, []);
  const typed = text.trim();
  const choosing = open && hasKeywords(typed);

  function done() {
    setOpen(false);
    inputRef.current?.blur(); // puts the keyboard away
  }
  function searchEvents() {
    if (!hasKeywords(typed)) return;
    onNotice(null);
    onSearchEvents(typed);
    done();
  }
  async function goToPlace() {
    done();
    onNotice("Searching…");
    const status = await onSearchPlace(typed);
    onNotice(status === "found" ? null : PLACE_MESSAGES[status]);
  }
  function clear() {
    setText("");
    onNotice(null);
    onSearchEvents("");
    inputRef.current?.focus();
  }

  return (
    <form
      role="search"
      className="pointer-events-auto relative min-w-0 flex-1"
      onSubmit={(e) => {
        e.preventDefault();
        searchEvents();
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && choosing) {
          e.preventDefault(); // Escape would otherwise also empty the box
          setOpen(false);
        }
      }}
    >
      <input
        ref={inputRef}
        type="search"
        name="q"
        enterKeyHint="search"
        autoComplete="off"
        maxLength={MAX_KEYWORDS_LENGTH}
        value={text}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          setText(e.target.value);
          setOpen(true);
          onNotice(null);
          if (!e.target.value) onSearchEvents("");
        }}
        placeholder="Search events or places"
        aria-label="Search events or places"
        aria-controls={choosing ? choicesId : undefined}
        className="h-11 w-full rounded-full border bg-white pr-11 pl-4 text-base shadow-sm md:h-9 md:text-sm md:shadow-none dark:bg-neutral-900 [&::-webkit-search-cancel-button]:hidden"
      />
      {text && (
        <button
          type="button"
          onClick={clear}
          aria-label="Clear search"
          className="absolute top-0 right-0 flex h-11 w-11 items-center justify-center text-xl text-neutral-600 md:h-9 md:w-9 dark:text-neutral-300"
        >
          <span aria-hidden>×</span>
        </button>
      )}
      {choosing && (
        // Safari doesn't focus a tapped button, so without this the blur would remove the choice before the tap lands.
        <div
          id={choicesId}
          onPointerDown={(e) => e.preventDefault()}
          onMouseDown={(e) => e.preventDefault()}
          className="absolute inset-x-0 top-full z-30 mt-1 overflow-hidden rounded-2xl border bg-white shadow-lg dark:bg-neutral-900"
        >
          <button type="submit" className={CHOICE}>
            <svg viewBox="0 0 24 24" className={ICON} fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
              <circle cx="11" cy="11" r="6" />
              <path d="m20 20-4.5-4.5" />
            </svg>
            <span className="min-w-0 truncate">
              Find events: <strong>{typed}</strong>
            </span>
          </button>
          <button type="button" onClick={goToPlace} className={`${CHOICE} border-t`}>
            <svg viewBox="0 0 24 24" className={ICON} fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
              <path d="M12 21s7-6.5 7-11.5a7 7 0 0 0-14 0C5 14.5 12 21 12 21Z" />
              <circle cx="12" cy="9.5" r="2.5" />
            </svg>
            <span className="min-w-0 truncate">
              Go to place: <strong>{typed}</strong>
            </span>
          </button>
        </div>
      )}
    </form>
  );
}
