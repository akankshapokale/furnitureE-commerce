export interface SavedItem {
  id: number;
  name: string;
  category: string;
  price: number;
  image: string;
}

/**
 * Items kept in this browser. Returns null when nothing can be read, so that callers keep what they
 * have in memory. Only entries that cannot be shown at all are skipped; a missing category or photo
 * must not make a saved product disappear.
 */
export const readSavedItems = (key: string): (SavedItem & Record<string, unknown>)[] | null => {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
    if (!Array.isArray(parsed)) return null;

    return parsed.flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const id = Number(item.id);
      const price = Number(item.price);
      if (!Number.isInteger(id) || id <= 0 || typeof item.name !== "string" || item.price == null || !Number.isFinite(price)) return [];
      return [{
        ...item,
        id,
        price,
        category: typeof item.category === "string" ? item.category : "Furniture",
        image: typeof item.image === "string" ? item.image : "",
      }];
    });
  } catch {
    return null;
  }
};

/** Calls back when another tab changed the saved items, or when this tab becomes active again. */
export const onSavedItemsChanged = (key: string, reload: () => void) => {
  const onStorage = (event: StorageEvent) => {
    if (event.key === key) reload();
  };
  const onVisible = () => {
    if (document.visibilityState === "visible") reload();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener("pageshow", onVisible);
  document.addEventListener("visibilitychange", onVisible);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener("pageshow", onVisible);
    document.removeEventListener("visibilitychange", onVisible);
  };
};
