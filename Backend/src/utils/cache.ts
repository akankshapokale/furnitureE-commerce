import { RequestHandler } from "express";
import { cdnUrl } from "./cdn";

// In-process cache for public catalogue reads. Any successful write clears it (see
// clearCacheOnWrite); the short TTL bounds staleness when several instances run.
const TTL_MS = 30_000;
const MAX_ENTRIES = 1000;

const entries = new Map<string, { body: string; expires: number }>();
let generation = 0;

export const clearCache = () => {
  generation += 1;
  entries.clear();
};

/** Tells the storefront where the CDN copy of an image is, next to the untouched stored value. */
const addCdnUrls = (_key: string, value: any) => {
  if (value && typeof value === "object" && typeof value.image_url === "string") {
    const url = cdnUrl(value.image_url);
    if (url) value.cdn_url = url;
  }
  return value;
};

/** For anonymous GET routes only. Browsers revalidate with an ETag, so edits still show at once. */
export const publicCache: RequestHandler = (req, res, next) => {
  // Legacy cache-busting parameters do not change the response.
  const { _t, t, v, ...query } = req.query;
  const key = `${req.baseUrl}${req.path}?${JSON.stringify(query)}`;
  res.setHeader("Cache-Control", "no-cache");

  const hit = entries.get(key);
  if (hit && hit.expires > Date.now()) return void res.type("json").send(hit.body);

  const startedAt = generation;
  const json = res.json.bind(res);
  res.json = (data) => {
    if (res.statusCode !== 200) {
      res.setHeader("Cache-Control", "no-store");
      return json(data);
    }
    const body = JSON.stringify(JSON.parse(JSON.stringify(data), addCdnUrls));
    // A write that happened while this was being read may have made it stale.
    if (startedAt === generation) {
      if (entries.size >= MAX_ENTRIES) entries.clear();
      entries.set(key, { body, expires: Date.now() + TTL_MS });
    }
    return res.type("json").send(body);
  };
  next();
};
