import { z } from "zod";

export const diningAreaSchema = z.object({
  name: z.string().trim().min(1, "Enter a name").max(80),
  floorLabel: z.string().trim().max(40).optional().or(z.literal("")),
});
export type DiningAreaInput = z.infer<typeof diningAreaSchema>;

export const tableSchema = z.object({
  label: z.string().trim().min(1, "Enter a label").max(40),
  tableNumber: z.number().int().min(1).max(9999).nullable(),
  capacity: z.number().int().min(1, "At least 1 seat").max(100),
  diningAreaId: z.uuid().nullable(),
});
export type TableInput = z.infer<typeof tableSchema>;

export const bulkTablesSchema = z
  .object({
    prefix: z.string().trim().max(20).regex(/^[\p{L}\p{N} -]*$/u, "Letters, numbers, spaces and hyphens only"),
    from: z.number().int().min(1).max(9999),
    to: z.number().int().min(1).max(9999),
    capacity: z.number().int().min(1).max(100),
    diningAreaId: z.uuid().nullable(),
  })
  .refine((v) => v.to >= v.from, { path: ["to"], message: "Must be at least the start number" })
  .refine((v) => v.to - v.from < 100, { path: ["to"], message: "Create at most 100 tables at a time" });
export type BulkTablesInput = z.infer<typeof bulkTablesSchema>;

/** Opaque QR token format (matches the table_qr_tokens check constraint). */
export const qrTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{22,64}$/);
