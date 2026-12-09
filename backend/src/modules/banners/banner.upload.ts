import fs from "node:fs";
import path from "node:path";
import multer from "multer";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const UPLOADS_ROOT = path.resolve(__dirname, "../../../uploads");
export const BANNER_UPLOAD_DIR = path.join(UPLOADS_ROOT, "banners");

const ALLOWED_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);

function ensureDir(dir: string) {
  fs.mkdirSync(dir, { recursive: true });
}

const storage = multer.diskStorage({
  destination(_req, _file, cb) {
    ensureDir(BANNER_UPLOAD_DIR);
    cb(null, BANNER_UPLOAD_DIR);
  },
  filename(_req, file, cb) {
    const ext = path.extname(file.originalname).toLowerCase().slice(0, 10) || ".bin";
    const safeExt = [".jpg", ".jpeg", ".png", ".webp"].includes(ext) ? ext : ".jpg";
    cb(null, `banner-${Date.now()}-${Math.random().toString(36).slice(2, 8)}${safeExt}`);
  },
});

export const bannerUpload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter(_req, file, cb) {
    if (!ALLOWED_MIME.has(file.mimetype)) {
      cb(new Error("Only JPEG, PNG, or WebP images are allowed"));
      return;
    }
    cb(null, true);
  },
});

/** Public path stored in DB / returned to clients. */
export function toBannerPublicPath(absolutePath: string): string {
  const rel = path.relative(UPLOADS_ROOT, absolutePath).replace(/\\/g, "/");
  return `/uploads/${rel}`;
}
