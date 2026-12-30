import multer from "multer";
import { NextFunction, Request, Response } from "express";
import { UploadApiOptions, UploadApiResponse } from "cloudinary";
import cloudinary from "../config/cloudinary";

const SIGNATURES: Record<string, (file: Buffer) => boolean> = {
  "image/jpeg": (file) => file.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])),
  "image/png": (file) => file.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  "image/webp": (file) => file.toString("latin1", 0, 4) === "RIFF" && file.toString("latin1", 8, 12) === "WEBP",
  "image/gif": (file) => /^GIF8[79]a/.test(file.toString("latin1", 0, 6)),
};

/** Reads one image into req.file, judged by its content rather than its name or claimed type. */
export const receiveImage = (field: string, maxMegabytes: number, types: string[]) => {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxMegabytes * 1024 * 1024, files: 1 },
  }).single(field);

  return (req: Request, res: Response, next: NextFunction) =>
    upload(req, res, (error: unknown) => {
      if (error) {
        const tooLarge = error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE";
        return res.status(400).json({
          success: false,
          message: tooLarge ? `The image is too large. The maximum is ${maxMegabytes} MB.` : "Invalid image upload.",
        });
      }
      if (!req.file) return res.status(400).json({ success: false, message: "No file uploaded." });
      if (!types.some((type) => SIGNATURES[type](req.file!.buffer))) {
        const names = types.map((type) => type.replace("image/", "").replace("jpeg", "jpg").toUpperCase()).join(", ");
        return res.status(400).json({ success: false, message: `Only ${names} images are allowed.` });
      }
      next();
    });
};

export const uploadToCloudinary = (file: Buffer, options: UploadApiOptions) =>
  new Promise<UploadApiResponse>((resolve, reject) => {
    cloudinary.uploader
      .upload_stream({ resource_type: "image", ...options }, (error, result) =>
        result ? resolve(result) : reject(error ?? new Error("Cloudinary returned no image."))
      )
      .end(file);
  });
