import { Router } from "express";
import {
  confirmEmailChangeController,
  forgotPasswordController,
  googleAuthController,
  loginController,
  logoutController,
  meController,
  resendVerificationController,
  resetPasswordController,
  updateMeController,
  verifyEmailController,
  verifyOtpController,
} from "./auth.controller.js";

export const authRouter = Router();

authRouter.post("/login", loginController);
authRouter.post("/google", googleAuthController);
authRouter.post("/verify-email", verifyEmailController);
authRouter.post("/confirm-email-change", confirmEmailChangeController);
authRouter.post("/forgot-password", forgotPasswordController);
authRouter.post("/reset-password", resetPasswordController);
authRouter.post("/verify-otp", verifyOtpController);
authRouter.post("/resend-verification", resendVerificationController);
authRouter.get("/me", meController);
authRouter.put("/me", updateMeController);
authRouter.post("/logout", logoutController);
