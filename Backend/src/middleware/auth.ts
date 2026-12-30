import { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { pool } from "../config/db";

declare global {
  namespace Express {
    interface Request {
      user?: { id: number; role: string };
    }
  }
}

export const requireAuth = (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  const header = req.headers.authorization;

  if (!header?.startsWith("Bearer ")) {
    return res.status(401).json({
      success: false,
      message: "Authentication required",
    });
  }

  try {
    const decoded = jwt.verify(header.slice(7), process.env.JWT_SECRET as string, {
      algorithms: ["HS256"],
    }) as jwt.JwtPayload;

    req.user = { id: Number(decoded.sub), role: decoded.role };
    next();
  } catch {
    res.status(401).json({
      success: false,
      message: "Invalid or expired token",
    });
  }
};

// For ordering and paying: a deactivated account must stop working before its token expires.
export const requireActiveUser = [
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    const result = await pool.query(`SELECT is_active FROM users WHERE id = $1`, [req.user!.id]);
    if (!result.rows[0]?.is_active) {
      return res.status(401).json({ success: false, message: "Account not found or deactivated" });
    }
    next();
  },
];
