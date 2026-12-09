import { Router } from "express";
import { adminDashboardController, myDashboardController } from "./dashboard.controller.js";

export const dashboardRouter = Router();

dashboardRouter.get("/admin", adminDashboardController);
dashboardRouter.get("/me", myDashboardController);
