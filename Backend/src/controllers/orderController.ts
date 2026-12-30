import crypto from "crypto";
import { Request, Response } from "express";
import { pool } from "../config/db";
import { isId } from "../middleware/http";
import { PAYMENT_WINDOW_MINUTES, isCancelled, releaseOrder } from "../utils/orders";
import { PricedLine, ProductRow, money, priceLine, shippingFor } from "../utils/pricing";

/** Dashboard pages that list or open orders. */
export const ORDER_READERS = ["dashboard", "orders", "shipments", "customers", "sales", "payments", "reports"];

const MAX_LINES = 50;
const MAX_QUANTITY = 1000;

/** A checkout problem the customer can act on; anything else is a 500. */
class CheckoutError extends Error {
  constructor(readonly status: number, message: string, readonly code?: string, readonly data?: unknown) {
    super(message);
  }
}

type CartLine = {
  product_id: number;
  variant_id: number | null;
  variant_name: string | null;
  custom_size_request_id: number | null;
  quantity: number;
  /** The price the customer saw. Only compared with ours, never charged. */
  unit_price: number;
};

const parseItems = (raw: unknown): CartLine[] => {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_LINES) {
    throw new CheckoutError(400, "At least one valid order item is required");
  }

  const items = raw.map((item) => {
    const quantity = Number(item?.quantity);
    const hasVariant = item?.variant_id != null;
    const isCustomRequest = item?.custom_size_request_id != null;
    const variantName = item?.variant_name ?? null;

    if (
      !isId(item?.product_id) ||
      (hasVariant && !isId(item.variant_id)) ||
      (isCustomRequest && (!isId(item.custom_size_request_id) || quantity !== 1)) ||
      (variantName !== null && (typeof variantName !== "string" || variantName.length > 200)) ||
      !Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY ||
      !Number.isFinite(Number(item?.unit_price))
    ) {
      throw new CheckoutError(400, "At least one valid order item is required");
    }

    return {
      product_id: Number(item.product_id),
      variant_id: hasVariant ? Number(item.variant_id) : null,
      variant_name: variantName,
      custom_size_request_id: isCustomRequest ? Number(item.custom_size_request_id) : null,
      quantity,
      unit_price: Number(item.unit_price),
    };
  });

  if (items.some((item) => item.custom_size_request_id) && items.length !== 1) {
    throw new CheckoutError(400, "A custom size quotation must be ordered on its own.");
  }
  return items;
};

const findByIdempotencyKey = async (userId: number, key: string) => {
  const result = await pool.query(`SELECT * FROM orders WHERE user_id = $1 AND idempotency_key = $2`, [userId, key]);
  return result.rows[0];
};

