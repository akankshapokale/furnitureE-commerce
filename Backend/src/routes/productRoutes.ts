import express from "express";
import { Request, Response } from "express";

import {
  createProduct,
  getProducts,
  getProductById,
  getRelatedProducts,
  updateProduct,
  updateProductStatus,
  deleteProduct,
} from "../controllers/productController";
import { getProductReviews, createCustomerReview } from "../controllers/reviewController";
import { requireAuth } from "../middleware/auth";
import { numericId } from "../middleware/http";
import { requireAnyPermission, requirePermission } from "../middleware/staff";
import { publicCache } from "../utils/cache";

const router = express.Router();

router.param("id", numericId);

// Dashboard pages that show the full catalogue, drafts included
const canReadCatalogue = requireAnyPermission("products", "website-control", "sales", "reports");

// Reading the catalogue is public (the storefront uses it); changing it needs the "products" page.
router.get("/", publicCache, (req: Request, res: Response) => getProducts(req, res, false));
router.get("/admin", canReadCatalogue, (req: Request, res: Response) => getProducts(req, res, true));
router.get("/admin/:id", canReadCatalogue, (req: Request, res: Response) => getProductById(req, res, true));
router.get("/:id", publicCache, (req: Request, res: Response) => getProductById(req, res, false));
router.get("/:id/related", publicCache, getRelatedProducts);
router.get("/:id/reviews", publicCache, getProductReviews);
router.post("/:id/reviews", requireAuth, createCustomerReview);
router.post("/", requirePermission("products"), createProduct);
router.put("/:id", requirePermission("products"), updateProduct);
router.patch("/:id/status", requirePermission("products"), updateProductStatus);
router.delete("/:id", requirePermission("products"), deleteProduct);

export default router;
