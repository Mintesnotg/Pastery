import { z } from "zod";

const weekdaySchema = z.number().int().min(1).max(7);

/** HH:mm with 15-minute steps (matches TimeSelect24 default). */
export const preferredTimeSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):(00|15|30|45)$/, "preferred_time must be HH:mm with 15-minute steps");

export const weekdaysSchema = z
  .array(weekdaySchema)
  .min(1, "Select at least one weekday")
  .refine((days) => new Set(days).size === days.length, {
    message: "Duplicate weekdays are not allowed",
  });

export const standingItemSchema = z.object({
  product_id: z.number().int().positive(),
  quantity: z.number().int().min(1).max(99),
});

export const itemsSchema = z
  .array(standingItemSchema)
  .min(1, "At least one item is required")
  .refine(
    (items) => new Set(items.map((i) => i.product_id)).size === items.length,
    { message: "Duplicate products are not allowed" },
  );

function deliveryRefine<T extends { fulfillment_type?: "pickup" | "delivery"; delivery_address?: string | null }>(
  data: T,
) {
  if (data.fulfillment_type === "delivery") {
    return Boolean(data.delivery_address?.trim());
  }
  return true;
}

export const createStandingOrderSchema = z
  .object({
    weekdays: weekdaysSchema,
    fulfillment_type: z.enum(["pickup", "delivery"]).default("pickup"),
    delivery_address: z.string().max(2000).optional().nullable(),
    preferred_time: preferredTimeSchema,
    notes: z.string().max(2000).optional().nullable(),
    items: itemsSchema,
  })
  .refine(deliveryRefine, {
    message: "delivery_address is required for delivery",
    path: ["delivery_address"],
  });

export const updateStandingOrderSchema = z
  .object({
    weekdays: weekdaysSchema.optional(),
    fulfillment_type: z.enum(["pickup", "delivery"]).optional(),
    delivery_address: z.string().max(2000).optional().nullable(),
    preferred_time: preferredTimeSchema.optional(),
    notes: z.string().max(2000).optional().nullable(),
    active: z.boolean().optional(),
    items: itemsSchema.optional(),
  })
  .refine(deliveryRefine, {
    message: "delivery_address is required for delivery",
    path: ["delivery_address"],
  });

export const generateStandingOrdersSchema = z.object({
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});

export const reviewStandingOrderSchema = z.object({
  note: z.string().max(2000).optional().nullable(),
});
