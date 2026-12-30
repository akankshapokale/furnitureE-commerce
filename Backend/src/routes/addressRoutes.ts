import express from "express";

import {
  getUserAddresses,
  getAddressById,
  createAddress,
  updateAddress,
  setDefaultAddress,
  deleteAddress,
} from "../controllers/addressController";
import {
  listMyAddresses,
  createMyAddress,
  setMyDefaultAddress,
  deleteMyAddress,
} from "../controllers/myAddressController";
import { requireAuth } from "../middleware/auth";
import { numericId } from "../middleware/http";
import { requirePermission } from "../middleware/staff";

const router = express.Router();

router.param("id", numericId);
router.param("userId", numericId);

// Logged-in user's own addresses (must stay above "/:id")
router.get("/mine", requireAuth, listMyAddresses);
router.post("/mine", requireAuth, createMyAddress);
router.patch("/mine/:id/default", requireAuth, setMyDefaultAddress);
router.delete("/mine/:id", requireAuth, deleteMyAddress);

// Everything below reaches any customer's address, so it is for staff only
router.use(requirePermission("customers"));

// Get all addresses of user
router.get("/user/:userId", getUserAddresses);

// Get single address
router.get("/:id", getAddressById);

// Create address
router.post("/", createAddress);

// Update address
router.put("/:id", updateAddress);

// Set default address
router.patch("/:id/default", setDefaultAddress);

// Delete address
router.delete("/:id", deleteAddress);

export default router;