/**
 * Remembers, across the trip to Google, that someone tapped "Sign in with Google and go".
 * It lives in the tab's session storage and not in the address, because a link that
 * carried it could make anyone who opens it accept an invite they never agreed to.
 */
const KEY = "invite-intent";
const MAX_AGE_MS = 10 * 60_000;

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function saveIntent(store: Store, token: string, now = Date.now()) {
  store.setItem(KEY, JSON.stringify({ token, at: now }));
}

export function clearIntent(store: Store) {
  store.removeItem(KEY);
}

/** True once, if this invite's button was tapped in this tab in the last ten minutes. */
export function takeIntent(store: Store, token: string, now = Date.now()): boolean {
  const raw = store.getItem(KEY);
  store.removeItem(KEY);
  if (!raw) return false;
  try {
    const saved = JSON.parse(raw) as { token?: unknown; at?: unknown };
    return saved.token === token && typeof saved.at === "number" && now - saved.at < MAX_AGE_MS;
  } catch {
    return false;
  }
}
