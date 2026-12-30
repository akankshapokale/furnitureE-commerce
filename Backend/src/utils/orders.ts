import { PoolClient } from "pg";

/** How long an unpaid online order keeps its stock reserved. */
export const PAYMENT_WINDOW_MINUTES = 60;

export const isCancelled = (status: unknown) =>
  ["cancelled", "canceled"].includes(String(status ?? "").trim().toLowerCase());

// The caller must already hold the lock on the order row.
export const restoreReservedInventory = async (client: PoolClient, orderId: number) => {
  const reserved = await client.query(
    `SELECT id, product_id, variant_id, quantity FROM order_items
     WHERE order_id = $1 AND inventory_deducted = TRUE
     ORDER BY product_id, variant_id FOR UPDATE`,
    [orderId]
  );
  for (const item of reserved.rows) {
    if (item.variant_id) {
      await client.query(`UPDATE product_variants SET stock_quantity = stock_quantity + $1 WHERE id = $2`, [item.quantity, item.variant_id]);
    } else {
      await client.query(`UPDATE products SET stock_quantity = stock_quantity + $1, updated_at = NOW() WHERE id = $2`, [item.quantity, item.product_id]);
    }
    await client.query(`UPDATE order_items SET inventory_deducted = FALSE WHERE id = $1`, [item.id]);
  }
};

/** Everything a cancellation must undo: stock, the payment window and an attached quotation. */
export const releaseOrder = async (client: PoolClient, orderId: number) => {
  await restoreReservedInventory(client, orderId);
  await client.query(`UPDATE custom_size_requests SET order_id = NULL, updated_at = NOW() WHERE order_id = $1`, [orderId]);
  await client.query(`UPDATE orders SET payment_expires_at = NULL WHERE id = $1`, [orderId]);
};
