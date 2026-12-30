import express from "express";
import { sendContactMessage } from "../controllers/contactController";
import { contactLimiter } from "../middleware/http";

const router = express.Router();

// Public: visitors do not need an account to write to us.
router.post("/", contactLimiter, sendContactMessage);

export default router;
