import assert from "node:assert/strict";
import test from "node:test";
import { priceLine, shippingFor, ProductRow } from "../src/utils/pricing";

const product = (extra: Partial<ProductRow> = {}): ProductRow => ({
  id: 1, name: "Desk", sku: "D1", price: "15000.00", discount_price: "12000.00", specifications: null,
  category_name: "Office", sub_category_name: null, variants: [], ...extra,
});
const sizes = [{ label: "Available Sizes(L x W x H)", value: "900x600x750 | 1200x600x750 | 1500 × 600 × 750" }];
const variant = { id: 5, variant_name: "Table Size: 5×2 ft", sku: "V5", price: null, attributes: { type: "size", group: "Table Size", label: "5×2 ft", price_diff: "3000" } };

test("uses the selling price, or the regular price when there is no discount", () => {
  assert.equal(priceLine(product(), {})!.unitPrice, 12000);
  assert.equal(priceLine(product({ discount_price: null }), {})!.unitPrice, 15000);
});

test("each further listed size adds 2000, whatever the separator", () => {
  assert.equal(priceLine(product({ specifications: sizes }), { label: "900x600x750" })!.unitPrice, 12000);
  assert.equal(priceLine(product({ specifications: sizes }), { label: "1500 × 600 × 750" })!.unitPrice, 16000);
});

test("an unknown size is refused, a custom size costs the base price", () => {
  assert.equal(priceLine(product({ specifications: sizes }), { label: "1x1x1" }), null);
  assert.equal(priceLine(product({ specifications: sizes }), { label: "Custom: 10 × 20 × 30 cm" })!.unitPrice, 12000);
});

test("variant price wins over its price difference", () => {
  assert.equal(priceLine(product({ variants: [variant] }), { variantId: 5 })!.unitPrice, 15000);
  assert.equal(priceLine(product({ variants: [{ ...variant, price: "8499.00" }] }), { variantId: 5 })!.unitPrice, 8499);
});

test("a variant recreated under a new id is found by its label, otherwise refused", () => {
  assert.equal(priceLine(product({ variants: [variant] }), { variantId: 99, label: "5×2 ft" })!.variantId, 5);
  assert.equal(priceLine(product({ variants: [variant] }), { variantId: 99, label: "9×9 ft" }), null);
});

test("delivery is free from 50000", () => {
  assert.equal(shippingFor(49999), 499);
  assert.equal(shippingFor(50000), 0);
});
