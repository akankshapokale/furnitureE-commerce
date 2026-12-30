import type { ButtonHTMLAttributes } from "react";

interface StatCardProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  // The card's records are the ones the list below currently shows.
  active?: boolean;
}

// A summary card that filters (or opens) the records behind its number.
const StatCard = ({ active = false, className = "", ...props }: StatCardProps) => (
  <button
    type="button"
    aria-pressed={active}
    className={`flex w-full cursor-pointer flex-col items-stretch justify-start text-left transition-colors hover:border-green-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-600 ${className} ${active ? "ring-1 ring-green-600" : ""}`}
    {...props}
  />
);

export default StatCard;
