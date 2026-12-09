import { Router } from "express";
import {
  createBannerController,
  deleteBannerController,
  getBannerController,
  listAdminBannersController,
  listPublicBannersController,
  updateBannerController,
  uploadBannerImageController,
} from "./banner.controller.js";
import { bannerUpload } from "./banner.upload.js";

export const bannersRouter = Router();

bannersRouter.get("/", listPublicBannersController);
bannersRouter.get("/admin", listAdminBannersController);
bannersRouter.post(
  "/upload",
  (req, res, next) => {
    bannerUpload.single("image")(req, res, (err) => {
      if (err) {
        return res.status(400).json({ error: (err as Error).message || "Upload failed" });
      }
      return next();
    });
  },
  uploadBannerImageController,
);
bannersRouter.post("/", createBannerController);
bannersRouter.get("/:id", getBannerController);
bannersRouter.put("/:id", updateBannerController);
bannersRouter.delete("/:id", deleteBannerController);
