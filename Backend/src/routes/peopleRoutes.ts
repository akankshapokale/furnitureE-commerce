import express from "express";

import {
  getPeople,
  createPerson,
  updatePerson,
  deletePerson,
} from "../controllers/peopleController";
import { numericId } from "../middleware/http";
import { requireAdmin } from "../middleware/staff";

const router = express.Router();

router.param("id", numericId);
router.use(requireAdmin);

router.get("/", getPeople);
router.post("/", createPerson);
router.put("/:id", updatePerson);
router.delete("/:id", deletePerson);

export default router;
