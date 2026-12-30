// Server-side source of truth for what a cart line costs. It mirrors the price the
// product page shows (website/src/pages/ProductDetails.tsx), so keep the two in step.

export type VariantRow = {
  id: number;
  variant_name: string;
  sku: string | null;
  price: string | number | null;
  attributes: Record<string, unknown> | null;
};

export type ProductRow = {
  id: number;
  name: string;
  sku: string | null;
  price: string | number;
  discount_price: string | number | null;
  specifications: { label?: string | null; value?: string | null }[] | null;
  category_name: string | null;
  sub_category_name: string | null;
  variants: VariantRow[];
};

export type PricedLine = {
  unitPrice: number;
  variantId: number | null;
  /** Size shown to the customer, appended to the product name on the order. */
  optionLabel: string | null;
  sku: string | null;
};

const SIZE_STEP_PRICE = 2000;
const FREE_SHIPPING_FROM = 50000;
const SHIPPING_CHARGE = 499;

export const PARTIAL_COD_ADVANCE_RATE = 0.2;

export const money = (value: number) => Math.round(value * 100) / 100;

export const shippingFor = (subtotal: number) => (subtotal >= FREE_SHIPPING_FROM ? 0 : SHIPPING_CHARGE);

const edgeBanding = (value: string) => value.replace(/\bedge\s+binding\b/gi, "Edge Banding");

const numeric = (value: unknown) => {
  if (value === null || value === undefined) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

/** "2100 × 600 x 750 mm" and "2100x600x750" are the same size. */
const sizeKey = (value: string) => (value.match(/\d+(?:\.\d+)?/g) || []).slice(0, 3).join("x");

export const variantLabel = (variant: VariantRow) => {
  const attributes = variant.attributes ?? {};
  const size = Object.entries(attributes).find(([key]) => /size|dimension/i.test(key))?.[1];
  const label = String(attributes.label ?? "").trim();
  return edgeBanding(label || String(size ?? "").trim() || variant.variant_name);
};

const isChairSet = (product: ProductRow) =>
  [product.category_name, product.sub_category_name].some((name) =>
    /^chairsets?$/.test((name ?? "").toLowerCase().replace(/[^a-z0-9]/g, ""))
  );

const sizeOptions = (product: ProductRow): string[] => {
  if (isChairSet(product)) return [];
  const spec = product.specifications?.find((item) =>
    /^(?:dimensions?|size|available sizes?)(?:\b|\s*\()/i.test((item.label ?? "").trim())
  );
  return [...new Set(edgeBanding(spec?.value ?? "").split(/[|;\n]+/).map((size) => size.trim()).filter(Boolean))];
};

/** Returns null when the chosen option does not exist (any more). */
export const priceLine = (
  product: ProductRow,
  selection: { variantId?: number | null; label?: string | null }
): PricedLine | null => {
  const base = numeric(product.discount_price) || Number(product.price);
  const label = selection.label?.trim() || null;
  const isCustom = !!label && /^custom:/i.test(label);

  // Saving a product in the dashboard recreates its variants, so an id kept in a
  // customer's cart can be stale: fall back to the size they picked.
  const variant = selection.variantId
    ? product.variants.find((item) => item.id === selection.variantId) ??
      (label && !isCustom ? product.variants.find((item) => variantLabel(item) === label) : undefined)
    : undefined;
  if (selection.variantId && !variant) return null;

  const options = sizeOptions(product);
  let unitPrice = base;

  if (variant) {
    const own = numeric(variant.price);
    const difference = numeric(variant.attributes?.price_diff);
    if (own !== null) unitPrice = own;
    else if (difference !== null) unitPrice = base + difference;
    else if (!isCustom) {
      unitPrice = base + Math.max(0, options.findIndex((size) => sizeKey(size) === sizeKey(variantLabel(variant)))) * SIZE_STEP_PRICE;
    }
  } else if (label && !isCustom) {
    const index = options.findIndex((size) => sizeKey(size) === sizeKey(label));
    if (index === -1) return null;
    unitPrice = base + index * SIZE_STEP_PRICE;
  }

  return {
    unitPrice: money(unitPrice),
    variantId: variant?.id ?? null,
    optionLabel: isCustom ? label!.slice(0, 80) : variant ? variantLabel(variant) : label,
    sku: variant?.sku ?? product.sku,
  };
};
