import { eventIdSchema } from "./personal";

export const eventPath = (id: string) => `/events/${id}`;

/** The event id in `/events/<id>`, or null for any other path. */
export function eventIdFromPath(pathname: string): string | null {
  const id = /^\/events\/([^/]+)\/?$/.exec(pathname)?.[1];
  return id && eventIdSchema.safeParse(id).success ? id : null;
}

/** Marks a history entry opened from the list, so closing the event can go back instead of forward. */
const FROM_LIST = "eventFromList";

/** Shows an event's address without a page load. Moving between events keeps one entry, so Back is always the list. */
export function showEventPath(id: string, alreadyOpen: boolean) {
  if (alreadyOpen) {
    window.history.replaceState({ [FROM_LIST]: openedFromList() }, "", eventPath(id));
  } else {
    window.history.pushState({ [FROM_LIST]: true }, "", eventPath(id));
  }
}

/** Returns to the list. An event opened straight from its link has no list behind it, so that adds one. */
export function leaveEventPath() {
  if (openedFromList()) window.history.back();
  else window.history.pushState(null, "", "/");
}

function openedFromList(): boolean {
  return Boolean((window.history.state as Record<string, unknown> | null)?.[FROM_LIST]);
}
