import { z } from "zod";

const optionalText = (max: number) => z.string().trim().max(max).optional().or(z.literal(""));
/** Money typed by staff, e.g. "249" or "249.50". Converted to minor units on the server with the restaurant currency. */
const moneyText = z.string().trim().regex(/^\d{1,9}(?:\.\d{1,3})?$/, "Enter an amount like 249 or 249.50");
const optionalMoneyText = z.union([moneyText, z.literal("")]);
const optionalInt = (min: number, max: number) => z.number().int().min(min).max(max).nullable();

export const categorySchema = z.object({
  name: z.string().trim().min(1, "Enter a name").max(80),
  description: optionalText(300),
  isActive: z.boolean(),
});
export type CategoryInput = z.infer<typeof categorySchema>;

export const DIET_TYPES = ["veg", "non_veg", "egg"] as const;
export const DIET_LABEL: Record<(typeof DIET_TYPES)[number], string> = { veg: "Vegetarian", non_veg: "Non-vegetarian", egg: "Contains egg" };

export const variantSchema = z.object({
  id: z.uuid().optional(),
  name: z.string().trim().min(1, "Name the variant").max(60),
  price: moneyText,
  isDefault: z.boolean(),
});

export const menuItemSchema = z
  .object({
    name: z.string().trim().min(1, "Enter a name").max(120),
    categoryId: z.uuid("Choose a category"),
    description: optionalText(2000),
    ingredientsText: optionalText(2000),
    price: moneyText,
    compareAtPrice: optionalMoneyText,
    dietType: z.enum(DIET_TYPES),
    isVegan: z.boolean(),
    isGlutenFree: z.boolean(),
    spiceLevel: z.number().int().min(0).max(3),
    prepTimeMinutes: optionalInt(1, 240),
    portionLabel: optionalText(60),
    caloriesKcal: optionalInt(0, 10000),
    maxQuantityPerOrder: z.number().int().min(1).max(999),
    allowSpecialInstructions: z.boolean(),
    isPopular: z.boolean(),
    isChefRecommended: z.boolean(),
    isBestseller: z.boolean(),
    stationId: z.uuid().nullable(),
    taxRuleId: z.uuid().nullable(),
    allergenIds: z.array(z.uuid()).max(30),
    addonGroupIds: z.array(z.uuid()).max(20),
    variants: z.array(variantSchema).max(12),
  })
  .refine((v) => v.variants.filter((x) => x.isDefault).length <= 1, { path: ["variants"], message: "Only one variant can be the default" })
  .refine((v) => new Set(v.variants.map((x) => x.name.toLowerCase())).size === v.variants.length, {
    path: ["variants"],
    message: "Variant names must be different",
  });
export type MenuItemInput = z.infer<typeof menuItemSchema>;

export const ADDON_GROUP_KINDS = ["addon", "choice", "removal"] as const;
export const ADDON_KIND_LABEL: Record<(typeof ADDON_GROUP_KINDS)[number], string> = {
  addon: "Extras (add-ons)",
  choice: "Choice (pick options)",
  removal: "Removals (e.g. no onion)",
};

export const addonGroupSchema = z
  .object({
    name: z.string().trim().min(1, "Enter a name").max(80),
    kind: z.enum(ADDON_GROUP_KINDS),
    minSelect: z.number().int().min(0).max(20),
    maxSelect: z.number().int().min(1).max(20).nullable(),
    options: z
      .array(
        z.object({
          id: z.uuid().optional(),
          name: z.string().trim().min(1, "Name the option").max(80),
          price: moneyText,
          isAvailable: z.boolean(),
        }),
      )
      .min(1, "Add at least one option")
      .max(30),
  })
  .refine((v) => v.maxSelect === null || v.maxSelect >= v.minSelect, { path: ["maxSelect"], message: "Must be at least the minimum" })
  .refine((v) => v.minSelect <= v.options.length, { path: ["minSelect"], message: "More than the number of options" });
export type AddonGroupInput = z.infer<typeof addonGroupSchema>;

/** GST-style tax rule; component rates must add up to the total rate. Percentages are converted to basis points. */
export const taxRuleSchema = z
  .object({
    name: z.string().trim().min(1, "Enter a name").max(60),
    ratePercent: z.number().min(0).max(100).multipleOf(0.01),
    components: z
      .array(z.object({ name: z.string().trim().min(1).max(20), ratePercent: z.number().min(0).max(100).multipleOf(0.01) }))
      .max(4),
    hsnSacCode: optionalText(12),
    isDefault: z.boolean(),
  })
  .refine(
    (v) => v.components.length === 0 || Math.round(v.components.reduce((s, c) => s + c.ratePercent * 100, 0)) === Math.round(v.ratePercent * 100),
    { path: ["components"], message: "Component rates must add up to the total rate" },
  );
export type TaxRuleInput = z.infer<typeof taxRuleSchema>;
