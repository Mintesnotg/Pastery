import { Router } from "express";
import {
  approveStandingOrderController,
  createStandingOrderController,
  deleteStandingOrderController,
  generateStandingOrdersController,
  listStandingOrdersController,
  rejectStandingOrderController,
  updateStandingOrderController,
} from "./standingOrder.controller.js";

export const standingOrdersRouter = Router();

standingOrdersRouter.get("/", listStandingOrdersController);
standingOrdersRouter.post("/", createStandingOrderController);
standingOrdersRouter.post("/generate", generateStandingOrdersController);
standingOrdersRouter.post("/:id/approve", approveStandingOrderController);
standingOrdersRouter.post("/:id/reject", rejectStandingOrderController);
standingOrdersRouter.put("/:id", updateStandingOrderController);
standingOrdersRouter.delete("/:id", deleteStandingOrderController);
