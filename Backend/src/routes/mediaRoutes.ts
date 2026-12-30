import express, { Request, Response } from "express";
import cloudinary from "../config/cloudinary";
import { pool } from "../config/db";
import { requirePermission } from "../middleware/staff";
import { receiveImage, uploadToCloudinary } from "../utils/images";

// Dashboard > Media Library. Restricted to images uploaded through the dashboard and
// shop; the migrated catalogue (furniture-migration/) stays out of reach.
const ROOT = "staging-spaces/";
const CATEGORIES: Record<string, RegExp> = {
  products: /product/i,
  categories: /categor/i,
  banners: /banner|hero|carousel/i,
  reviews: /review/i,
};

const router = express.Router();

router.use(requirePermission("website-control"));

router.param("publicId", (_req, res, next, value: string) => {
  if (value.startsWith(ROOT) && !value.includes("..")) return next();
  res.status(404).json({ success: false, message: "Image not found" });
});

const toAsset = (asset: any) => ({
  url: asset.secure_url,
  public_id: asset.public_id,
  resource_type: asset.resource_type,
  format: asset.format,
  bytes: asset.bytes,
  width: asset.width,
  height: asset.height,
  created_at: asset.created_at,
  folder: asset.asset_folder ?? asset.folder,
});

/** Where the image is still shown, if anywhere. */
const usedBy = async (publicId: string): Promise<string | null> => {
  const result = await pool.query(
    `SELECT place FROM (
       SELECT 'a product' AS place, image_url AS value FROM product_images
       UNION ALL SELECT 'a hero banner', image_url FROM hero_banners
       UNION ALL SELECT 'a category', image_url FROM categories
       UNION ALL SELECT 'a sub-category', image_url FROM sub_categories
       UNION ALL SELECT 'a review', concat(image_url, image_urls::text) FROM product_reviews
       UNION ALL SELECT 'a custom size request', concat(reference_image, product_image) FROM custom_size_requests
       UNION ALL SELECT 'the website settings', image_url FROM website_settings
       UNION ALL SELECT 'the website content', content::text FROM website_content
     ) AS usage
     WHERE position($1 IN usage.value) > 0
     LIMIT 1`,
    [publicId]
  );
  return result.rows[0]?.place ?? null;
};

// GET /api/media?search=&category=
router.get("/", async (req: Request, res: Response) => {
  const search = typeof req.query.search === "string" ? req.query.search.trim().toLowerCase() : "";
  const category = typeof req.query.category === "string" ? req.query.category : "";
  try {
    const assets: any[] = [];
    let cursor: string | undefined;
    do {
      const page = await cloudinary.api.resources({ type: "upload", prefix: ROOT, max_results: 500, next_cursor: cursor });
      assets.push(...page.resources);
      cursor = page.next_cursor;
    } while (cursor && assets.length < 3000);

    const known = Object.values(CATEGORIES);
    const matches = assets.filter(({ public_id }) => {
      if (search && !public_id.toLowerCase().includes(search)) return false;
      if (category === "other") return !known.some((pattern) => pattern.test(public_id));
      return !CATEGORIES[category] || CATEGORIES[category].test(public_id);
    });
    matches.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    res.json({ success: true, total: matches.length, data: matches.slice(0, 200).map(toAsset) });
  } catch (error) {
    console.error("List Cloudinary media error:", error);
    res.status(502).json({ success: false, message: "Could not load images from Cloudinary." });
  }
});

// POST /api/media/:publicId/replace — same public id, so every page using it shows the new image
router.post(
  "/:publicId/replace",
  receiveImage("image", 8, ["image/jpeg", "image/png", "image/webp"]),
  async (req: Request, res: Response) => {
    try {
      const asset = await uploadToCloudinary(req.file!.buffer, {
        public_id: String(req.params.publicId),
        overwrite: true,
        invalidate: true,
      });
      res.json({ success: true, data: toAsset(asset) });
    } catch (error) {
      console.error("Replace Cloudinary media error:", error);
      res.status(502).json({ success: false, message: "Could not replace the image in Cloudinary." });
    }
  }
);

// DELETE /api/media/:publicId
router.delete("/:publicId", async (req: Request, res: Response) => {
  const publicId = String(req.params.publicId);
  const place = await usedBy(publicId);
  if (place) {
    return res.status(409).json({ success: false, message: `This image is still used by ${place}. Remove it there first.` });
  }
  try {
    const { result } = await cloudinary.uploader.destroy(publicId, { invalidate: true });
    if (result !== "ok") return res.status(404).json({ success: false, message: "Image not found" });
    res.json({ success: true, message: "Image deleted" });
  } catch (error) {
    console.error("Delete Cloudinary media error:", error);
    res.status(502).json({ success: false, message: "Could not delete the image from Cloudinary." });
  }
});

export default router;
