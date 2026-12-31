const calm = "(prefers-reduced-motion: reduce)";

/** Someone looks at the page and does not mind movement. */
export const isWatched = (): boolean => document.visibilityState === "visible" && !matchMedia(calm).matches;
