import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { getReviews, REVIEWS_CHANGED, type ProductReview } from "../services/api";
import { useAutoRefresh } from "./useAutoRefresh";

export type PendingReview = ProductReview & { product_name: string };

// Customer reviews that still wait for approval, newest first.
export function usePendingReviews() {
  const { can } = useAuth();
  const allowed = can("products");
  const [reviews, setReviews] = useState<PendingReview[]>([]);

  const load = useCallback(() => {
    if (!allowed) return;
    getReviews({ status: "pending" })
      .then((res) => setReviews(res.data.data || []))
      .catch((error) => console.error("Failed to load review notifications:", error));
  }, [allowed]);

  useEffect(() => {
    load();
    window.addEventListener(REVIEWS_CHANGED, load);
    return () => window.removeEventListener(REVIEWS_CHANGED, load);
  }, [load]);
  useAutoRefresh(load);

  return { allowed, reviews };
}
