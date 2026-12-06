import type { Request, Response } from "express";
import { sendError } from "../../shared/utils/response.js";
import { readStringId } from "../../shared/utils/requestParams.js";
import { prisma } from "../../db/index.js";
import { clientIp, enforceRateLimits } from "../../shared/lib/rate-limit.js";
import { scheduleAuthTokenCleanup } from "../authentication/auth-token-cleanup.js";
import { startPublicRegistration } from "../authentication/email-verification.service.js";
import {
  createNewUser,
  deleteUser,
  getUser,
  getUsers,
  updateUser,
  type UpdateUserInput,
} from "./user.service.js";
import { userSchema, userUpdateSchema } from "./user.validator.js";

export async function listUsersController(req: Request, res: Response) {
  const page = Math.max(1, Number(req.query.page) || 1);
  const pageSize = Math.max(1, Math.min(100, Number(req.query.pageSize) || 20));
  res.json(await getUsers({ page, pageSize }));
}

export async function createUserController(req: Request, res: Response) {
  const parsed = userSchema.safeParse(req.body);
  if (!parsed.success) return sendError(res, 400, "Invalid user payload");

  const isPublicRegistration = !req.auth;

  if (isPublicRegistration) {
    const email = parsed.data.email.trim().toLowerCase();
    const allowed = await enforceRateLimits(res, [
      { scope: "register:ip", identifier: clientIp(req), limit: 10, windowSeconds: 60 * 60 },
      { scope: "register:email:minute", identifier: email, limit: 1, windowSeconds: 60 },
      { scope: "register:email:hour", identifier: email, limit: 5, windowSeconds: 60 * 60 },
    ]);
    if (!allowed) return;
    scheduleAuthTokenCleanup();

    const result = await startPublicRegistration({
      email: parsed.data.email,
      password: parsed.data.password,
      firstName: parsed.data.firstName,
      lastName: parsed.data.lastName,
    });

    if ("invalid" in result) return sendError(res, 400, "Invalid user payload");
    if ("weakPassword" in result) {
      return sendError(
        res,
        400,
        "Password must contain at least one letter, one number, and one special character",
      );
    }
    if ("sendFailed" in result) {
      return sendError(res, 503, result.error || "Failed to send verification email");
    }

    // Identical response whether or not the email is already registered.
    return res.status(201).json({
      success: true,
      requiresVerification: true,
      email: result.email,
      message:
        "Check your email for a verification link. Your account is created only after you confirm.",
    });
  }

  const customer = await prisma.role.findUnique({ where: { key: "customer" } });
  let roleIds = parsed.data.roleIds;
  if (!roleIds?.length && customer) {
    roleIds = [customer.id];
  }

  const created = await createNewUser({ ...parsed.data, roleIds });
  if (!created) return sendError(res, 400, "Invalid user payload");
  if ("weakPassword" in created) {
    return sendError(
      res,
      400,
      "Password must contain at least one letter, one number, and one special character",
    );
  }
  if ("conflict" in created) return sendError(res, 409, "User already exists");
  if ("invalidRoleIds" in created) return sendError(res, 400, "Invalid role IDs");

  res.status(201).json(created.user);
}

export async function getUserController(req: Request, res: Response) {
  const id = readStringId(req.params.id);
  if (!id) return sendError(res, 400, "Invalid user ID");
  const user = await getUser(id);
  if (!user) return sendError(res, 404, "User not found");
  res.json(user);
}

export async function updateUserController(req: Request, res: Response) {
  const id = readStringId(req.params.id);
  if (!id) return sendError(res, 400, "Invalid user ID");
  const parsed = userUpdateSchema.safeParse(req.body);
  if (!parsed.success) return sendError(res, 400, "Invalid user payload");
  const updated = await updateUser(id, parsed.data as UpdateUserInput);
  if (!updated) return sendError(res, 404, "User not found");
  if ("invalidRoleIds" in updated) return sendError(res, 400, "Invalid role IDs");
  res.json(updated);
}

export async function deleteUserController(req: Request, res: Response) {
  const id = readStringId(req.params.id);
  if (!id) return sendError(res, 400, "Invalid user ID");
  const deleted = await deleteUser(id);
  if (!deleted) return sendError(res, 404, "User not found");
  res.json(deleted);
}
