import { useEffect } from "react";

const REFRESH_MS = 30_000;

// Keeps a page's figures live: reloads every 30 seconds while the tab is visible.
// `refresh` must be stable (useCallback) and should not show a loading state.
export function useAutoRefresh(refresh: () => void) {
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [refresh]);
}
