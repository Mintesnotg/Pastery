import type { Request, Response } from "express";
import { sendError } from "../../shared/utils/response.js";
import { getAdminDashboard, getMyDashboard } from "./dashboard.service.js";
import { dashboardRangeSchema } from "./dashboard.validator.js";

function requestedPermission(req: Request) {
  return (req.get("X-Permission") ?? req.get("Permission"))?.trim() ?? "";
}

function defaultRange(days: number) {
  const to = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const toDate = new Date(`${to}T00:00:00.000Z`);
  toDate.setUTCDate(toDate.getUTCDate() - (days - 1));
  const from = toDate.toISOString().slice(0, 10);
  return { from, to };
}

export async function adminDashboardController(req: Request, res: Response) {
  if (!req.auth?.userId) return sendError(res, 401, "Unauthenticated");
  if (requestedPermission(req) !== "view.orders") {
    return sendError(res, 403, "Forbidden");
  }

  const defaults = defaultRange(30);
  const parsed = dashboardRangeSchema.safeParse({
    from: typeof req.query.from === "string" && req.query.from ? req.query.from : defaults.from,
    to: typeof req.query.to === "string" && req.query.to ? req.query.to : defaults.to,
    channel:
      req.query.channel === "retail" || req.query.channel === "wholesale"
        ? req.query.channel
        : undefined,
  });

  if (!parsed.success) {
    return sendError(res, 400, "Invalid dashboard filters", parsed.error.flatten());
  }

  try {
    res.json(await getAdminDashboard(parsed.data));
  } catch (err) {
    const status = (err as Error & { status?: number }).status ?? 500;
    sendError(res, status, (err as Error).message);
  }
}

export async function myDashboardController(req: Request, res: Response) {
  if (!req.auth?.userId) return sendError(res, 401, "Unauthenticated");

  const defaults = defaultRange(90);
  const parsed = dashboardRangeSchema.safeParse({
    from: typeof req.query.from === "string" && req.query.from ? req.query.from : defaults.from,
    to: typeof req.query.to === "string" && req.query.to ? req.query.to : defaults.to,
  });

  if (!parsed.success) {
    return sendError(res, 400, "Invalid dashboard filters", parsed.error.flatten());
  }

  try {
    res.json(await getMyDashboard(req.auth.userId, parsed.data));
  } catch (err) {
    const status = (err as Error & { status?: number }).status ?? 500;
    sendError(res, status, (err as Error).message);
  }
}
