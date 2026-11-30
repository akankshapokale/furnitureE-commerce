import { API_URL } from "../auth/authContext";

/** Resolve CMS media paths against the backend that serves uploaded files. */
export const resolveCmsImage = (value: unknown): string | null => {
  if (typeof value !== "string") return null;

  const path = value.trim();
  if (!path) return null;
  if (/^(?:https?:|data:|blob:|\/\/)/i.test(path)) return path;

  // CMS uploads are stored and served by the backend. They are not part of the
  // frontend deployment, so resolving them against the site origin returns the
  // SPA fallback page instead of the image. Accept paths with or without the
  // filesystem-only `public/` prefix used by some CMS records.
  const backendPath = path.replace(/^\/+/, "").replace(/^public\//i, "");
  if (/^uploads(?:\/|$)/i.test(backendPath)) return `${API_URL}/${backendPath}`;
  if (/^(?:storage|media)(?:\/|$)/i.test(backendPath)) return `${API_URL}/${backendPath}`;

  // Keep site-owned assets such as `/images-webp/...` on the frontend origin.
  return path;
};