// ========================================
// CREATE ORDER
// { shipping_address_id, idempotency_key, items: [{ product_id, variant_id, variant_name,
//   custom_size_request_id, quantity, unit_price }] }
// Names, prices, totals, order number and statuses are always decided here.
// ========================================
export const createOrder = async (req: Request, res: Response) => {
  const userId = req.user!.id;
  const { shipping_address_id, idempotency_key } = req.body ?? {};
  const key = typeof idempotency_key === "string" && idempotency_key.trim() ? idempotency_key.trim() : null;

  // A repeated submit gets the order it already created, for as long as that is still awaiting payment.
  const sendExisting = (order: any) =>
    order.payment_expires_at && !isCancelled(order.status)
      ? res.status(200).json({ success: true, message: "Order already created", data: order })
      : res.status(409).json({
          success: false,
          code: "ORDER_CLOSED",
          message: "This checkout was already completed. Please start a new one.",
        });

  if (key && key.length > 100) {
    return res.status(400).json({ success: false, message: "Invalid idempotency key" });
  }

  const client = await pool.connect();
  try {
    const items = parseItems(req.body?.items);
    if (!isId(shipping_address_id)) throw new CheckoutError(400, "Please choose a delivery address");

    if (key) {
      const existing = await findByIdempotencyKey(userId, key);
      if (existing) return sendExisting(existing);
    }

    await client.query("BEGIN");

    const address = await client.query(`SELECT id FROM addresses WHERE id = $1 AND user_id = $2`, [shipping_address_id, userId]);
    if (address.rows.length === 0) throw new CheckoutError(400, "Invalid shipping address");

    const productResult = await client.query<ProductRow & { is_available: boolean }>(
      `SELECT p.id, p.name, p.sku, p.price, p.discount_price, p.specifications,
              c.name AS category_name, sc.name AS sub_category_name,
              (p.status = 'active' AND c.is_active = TRUE
                AND (p.sub_category_id IS NULL OR sc.is_active = TRUE)) AS is_available,
              COALESCE((SELECT json_agg(json_build_object(
                'id', v.id, 'variant_name', v.variant_name, 'sku', v.sku,
                'price', v.price, 'attributes', v.attributes) ORDER BY v.id)
                FROM product_variants v WHERE v.product_id = p.id AND v.is_active = TRUE), '[]'::json) AS variants
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
       LEFT JOIN sub_categories sc ON sc.id = p.sub_category_id
       WHERE p.id = ANY($1::int[])`,
      [items.map((item) => item.product_id)]
    );
    const products = new Map(productResult.rows.map((row) => [row.id, row]));

    const lines: (PricedLine & { item: CartLine; name: string; totalPrice: number })[] = [];
    for (const item of items) {
      const product = products.get(item.product_id);
      if (!product || (!product.is_available && !item.custom_size_request_id)) {
        throw new CheckoutError(409, `${product?.name ?? "A product in your cart"} is no longer available. Please remove it and try again.`, "UNAVAILABLE");
      }

      let priced: PricedLine | null;
      if (item.custom_size_request_id) {
        const quoteResult = await client.query(
          `SELECT product_id, quotation_amount, additional_charges, status, customer_decision, order_id
           FROM custom_size_requests WHERE id = $1 AND customer_id = $2 FOR UPDATE`,
          [item.custom_size_request_id, userId]
        );
        const quote = quoteResult.rows[0];
        if (!quote || quote.status !== "Approved" || quote.customer_decision !== "Accepted" || quote.order_id ||
            Number(quote.product_id) !== item.product_id || !(Number(quote.quotation_amount) > 0)) {
          throw new CheckoutError(409, "The accepted custom size quotation is unavailable or has changed. Please review your request.");
        }
        // Additional charges are part of what the customer accepted
        priced = { unitPrice: money(Number(quote.quotation_amount) + Number(quote.additional_charges ?? 0)), variantId: null, optionLabel: item.variant_name, sku: product.sku };
      } else {
        priced = priceLine(product, { variantId: item.variant_id, label: item.variant_name });
        if (!priced) {
          throw new CheckoutError(409, `The selected option for ${product.name} is no longer available. Please choose it again.`, "UNAVAILABLE");
        }
      }

      lines.push({
        ...priced,
        item,
        name: (priced.optionLabel ? `${product.name} - ${priced.optionLabel}` : product.name).slice(0, 200),
        totalPrice: money(priced.unitPrice * item.quantity),
      });
    }

    // The customer must agree to the amount: never charge a price they have not seen.
    if (lines.some((line) => Math.abs(line.unitPrice - line.item.unit_price) > 0.009)) {
      throw new CheckoutError(409, "Some prices have changed since you added these items. Please review the updated total and continue.", "PRICE_CHANGED", {
        items: lines.map((line) => ({
          product_id: line.item.product_id,
          variant_id: line.item.variant_id,
          variant_name: line.item.variant_name,
          unit_price: line.unitPrice,
        })),
      });
    }

    // Reserve stock in the same transaction, in a fixed order so that concurrent
    // checkouts can neither oversell the last item nor deadlock.
    const stocked = lines.filter((line) => !line.item.custom_size_request_id);
    stocked.sort((a, b) => a.item.product_id - b.item.product_id || (a.variantId ?? 0) - (b.variantId ?? 0));
    for (const line of stocked) {
      const reserved = line.variantId
        ? await client.query(
            `UPDATE product_variants SET stock_quantity = stock_quantity - $1
             WHERE id = $2 AND is_active = TRUE AND stock_quantity >= $1`,
            [line.item.quantity, line.variantId]
          )
        : await client.query(
            `UPDATE products SET stock_quantity = stock_quantity - $1, updated_at = NOW()
             WHERE id = $2 AND stock_quantity >= $1`,
            [line.item.quantity, line.item.product_id]
          );
      if (reserved.rowCount !== 1) throw new CheckoutError(409, `Insufficient stock for ${line.name}`, "OUT_OF_STOCK");
    }

    const subtotal = money(lines.reduce((sum, line) => sum + line.totalPrice, 0));
    const shipping = shippingFor(subtotal);

    const orderResult = await client.query(
      `INSERT INTO orders
         (order_number, user_id, shipping_address_id, subtotal, discount_amount, shipping_charge,
          tax_amount, total_amount, status, payment_status, idempotency_key, payment_expires_at)
       VALUES ($1, $2, $3, $4, 0, $5, 0, $6, 'order_placed', 'pending', $7, NOW() + make_interval(mins => $8))
       RETURNING *`,
      [
        `ORD-${Date.now()}${crypto.randomInt(100, 1000)}`,
        userId,
        shipping_address_id,
        subtotal,
        shipping,
        money(subtotal + shipping),
        key,
        PAYMENT_WINDOW_MINUTES,
      ]
    );
    const order = orderResult.rows[0];

    for (const line of lines) {
      await client.query(
        `INSERT INTO order_items
          (order_id, product_id, variant_id, product_name, sku, quantity, unit_price, discount_amount, total_price, inventory_deducted)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 0, $8, $9)`,
        [
          order.id, line.item.product_id, line.variantId, line.name, line.sku, line.item.quantity,
          line.unitPrice, line.totalPrice, !line.item.custom_size_request_id,
        ]
      );
      if (line.item.custom_size_request_id) {
        await client.query(
          `UPDATE custom_size_requests SET order_id = $2, updated_at = NOW() WHERE id = $1`,
          [line.item.custom_size_request_id, order.id]
        );
      }
    }

    const shipmentResult = await client.query(
      `INSERT INTO shipments (order_id, shipment_status, shipping_address_id) VALUES ($1, 'order_placed', $2) RETURNING *`,
      [order.id, shipping_address_id]
    );

    await client.query("COMMIT");

    return res.status(201).json({
      success: true,
      message: "Order and shipment created successfully",
      data: { ...order, shipment: shipmentResult.rows[0] },
    });
  } catch (error: any) {
    await client.query("ROLLBACK").catch(() => undefined);

    if (error instanceof CheckoutError) {
      return res.status(error.status).json({ success: false, code: error.code, message: error.message, data: error.data });
    }
    // Two simultaneous submits: the other one won, so return its order.
    if (key && error?.code === "23505" && error.constraint === "uq_orders_user_idempotency") {
      const existing = await findByIdempotencyKey(userId, key);
      if (existing) return sendExisting(existing);
    }

    console.error("Create order error:", error);
    return res.status(500).json({ success: false, message: "Failed to create order and shipment" });
  } finally {
    client.release();
  }
};

