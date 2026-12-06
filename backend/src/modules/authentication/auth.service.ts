import { hashPassword, signSession, verifyPassword } from "../../shared/lib/auth.js";
import {
  getUserPermissions,
  getUserRoleIds,
  getUserRoleKeys,
} from "./auth.repository.js";
import {
  findActiveUserByEmail,
  updateUserById,
  updateUserLastLogin,
} from "../users/user.repository.js";

export async function login(email: string, password: string) {
  const user = await findActiveUserByEmail(email.trim().toLowerCase());
  if (!user || !user.passwordHash || !user.passwordSalt) {
    return null;
  }
  const check = await verifyPassword(password, user.passwordSalt, user.passwordHash);
  if (!check.ok) {
    return null;
  }
  if (check.needsRehash) {
    const upgraded = await hashPassword(password);
    await updateUserById(user.id, { passwordHash: upgraded.hash, passwordSalt: upgraded.salt });
  }
  if (!user.emailVerifiedAt) {
    return { emailNotVerified: true as const, email: user.email };
  }

  const roleIds = await getUserRoleIds(user.id);
  const roles = await getUserRoleKeys(user.id);
  const permissions = await getUserPermissions(user.id);
  await updateUserLastLogin(user.id, new Date());

  const token = signSession({ sub: user.id, email: user.email, roleIds, roles });
  return {
    token,
    roleIds,
    user: { id: user.id, email: user.email, fullName: user.fullName, roles, permissions },
  };
}
