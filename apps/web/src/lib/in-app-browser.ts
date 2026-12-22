const NAMED_APPS =
  /Instagram|FBAN|FBAV|FB_IAB|Snapchat|musical_ly|BytedanceWebview|TikTok|LinkedInApp|Twitter|Pinterest|\bLine\/|MicroMessenger/i;

/**
 * True for a browser built into another app, where Google refuses to sign people in.
 * Only some can be told apart from Safari or Chrome, so false means "not that we can tell".
 */
export function isInAppBrowser(userAgent: string | null): boolean {
  if (!userAgent) return false;
  if (NAMED_APPS.test(userAgent)) return true;
  // Android web views say so. On iPhones, real browsers include "Safari/" and bare web views don't.
  return /Android.*; wv\)/.test(userAgent) || (/iPhone|iPad|iPod/.test(userAgent) && !/Safari\//.test(userAgent));
}
