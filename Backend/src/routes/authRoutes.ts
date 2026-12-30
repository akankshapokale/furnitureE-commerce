import express from "express";

import {
  googleLogin,
  getMe,
  login,
  staffLogin,
  getStaffMe,
} from "../controllers/authController";

import { requireAuth } from "../middleware/auth";
import { loginLimiter } from "../middleware/http";

const router = express.Router();

router.post("/google", loginLimiter, googleLogin);

router.post("/login", loginLimiter, login);

router.post("/staff-login", loginLimiter, staffLogin);

router.get("/me", requireAuth, getMe);

router.get("/staff-me", requireAuth, getStaffMe);

export default router;