import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { CUSTOM_REQUESTS_CHANGED, getCustomSizeRequests, type CustomSizeRequestRecord } from "../services/api";
import { useAutoRefresh } from "./useAutoRefresh";

export type CustomRequestAlert = {
  key: string;
  request: CustomSizeRequestRecord;
  kind: "new" | "accepted" | "rejected";
  at: string;
};

const RECENT_MS = 30 * 24 * 60 * 60 * 1000;

const readSeen = (storageKey: string): string[] => {
  try {
    const seen = JSON.parse(localStorage.getItem(storageKey) || "[]");
    return Array.isArray(seen) ? seen : [];
  } catch {
    return [];
  }
};

// Requests that wait for review, and customer decisions this user has not opened yet, newest first.
export function useCustomRequestAlerts() {
  const { can, user } = useAuth();
  const allowed = can("orders");
  const storageKey = `custom-request-alerts-seen:${user?.id ?? ""}`;
  const [requests, setRequests] = useState<CustomSizeRequestRecord[]>([]);
  const [loadedAt, setLoadedAt] = useState(0);
  const [seen, setSeen] = useState<string[]>(() => readSeen(storageKey));

  const load = useCallback(() => {
    if (!allowed) return;
    getCustomSizeRequests()
      .then((res) => {
        setRequests(res.data.data || []);
        setLoadedAt(Date.now());
      })
      .catch((error) => console.error("Failed to load custom size notifications:", error));
  }, [allowed]);

  useEffect(() => {
    load();
    window.addEventListener(CUSTOM_REQUESTS_CHANGED, load);
    return () => window.removeEventListener(CUSTOM_REQUESTS_CHANGED, load);
  }, [load]);
  useAutoRefresh(load);

  const alerts: CustomRequestAlert[] = requests
    .flatMap((request): CustomRequestAlert[] => {
      if (request.status === "Pending") {
        return [{ key: `${request.id}:new`, request, kind: "new", at: request.created_at }];
      }
      const at = request.customer_decided_at;
      if (!request.customer_decision || !at || loadedAt - new Date(at).getTime() > RECENT_MS) return [];
      const key = `${request.id}:${at}`;
      return seen.includes(key) ? [] : [{ key, request, kind: request.customer_decision === "Accepted" ? "accepted" : "rejected", at }];
    })
    .sort((a, b) => b.at.localeCompare(a.at));

  // New requests stay until they are reviewed; a decision only needs to be read.
  const markSeen = (alert: CustomRequestAlert) => {
    if (alert.kind === "new") return;
    const next = [...readSeen(storageKey), alert.key].slice(-200);
    localStorage.setItem(storageKey, JSON.stringify(next));
    setSeen(next);
  };

  return { allowed, alerts, markSeen };
}
