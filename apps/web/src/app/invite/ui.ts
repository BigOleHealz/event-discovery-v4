/** Shared by the invite and account pages: full width and 48 px tall on phones, so they are easy to tap. */
const BASE = "flex min-h-12 w-full items-center justify-center rounded-xl px-4 text-center text-base font-semibold disabled:opacity-50 md:min-h-11 md:text-sm";

export const PRIMARY = `${BASE} bg-neutral-900 text-white hover:bg-neutral-700 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-300`;
export const SECONDARY = `${BASE} border border-neutral-400 hover:bg-neutral-100 dark:border-neutral-600 dark:hover:bg-neutral-800`;
export const DANGER = `${BASE} bg-red-700 text-white hover:bg-red-800`;
export const CARD = "rounded-xl border border-neutral-300 dark:border-neutral-700";
export const MUTED = "text-neutral-600 dark:text-neutral-400";
