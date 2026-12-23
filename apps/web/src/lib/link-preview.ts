/** WhatsApp and Signal send a bare "WhatsApp/2"; iMessage names Facebook's and Twitter's fetchers. */
const FETCHERS = /bot\b|crawl|spider|preview|facebookexternalhit|^WhatsApp\/|Google-|GoogleOther/i;

/**
 * True when a messaging app or crawler is reading a page, not a person. Some apps fetch previews with an
 * ordinary browser's user agent, so false means "not that we can tell".
 */
export function isLinkPreview(userAgent: string | null): boolean {
  return !userAgent || FETCHERS.test(userAgent);
}
