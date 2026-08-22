import { useEffect, useState } from "react";

/** Live match for a media query. The breakpoint where the shell changes shape. */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setMatches(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [query]);
  return matches;
}

/** Below this the app is a different shape, not a narrower page. */
export const useIsDesktop = () => useMediaQuery("(min-width: 960px)");
