/** Client-side cart. Prices here are display estimates only; the server prices every order. */
export type CartLine = {
  key: string;
  itemId: string;
  name: string;
  variantId: string | null;
  variantName: string | null;
  addonIds: string[];
  addonNames: string[];
  quantity: number;
  unitMinor: number;
  instructions: string;
  maxQuantity: number;
};

export function lineKey(
  itemId: string,
  variantId: string | null,
  addonIds: string[],
  instructions: string,
) {
  return [
    itemId,
    variantId ?? "",
    [...addonIds].sort().join(","),
    instructions.trim(),
  ].join("|");
}

export function addLine(cart: CartLine[], line: CartLine): CartLine[] {
  const existing = cart.find((l) => l.key === line.key);
  if (!existing) return [...cart, line];
  return cart.map((l) =>
    l.key === line.key
      ? { ...l, quantity: Math.min(l.maxQuantity, l.quantity + line.quantity) }
      : l,
  );
}

export function setQuantity(
  cart: CartLine[],
  key: string,
  quantity: number,
): CartLine[] {
  return quantity <= 0
    ? cart.filter((l) => l.key !== key)
    : cart.map((l) =>
        l.key === key
          ? { ...l, quantity: Math.min(l.maxQuantity, quantity) }
          : l,
      );
}

export const cartCount = (cart: CartLine[]) =>
  cart.reduce((n, l) => n + l.quantity, 0);
export const cartEstimate = (cart: CartLine[]) =>
  cart.reduce((n, l) => n + l.unitMinor * l.quantity, 0);

export function parseStoredCart(raw: string | null): CartLine[] {
  if (!raw) return [];
  try {
    const value = JSON.parse(raw) as unknown;
    if (!Array.isArray(value)) return [];
    return value.filter(
      (l): l is CartLine =>
        typeof l === "object" &&
        l !== null &&
        typeof l.key === "string" &&
        typeof l.itemId === "string" &&
        Number.isInteger(l.quantity) &&
        l.quantity > 0 &&
        Array.isArray(l.addonIds),
    );
  } catch {
    return [];
  }
}
