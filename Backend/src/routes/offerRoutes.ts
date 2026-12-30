
import { Router } from "express";
import { numericId } from "../middleware/http";
import { requirePermission } from "../middleware/staff";
import {
  getOffers,
  createOffer,
  updateOffer,
  updateOfferStatus,
} from "../controllers/offerController";

const router = Router();

router.param("id", numericId);

router.get("/", getOffers);
router.post("/", requirePermission("website-control"), createOffer);
router.put("/:id", requirePermission("website-control"), updateOffer);
router.patch("/:id/status", requirePermission("website-control"), updateOfferStatus);

export default router;
