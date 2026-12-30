import { NextFunction, Request, RequestHandler, Response } from "express";
import { rateLimit } from "express-rate-limit";
import multer from "multer";
import { clearCache } from "../utils/cache";

const MAX_INT = 2147483647;

export const isId = (value: unknown) => /^\d{1,10}$/.test(String(value)) && Number(value) > 0 && Number(value) <= MAX_INT;

/** router.param handler: nothing can exist under a malformed id, so do not query for it. */
export const numericId = (_req: Request, res: Response, next: NextFunction, value: string) => {
  if (isId(value)) return next();
  res.status(404).json({ success: false, message: "Not found" });
};

const limiter = (minutes: number, limit: number, message: string): RequestHandler =>
  rateLimit({
    windowMs: minutes * 60_000,
    limit,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { success: false, message },
  });

export const apiLimiter = limiter(5, 600, "Too many requests. Please slow down.");
export const loginLimiter = limiter(15, 20, "Too many sign-in attempts. Please try again in a few minutes.");
export const checkoutLimiter = limiter(15, 60, "Too many checkout attempts. Please try again in a few minutes.");
export const contactLimiter = limiter(15, 10, "Too many messages. Please try again in a few minutes.");
export const uploadLimiter = limiter(15, 100, "Too many uploads. Please try again in a few minutes.");

/** Database and gateway messages stay in the server log, never in a response. */
export const hideServerErrors: RequestHandler = (_req, res, next) => {
  const json = res.json.bind(res);
  res.json = (body) => {
    if (res.statusCode >= 500 && body && typeof body === "object") {
      const { error: _error, detail: _detail, ...safe } = body;
      return json(safe);
    }
    return json(body);
  };
  next();
};

export const clearCacheOnWrite: RequestHandler = (req, res, next) => {
  if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) {
    // Clear before the reply leaves, so the client's next read is fresh.
    const end = res.end.bind(res) as (...args: unknown[]) => Response;
    res.end = ((...args: unknown[]) => {
      if (res.statusCode < 400) clearCache();
      return end(...args);
    }) as typeof res.end;
  }
  next();
};

export const notFound: RequestHandler = (_req, res) => {
  res.status(404).json({ success: false, message: "Not found" });
};

export const errorHandler = (error: any, req: Request, res: Response, next: NextFunction) => {
  if (res.headersSent) return next(error);

  if (error instanceof multer.MulterError) {
    const message = error.code === "LIMIT_FILE_SIZE" ? "The image is too large." : "Invalid upload.";
    return res.status(400).json({ success: false, message });
  }

  const status = Number(error?.status ?? error?.statusCode);
  if (status >= 400 && status < 500) {
    const message = error.type === "entity.parse.failed" ? "Invalid JSON body" : error.expose ? error.message : "Bad request";
    return res.status(status).json({ success: false, message });
  }

  console.error(`Unhandled error on ${req.method} ${req.path}:`, error);
  res.status(500).json({ success: false, message: "Something went wrong" });
};
