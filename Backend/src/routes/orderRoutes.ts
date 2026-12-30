import express from "express";

import {
  ORDER_READERS,
  createOrder,
  getOrders,
  getOrderById,
  updateOrder,
  deleteOrder,
  getMyOrders,
} from "../controllers/orderController";
import { requireActiveUser, requireAuth } from "../middleware/auth";
import { checkoutLimiter } from "../middleware/http";
import { requireAnyPermission, requirePermission } from "../middleware/staff";

const router = express.Router();

// LOGGED-IN USER'S ORDERS (must stay above "/:id")
router.get("/my", requireAuth, getMyOrders);

// GET ALL ORDERS
router.get("/", requireAnyPermission(...ORDER_READERS), getOrders);

// GET ORDER BY ID OR ORDER NUMBER (own order, or staff)
router.get("/:id", requireAuth, getOrderById);

// CREATE ORDER
router.post("/", checkoutLimiter, requireActiveUser, createOrder);

// UPDATE ORDER
router.put("/:id", requirePermission("orders"), updateOrder);

// DELETE ORDER
router.delete("/:id", requirePermission("orders"), deleteOrder);

export default router;
