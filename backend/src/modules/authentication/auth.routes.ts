import { Router } from "express";
import {
  confirmEmailChangeController,
  googleAuthController,
  loginController,
  logoutController,
  meController,
  resendVerificationController,
  updateMeController,
  verifyEmailController,
  verifyOtpController,
} from "./auth.controller.js";

export const authRouter = Router();

authRouter.post("/login", loginController);
authRouter.post("/google", googleAuthController);
authRouter.post("/verify-email", verifyEmailController);
authRouter.post("/confirm-email-change", confirmEmailChangeController);
authRouter.post("/verify-otp", verifyOtpController);
authRouter.post("/resend-verification", resendVerificationController);
authRouter.get("/me", meController);
authRouter.put("/me", updateMeController);
authRouter.post("/logout", logoutController);