// ========================================
// GET ALL ORDERS WITH CUSTOMER + ADDRESS
// ========================================
export const getOrders = async (_req: Request, res: Response) => {
  try {
    const result = await pool.query(
      `
      SELECT
        o.*,

        -- Customer details
        u.name AS customer_name,
        u.email AS customer_email,
        u.phone AS customer_phone,

        -- Shipping address details
        a.address_line1,
        a.address_line2,
        a.city AS shipping_city,
        a.state AS shipping_state,
        a.postal_code AS shipping_postal_code,
        a.country AS shipping_country,
        a.address_type AS shipping_address_type,

        -- Line items (price_at_purchase is kept for the dashboard's invoice view)
        COALESCE(
          (
            SELECT json_agg(
              json_build_object(
                'id', i.id,
                'product_id', i.product_id,
                'product_name', i.product_name,
                'image_url', (
  SELECT pi.image_url
  FROM product_images pi
  WHERE pi.product_id = i.product_id
  ORDER BY pi.is_primary DESC, pi.display_order ASC, pi.id ASC
  LIMIT 1
),
                'quantity', i.quantity,
                'unit_price', i.unit_price,
                'price_at_purchase', i.unit_price,
                'total_price', i.total_price
              )
              ORDER BY i.id
            )
            FROM order_items i
            WHERE i.order_id = o.id
          ),
          '[]'::json
        ) AS items

      FROM orders o

      LEFT JOIN users u
        ON o.user_id = u.id

      LEFT JOIN addresses a
        ON o.shipping_address_id = a.id

      ORDER BY o.id DESC
      `
    );

    res.status(200).json({
      success: true,
      data: result.rows,
    });
  } catch (error: any) {
    console.error("Get orders error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to fetch orders",
      error: error.message,
    });
  }
};

