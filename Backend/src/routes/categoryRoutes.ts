import express from "express";
import { Request, Response } from "express";

import {
  createCategory,
  getCategories,
  getCategoryById,
  updateCategory,
  deleteCategory,
} from "../controllers/categoryController";

import { numericId } from "../middleware/http";
import { requireAnyPermission, requirePermission } from "../middleware/staff";
import { publicCache } from "../utils/cache";

const router = express.Router();

router.param("id", numericId);

const canReadCatalogue = requireAnyPermission("products", "website-control", "sales", "reports");

router.get("/admin", canReadCatalogue, (req: Request, res: Response) => getCategories(req, res, true));
router.get("/", publicCache, (req: Request, res: Response) => getCategories(req, res, false));
router.get("/admin/:id", canReadCatalogue, (req: Request, res: Response) => getCategoryById(req, res, true));
router.get("/:id", publicCache, (req: Request, res: Response) => getCategoryById(req, res, false));
router.post("/", requirePermission("products"), createCategory);
router.put("/:id", requirePermission("products"), updateCategory);
router.delete("/:id", requirePermission("products"), deleteCategory);

export default router;
