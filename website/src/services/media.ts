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

/* ---------- Right-sized images ---------- */

// The API sends cdn_url next to an image that also exists in Cloudinary. Stored paths stay as they
// are (pages match on them); only the <img> request is redirected. Remembered between visits so
// that the cart and wishlist, which keep just the path, benefit as well.
const CDN_KEY = "furniture_cdn_images";

const readCdnUrls = (): Map<string, string> => {
  try {
    return new Map(JSON.parse(localStorage.getItem(CDN_KEY) || "[]"));
  } catch {
    return new Map();
  }
};

const cdnUrls = readCdnUrls();

const cdnKey = (src: string) => {
  const path = src.startsWith(`${API_URL}/`) ? src.slice(API_URL.length) : src;
  return `/${path.split(/[?#]/)[0].replace(/^\/+/, "").replace(/^public\//i, "")}`;
};

type WithCdnUrl = { image_url?: string | null; cdn_url?: string; images?: WithCdnUrl[] };

export const rememberCdnUrls = (rows: WithCdnUrl[]) => {
  const before = cdnUrls.size;
  for (const row of rows) {
    for (const image of [row, ...(row.images ?? [])]) {
      if (image.image_url && image.cdn_url) cdnUrls.set(cdnKey(image.image_url), image.cdn_url);
    }
  }
  if (cdnUrls.size === before) return;
  try {
    localStorage.setItem(CDN_KEY, JSON.stringify([...cdnUrls]));
  } catch {
    /* storage unavailable or full: works for this visit only */
  }
};

// Few, fixed widths: every distinct size is generated and stored once by the CDN.
const WIDTHS = [400, 800, 1200, 1600];
const CLOUDINARY_UPLOAD = /^(https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(v\d+\/.+)$/;

/** WebP/AVIF versions sized for the visitor's screen; null when the image is not in Cloudinary. */
export const responsiveImage = (src: string, maxWidth: number, widths = WIDTHS) => {
  const match = CLOUDINARY_UPLOAD.exec(/^(?:data|blob):/i.test(src) ? src : cdnUrls.get(cdnKey(src)) ?? src);
  if (!match) return null;

  const at = (width: number) => `${match[1]}f_auto,q_auto:good,c_limit,w_${width}/${match[2]}`;
  // Twice the displayed width covers high-density screens.
  const largest = widths.find((width) => width >= maxWidth * 2) ?? widths[widths.length - 1];
  const usable = widths.filter((width) => width <= largest);
  return {
    src: at(usable.find((width) => width >= maxWidth) ?? largest),
    srcSet: usable.map((width) => `${at(width)} ${width}w`).join(", "),
  };
};