// ========================================
// GET ORDER BY ID WITH CUSTOMER + ADDRESS
// ========================================
export const getOrderById = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    // Customers see their own orders. Staff need one of the pages that shows orders.
    const viewer = await pool.query(`SELECT role, is_active, permissions FROM users WHERE id = $1`, [req.user!.id]);
    const { role, is_active, permissions } = viewer.rows[0] ?? {};
    const canSeeAll =
      is_active === true &&
      (role === "admin" ||
        (role === "employee" && ORDER_READERS.some((page) => permissions?.includes(page))));

    const result = await pool.query(
      `
      SELECT
        o.*,

        -- Customer details
        u.name AS customer_name,
        u.email AS customer_email,
        u.phone AS customer_phone,

        -- Shipping address details
        a.address_line1,
        a.address_line2,
        a.city AS shipping_city,
        a.state AS shipping_state,
        a.postal_code AS shipping_postal_code,
        a.country AS shipping_country,
        a.address_type AS shipping_address_type,

        -- Shipment details
        s.tracking_number,
        s.courier_name,
        s.shipment_status,
        s.shipped_at,
        s.estimated_delivery,
        s.delivered_at,

        -- Line items (price_at_purchase is kept for the dashboard's invoice view)
        COALESCE(
          (
            SELECT json_agg(
              json_build_object(
                'id', i.id,
                'product_id', i.product_id,
                'product_name', i.product_name,
                'image_url', (
  SELECT pi.image_url
  FROM product_images pi
  WHERE pi.product_id = i.product_id
  ORDER BY pi.is_primary DESC, pi.display_order ASC, pi.id ASC
  LIMIT 1
),
                'quantity', i.quantity,
                'unit_price', i.unit_price,
                'price_at_purchase', i.unit_price,
                'total_price', i.total_price
              )
              ORDER BY i.id
            )
            FROM order_items i
            WHERE i.order_id = o.id
          ),
          '[]'::json
        ) AS items

      FROM orders o

      LEFT JOIN users u
        ON o.user_id = u.id

      LEFT JOIN addresses a
        ON o.shipping_address_id = a.id

      LEFT JOIN LATERAL (
        SELECT
          s.tracking_number,
          s.courier_name,
          s.shipment_status,
          s.shipped_at,
          s.estimated_delivery,
          s.delivered_at
        FROM shipments s
        WHERE s.order_id = o.id
        ORDER BY s.id DESC
        LIMIT 1
      ) s ON true

      WHERE (o.order_number = $1 OR o.id::text = $1)
        AND ($2::boolean OR o.user_id = $3)
      LIMIT 1
      `,
      [id, canSeeAll, req.user!.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }

    res.status(200).json({
      success: true,
      data: result.rows[0],
    });
  } catch (error: any) {
    console.error("Get order by ID error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to fetch order",
      error: error.message,
    });
  }
};

// ========================================
// UPDATE ORDER (staff)
// Only the fields sent are changed. Amounts and line items are fixed once an order is placed.
// ========================================
const ORDER_STATUSES = [
  "pending", "order_placed", "order_confirmed", "processing", "packaging", "ready_to_ship",
  "in_transit", "out_for_delivery", "delivered", "cancelled", "returned",
];
const ORDER_PAYMENT_STATUSES = ["pending", "paid", "failed", "refunded"];

export const updateOrder = async (req: Request, res: Response) => {
  const { id } = req.params;
  const { status, payment_status, notes, shipping_address_id } = req.body ?? {};

  const nextStatus = status === undefined
    ? undefined
    : String(status).trim().toLowerCase().replace(/[ -]+/g, "_").replace(/^canceled$/, "cancelled");
  if (nextStatus !== undefined && !ORDER_STATUSES.includes(nextStatus)) {
    return res.status(400).json({ success: false, message: "Invalid order status" });
  }
  if (payment_status !== undefined && !ORDER_PAYMENT_STATUSES.includes(payment_status)) {
    return res.status(400).json({ success: false, message: "Invalid payment status" });
  }
  if (notes !== undefined && notes !== null && typeof notes !== "string") {
    return res.status(400).json({ success: false, message: "Invalid notes" });
  }
  if (shipping_address_id !== undefined && !isId(shipping_address_id)) {
    return res.status(400).json({ success: false, message: "Invalid shipping address" });
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const current = await client.query(`SELECT id, user_id, status FROM orders WHERE id = $1 FOR UPDATE`, [id]);
    const order = current.rows[0];
    if (!order) {
      await client.query("ROLLBACK");
      return res.status(404).json({ success: false, message: "Order not found" });
    }

    // Its stock has been released, so it may already be sold to someone else.
    if (isCancelled(order.status) && nextStatus !== undefined && nextStatus !== "cancelled") {
      await client.query("ROLLBACK");
      return res.status(409).json({ success: false, message: "A cancelled order cannot be reopened" });
    }

    // The goods have left; that is a return, and its stock comes back only when they do.
    if (nextStatus === "cancelled" && ["delivered", "returned"].includes(order.status)) {
      await client.query("ROLLBACK");
      return res.status(409).json({ success: false, message: `This order is already ${order.status}, so it cannot be cancelled` });
    }

    if (shipping_address_id !== undefined) {
      const address = await client.query(`SELECT id FROM addresses WHERE id = $1 AND user_id = $2`, [shipping_address_id, order.user_id]);
      if (address.rows.length === 0) {
        await client.query("ROLLBACK");
        return res.status(400).json({ success: false, message: "Invalid shipping address" });
      }
    }

    const cancelling = nextStatus === "cancelled" && !isCancelled(order.status);
    if (cancelling) {
      await releaseOrder(client, order.id);
      // Nothing more will be collected. Money already received stays "paid" until it is refunded.
      await client.query(
        `UPDATE payments SET payment_status = 'failed', failure_reason = COALESCE(failure_reason, 'Order was cancelled'), updated_at = NOW()
         WHERE order_id = $1 AND payment_status = 'pending'`,
        [order.id]
      );
    }

    const result = await client.query(
      `UPDATE orders SET
         status = COALESCE($1, status),
         payment_status = COALESCE($2, CASE WHEN $7::boolean AND payment_status = 'pending' THEN 'failed' ELSE payment_status END),
         notes = CASE WHEN $3::boolean THEN $4 ELSE notes END,
         shipping_address_id = COALESCE($5, shipping_address_id),
         updated_at = NOW()
       WHERE id = $6
       RETURNING *`,
      [nextStatus, payment_status, notes !== undefined, notes || null, shipping_address_id, order.id, cancelling]
    );

    await client.query("COMMIT");
    res.status(200).json({ success: true, message: "Order updated successfully", data: result.rows[0] });
  } catch (error: any) {
    await client.query("ROLLBACK").catch(() => undefined);
    console.error("Update order error:", error);
    res.status(500).json({ success: false, message: "Failed to update order" });
  } finally {
    client.release();
  }
};

