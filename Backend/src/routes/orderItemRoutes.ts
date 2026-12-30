import express from "express";

import {
  getOrderItems,
  getOrderItemsByOrderId,
  getOrderItemById,
  createOrderItem,
  updateOrderItem,
  deleteOrderItem,
} from "../controllers/orderItemController";
import { numericId } from "../middleware/http";
import { requirePermission } from "../middleware/staff";

const router = express.Router();

router.param("id", numericId);
router.param("orderId", numericId);
router.use(requirePermission("orders"));

router.get("/", getOrderItems);
router.get("/order/:orderId", getOrderItemsByOrderId);
router.get("/:id", getOrderItemById);

router.post("/", createOrderItem);
router.put("/:id", updateOrderItem);
router.delete("/:id", deleteOrderItem);

export default router;
