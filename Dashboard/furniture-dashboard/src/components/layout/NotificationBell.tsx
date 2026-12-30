import { useEffect, useRef, useState } from "react";
import { Bell, Star } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import type { PendingReview } from "../../hooks/usePendingReviews";
import type { CustomRequestAlert } from "../../hooks/useCustomRequestAlerts";

const ALERTS = {
  new: { label: "New request", className: "text-amber-700" },
  accepted: { label: "Quotation accepted", className: "text-emerald-700" },
  rejected: { label: "Quotation rejected", className: "text-rose-700" },
};

const formatTime = (value: string) =>
  new Date(value).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

// A null list belongs to a page this user may not open.
type Props = {
  reviews: PendingReview[] | null;
  alerts: CustomRequestAlert[] | null;
  onAlertOpen: (alert: CustomRequestAlert) => void;
};

const NotificationBell = ({ reviews, alerts, onAlertOpen }: Props) => {
  const count = (reviews?.length ?? 0) + (alerts?.length ?? 0);
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  // The product opens as a drawer over the current page, or over the list from another product.
  const background = location.pathname.startsWith("/products/")
    ? { ...location, pathname: "/products", search: "", state: null }
    : location;

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-label={`Notifications: ${count} new`}
        className="relative flex h-10 w-10 items-center justify-center rounded-lg text-gray-600 transition-colors hover:bg-gray-50"
      >
        <Bell className="h-5 w-5" />
        {count > 0 && (
          <span className="absolute right-0.5 top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">
            {count > 99 ? "99+" : count}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-full z-50 mt-2 max-h-[75vh] w-[min(360px,calc(100vw-24px))] overflow-y-auto border border-gray-200 bg-white shadow-lg">
          {alerts && (
            <>
              <p className="border-b border-gray-100 px-4 py-3 text-sm font-semibold text-slate-900">Custom size requests</p>
              {alerts.length === 0 ? (
                <p className="px-4 py-6 text-center text-sm text-slate-500">No new custom size updates.</p>
              ) : (
                <ul className="divide-y divide-gray-100">
                  {alerts.map((alert) => (
                    <li key={alert.key}>
                      <Link
                        to={`/custom-size-requests?request=${alert.request.id}`}
                        onClick={() => {
                          onAlertOpen(alert);
                          setOpen(false);
                        }}
                        className="block px-4 py-3 hover:bg-green-50/50"
                      >
                        <span className="flex items-center justify-between gap-3 text-sm">
                          <strong className="truncate font-semibold text-slate-900">{alert.request.customer_name}</strong>
                          <span className={`shrink-0 text-xs font-semibold ${ALERTS[alert.kind].className}`}>{ALERTS[alert.kind].label}</span>
                        </span>
                        <span className="mt-0.5 block truncate text-xs text-slate-600">{alert.request.product_name}</span>
                        {alert.kind === "rejected" && alert.request.customer_rejection_reason && (
                          <span className="mt-1 line-clamp-2 text-xs text-slate-500">{alert.request.customer_rejection_reason}</span>
                        )}
                        <span className="mt-1 block text-[11px] text-slate-400">{formatTime(alert.at)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
          {reviews && (<>
          <p className="border-y border-gray-100 px-4 py-3 text-sm font-semibold text-slate-900">New customer reviews</p>
          {reviews.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-slate-500">No reviews are waiting for approval.</p>
          ) : (
            <ul className="divide-y divide-gray-100">
              {reviews.map((review) => (
                <li key={review.id}>
                  <Link
                    to={`/products/${review.product_id}?tab=reviews`}
                    state={{ backgroundLocation: background }}
                    onClick={() => setOpen(false)}
                    className="block px-4 py-3 hover:bg-green-50/50"
                  >
                    <span className="flex items-center justify-between gap-3 text-sm">
                      <strong className="truncate font-semibold text-slate-900">{review.reviewer_name}</strong>
                      <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-amber-600">
                        <Star size={12} fill="currentColor" /> {review.rating}/5
                      </span>
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-slate-600">{review.product_name}</span>
                    {review.comment && <span className="mt-1 line-clamp-2 text-xs text-slate-500">{review.comment}</span>}
                    <span className="mt-1 block text-[11px] text-slate-400">
                      {formatTime(review.created_at)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          </>)}
        </div>
      )}
    </div>
  );
};

export default NotificationBell;