// ========================================
// DELETE ORDER (staff)
// ========================================
export const deleteOrder = async (req: Request, res: Response) => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const existing = await client.query(`SELECT id FROM orders WHERE id = $1 FOR UPDATE`, [req.params.id]);
    if (existing.rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ success: false, message: "Order not found" });
    }

    await releaseOrder(client, existing.rows[0].id);
    const result = await client.query(`DELETE FROM orders WHERE id = $1 RETURNING *`, [existing.rows[0].id]);
    await client.query("COMMIT");

    res.status(200).json({ success: true, message: "Order deleted successfully", data: result.rows[0] });
  } catch (error: any) {
    await client.query("ROLLBACK").catch(() => undefined);
    if (error?.code === "23503") {
      return res.status(409).json({
        success: false,
        message: "This order has a shipment, payment or return, so it cannot be deleted. Cancel it instead.",
      });
    }
    console.error("Delete order error:", error);
    res.status(500).json({ success: false, message: "Failed to delete order" });
  } finally {
    client.release();
  }
};

// ========================================
// GET LOGGED-IN USER'S OWN ORDERS (GET /api/orders/my)
// ========================================
export const getMyOrders = async (req: Request, res: Response) => {
  try {
    const result = await pool.query(
      `
      SELECT
        o.id,
        o.order_number,
        o.subtotal,
        o.discount_amount,
        o.shipping_charge,
        o.tax_amount,
        o.total_amount,
        o.status,
        o.payment_status,
        o.created_at,
        a.address_line1,
        a.address_line2,
        a.city AS shipping_city,
        a.state AS shipping_state,
        a.postal_code AS shipping_postal_code,
        s.tracking_number,
        s.courier_name,
        s.shipment_status,
        s.estimated_delivery,
        COALESCE(
          (
            SELECT json_agg(
              json_build_object(
                'id', i.id,
                'product_name', i.product_name,
'image_url', (
  SELECT pi.image_url
  FROM product_images pi
  WHERE pi.product_id = i.product_id
  ORDER BY pi.is_primary DESC, pi.display_order ASC, pi.id ASC
  LIMIT 1
),
'quantity', i.quantity,
                'unit_price', i.unit_price,
                'total_price', i.total_price
              )
              ORDER BY i.id
            )
            FROM order_items i
            WHERE i.order_id = o.id
          ),
          '[]'::json
        ) AS items
      FROM orders o
      LEFT JOIN addresses a ON o.shipping_address_id = a.id
      LEFT JOIN LATERAL (
        SELECT
          s.tracking_number,
          s.courier_name,
          s.shipment_status,
          s.estimated_delivery
        FROM shipments s
        WHERE s.order_id = o.id
        ORDER BY s.id DESC
        LIMIT 1
      ) s ON true
      WHERE o.user_id = $1
      ORDER BY o.id DESC
      `,
      [req.user!.id]
    );

    res.status(200).json({ success: true, data: result.rows });
  } catch (error: any) {
    console.error("Get my orders error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to fetch your orders",
    });
  }
};
