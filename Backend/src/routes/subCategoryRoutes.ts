import express from "express";
import { Request, Response } from "express";

import {
  createSubCategory,
  getSubCategories,
  getSubCategoryById,
  updateSubCategory,
  deleteSubCategory,
} from "../controllers/subCategoryController";

import { numericId } from "../middleware/http";
import { requireAnyPermission, requirePermission } from "../middleware/staff";
import { publicCache } from "../utils/cache";

const router = express.Router();

router.param("id", numericId);

const canReadCatalogue = requireAnyPermission("products", "website-control", "sales", "reports");

router.get("/admin", canReadCatalogue, (req: Request, res: Response) => getSubCategories(req, res, true));
router.get("/", publicCache, (req: Request, res: Response) => getSubCategories(req, res, false));
router.get("/admin/:id", canReadCatalogue, (req: Request, res: Response) => getSubCategoryById(req, res, true));
router.get("/:id", publicCache, (req: Request, res: Response) => getSubCategoryById(req, res, false));
router.post("/", requirePermission("products"), createSubCategory);
router.put("/:id", requirePermission("products"), updateSubCategory);
router.delete("/:id", requirePermission("products"), deleteSubCategory);

export default router;
