import { z } from "zod";

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD");

export const dashboardRangeSchema = z
  .object({
    from: ymd,
    to: ymd,
    channel: z.enum(["retail", "wholesale"]).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.from > data.to) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "from must be on or before to",
        path: ["from"],
      });
    }
    const fromMs = Date.parse(`${data.from}T00:00:00.000Z`);
    const toMs = Date.parse(`${data.to}T00:00:00.000Z`);
    const days = Math.floor((toMs - fromMs) / 86_400_000) + 1;
    if (days > 366) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Date range cannot exceed 366 days",
        path: ["to"],
      });
    }
  });

export type DashboardRangeInput = z.infer<typeof dashboardRangeSchema>;
