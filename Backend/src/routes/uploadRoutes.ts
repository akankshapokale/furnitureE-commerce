import express, { Request, Response } from "express";
import { requireActiveUser } from "../middleware/auth";
import { uploadLimiter } from "../middleware/http";
import { requireAnyPermission } from "../middleware/staff";
import { receiveImage, uploadToCloudinary } from "../utils/images";

const router = express.Router();

// POST /api/upload/image — dashboard images (products, categories, reviews, banners, CMS)
router.post(
  "/image",
  uploadLimiter,
  requireAnyPermission("website-control", "products"),
  receiveImage("image", 8, ["image/jpeg", "image/png", "image/webp", "image/gif"]),
  async (req: Request, res: Response) => {
    try {
      const asset = await uploadToCloudinary(req.file!.buffer, {
        folder: "staging-spaces/cms",
        use_filename: false,
        unique_filename: true,
      });
      return res.json({ url: asset.secure_url, public_id: asset.public_id, format: asset.format, bytes: asset.bytes, width: asset.width, height: asset.height });
    } catch (error) {
      console.error("Cloudinary CMS image upload failed:", error);
      return res.status(502).json({ message: "Image upload to Cloudinary failed. Please try again." });
    }
  }
);

// POST /api/upload/reference-image — a customer's reference for a custom size request.
// Kept in Cloudinary like every other upload, because a server's own disk is wiped on redeploy.
router.post(
  "/reference-image",
  uploadLimiter,
  requireActiveUser,
  receiveImage("reference_image", 5, ["image/jpeg", "image/png", "image/webp"]),
  async (req: Request, res: Response) => {
    try {
      const asset = await uploadToCloudinary(req.file!.buffer, { folder: "staging-spaces/custom-size-references" });
      return res.json({ success: true, url: asset.secure_url, filename: asset.public_id.split("/").pop(), size: req.file!.size });
    } catch (error) {
      console.error("Cloudinary reference image upload failed:", error);
      return res.status(502).json({ success: false, message: "Image upload failed. Please try again." });
    }
  }
);

export default router;
