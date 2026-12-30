import fs from "fs";
import path from "path";

type MigratedFile = { source_root: string; old_url?: string; cloudinary_url?: string };

// Local images already copied to Cloudinary by scripts/migrate-local-images-to-cloudinary.mjs.
// The database keeps its original paths; this only tells the storefront where the CDN copy is.
const loadMigratedImages = (): Map<string, string> => {
  try {
    const file = path.join(__dirname, "../../cloudinary-migration-report.json");
    const report = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "")) as { files: MigratedFile[] };
    return new Map(
      report.files
        .filter((item) => item.source_root === "website-public" && item.old_url && item.cloudinary_url)
        .map((item) => [item.old_url!, item.cloudinary_url!])
    );
  } catch (error) {
    console.warn("Cloudinary migration report unavailable, serving original images:", (error as Error).message);
    return new Map();
  }
};

const migrated = loadMigratedImages();

export const cdnUrl = (imageUrl: unknown): string | null => {
  if (typeof imageUrl !== "string" || !imageUrl.trim() || /^(https?:|data:|\/\/)/i.test(imageUrl)) return null;
  const local = `/${imageUrl.trim().split(/[?#]/)[0].replace(/^\/+/, "").replace(/^public\//i, "")}`;
  return migrated.get(local) ?? null;
};
