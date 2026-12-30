import { KEY_SECRET, WEBHOOK_SECRET, addAddress, addProduct, addUser, call, gateway, mail, one, outbox, pool, sign, start, stop } from "./helpers";
import assert from "node:assert/strict";
import test, { after, before, beforeEach } from "node:test";
import jwt from "jsonwebtoken";
import { expireUnpaidOrders } from "../src/utils/payments";

type User = Awaited<ReturnType<typeof addUser>>;
let customer: User, other: User, admin: User, shipper: User, address: number;
let keys = 0;

before(async () => {
  await start();
  customer = await addUser("customer");
  other = await addUser("other");
  admin = await addUser("admin", "admin");
  shipper = await addUser("shipper", "employee", ["shipments"]);
  address = await addAddress(customer.id);
});
after(stop);
beforeEach(() => { gateway.offline = false; });

const stockOf = async (id: number) => (await one(`SELECT stock_quantity FROM products WHERE id = $1`, [id])).stock_quantity;
const checkout = (item: Record<string, unknown>, extra: Record<string, unknown> = {}, token = customer.token) =>
  call("POST", "/api/orders", {
    token,
    body: { shipping_address_id: address, idempotency_key: `key-${keys++}`, items: [{ quantity: 1, unit_price: 12000, ...item }], ...extra },
  });
const placeOrder = async (quantity = 1) => {
  const product = await addProduct();
  const { body } = await checkout({ product_id: product, quantity });
  return { product, ...body.data } as { product: number; id: number; order_number: string; total_amount: string };
};
const openPayment = (order_id: number, method = "upi", token = customer.token) => call("POST", "/api/payments", { token, body: { order_id, method } });
const verify = (payment: { id: string; order_id: string }, token = customer.token, signature?: string) =>
  call("POST", "/api/payments/verify", {
    token,
    body: {
      razorpay_order_id: payment.order_id, razorpay_payment_id: payment.id,
      razorpay_signature: signature ?? sign(`${payment.order_id}|${payment.id}`, KEY_SECRET),
    },
  });
const webhook = (event: string, entity: unknown, id: string, extra = {}) => {
  const body = JSON.stringify({ event, payload: { payment: { entity }, ...extra } });
  return call("POST", "/api/payments/webhook", { body, headers: { "x-razorpay-signature": sign(body, WEBHOOK_SECRET), "x-razorpay-event-id": id } });
};
const orderRow = (id: number) => one(`SELECT * FROM orders WHERE id = $1`, [id]);

/* ---------- access ---------- */

test("private endpoints need a token", async () => {
  for (const [method, route] of [
    ["GET", "/api/payments"], ["GET", "/api/payments/1"], ["POST", "/api/payments"], ["POST", "/api/payments/verify"], ["POST", "/api/payments/cod"],
    ["GET", "/api/orders"], ["GET", "/api/orders/1"], ["POST", "/api/orders"], ["GET", "/api/addresses/user/1"], ["GET", "/api/addresses/1"],
    ["PUT", "/api/addresses/1"], ["DELETE", "/api/addresses/1"], ["GET", "/api/order-items"], ["GET", "/api/users"], ["GET", "/api/media"], ["POST", "/api/upload/image"],
  ]) assert.equal((await call(method, route)).status, 401, `${method} ${route}`);
});

test("the mock payment endpoint is gone", async () => {
  assert.equal((await call("POST", "/api/payments/mock", { token: customer.token, body: { order_id: 1 } })).status, 404);
});

test("customers cannot use staff endpoints, and staff only those of their pages", async () => {
  for (const route of ["/api/orders", "/api/payments", "/api/users", "/api/addresses/1", "/api/order-items"]) {
    assert.equal((await call("GET", route, { token: customer.token })).status, 403, route);
  }
  assert.equal((await call("GET", "/api/orders", { token: shipper.token })).status, 200);
  assert.equal((await call("GET", "/api/payments", { token: shipper.token })).status, 403);
  assert.equal((await call("GET", "/api/payments", { token: admin.token })).status, 200);
});

test("tokens that are unsigned, wrongly signed or expired are refused", async () => {
  const claims = { sub: String(customer.id), role: "admin" };
  for (const token of [
    jwt.sign(claims, "", { algorithm: "none" }),
    jwt.sign(claims, "another-secret-another-secret-xx"),
    jwt.sign(claims, process.env.JWT_SECRET!, { algorithm: "HS512" }),
    jwt.sign(claims, process.env.JWT_SECRET!, { expiresIn: -10 }),
  ]) assert.equal((await call("GET", "/api/auth/me", { token })).status, 401);
});

test("a deactivated customer cannot order", async () => {
  const blocked = await addUser("blocked");
  await pool.query(`UPDATE users SET is_active = FALSE WHERE id = $1`, [blocked.id]);
  assert.equal((await checkout({ product_id: 1 }, {}, blocked.token)).status, 401);
});

test("a forged Google credential is refused", async () => {
  assert.equal((await call("POST", "/api/auth/google", { body: {} })).status, 400);
  assert.equal((await call("POST", "/api/auth/google", { body: { credential: "a.b.c" } })).status, 401);
});

test("login with unexpected types is a 400, not a crash", async () => {
  assert.equal((await call("POST", "/api/auth/login", { body: { email: { a: 1 }, password: 1 } })).status, 400);
});

/* ---------- orders ---------- */

test("the server decides names, totals, statuses and stock", async () => {
  const product = await addProduct({ name: "Real Desk", stock: 5 });
  const { status, body } = await checkout({ product_id: product, quantity: 2, product_name: "Fake", total_price: 1 }, { total_amount: 1, subtotal: 1, payment_status: "paid", status: "delivered" });
  assert.equal(status, 201);
  assert.deepEqual([body.data.subtotal, body.data.shipping_charge, body.data.total_amount], ["24000.00", "499.00", "24499.00"]);
  assert.deepEqual([body.data.status, body.data.payment_status], ["order_placed", "pending"]);
  assert.equal((await one(`SELECT product_name FROM order_items WHERE order_id = $1`, [body.data.id])).product_name, "Real Desk");
  assert.equal(await stockOf(product), 3);
});

test("a price that differs from ours is reported, never charged", async () => {
  const product = await addProduct();
  const { status, body } = await checkout({ product_id: product, unit_price: 1 });
  assert.deepEqual([status, body.code, body.data.items[0].unit_price], [409, "PRICE_CHANGED", 12000]);
  assert.equal(await stockOf(product), 10);
});

test("invalid carts are refused", async () => {
  const product = await addProduct();
  const draft = await addProduct({ status: "draft" });
  assert.equal((await checkout({ product_id: product, quantity: 0 })).status, 400);
  assert.equal((await checkout({ product_id: product, quantity: 1.5 })).status, 400);
  assert.equal((await checkout({ product_id: "1; DROP TABLE orders" })).status, 400);
  assert.equal((await checkout({ product_id: product }, { items: [] })).status, 400);
  assert.equal((await checkout({ product_id: draft })).status, 409);
  assert.equal((await checkout({ product_id: product }, { shipping_address_id: await addAddress(other.id) })).status, 400);
  assert.equal(await stockOf(product), 10);
});

test("the last item is sold once when many people want it", async () => {
  const product = await addProduct({ stock: 1 });
  const results = await Promise.all(Array.from({ length: 8 }, () => checkout({ product_id: product })));
  assert.deepEqual(results.map((r) => r.status).sort(), [201, ...Array(7).fill(409)]);
  assert.equal(await stockOf(product), 0);
});

test("submitting the same checkout repeatedly creates one order", async () => {
  const product = await addProduct();
  const results = await Promise.all(Array.from({ length: 5 }, () => checkout({ product_id: product }, { idempotency_key: "same" })));
  assert.equal(new Set(results.map((r) => r.body.data.id)).size, 1);
  assert.equal(results.filter((r) => r.status === 201).length, 1);
  assert.equal(await stockOf(product), 9);
});

test("customers see only their own orders", async () => {
  const order = await placeOrder();
  assert.equal((await call("GET", `/api/orders/${order.id}`, { token: customer.token })).status, 200);
  assert.equal((await call("GET", `/api/orders/${order.order_number}`, { token: customer.token })).status, 200);
  assert.equal((await call("GET", `/api/orders/${order.id}`, { token: other.token })).status, 404);
  assert.equal((await call("GET", `/api/orders/${order.id}`, { token: admin.token })).status, 200);
  // same phone number as the other test users: must not matter
  assert.equal((await call("GET", "/api/orders/my", { token: other.token })).body.data.length, 0);
});

test("an accepted quotation is ordered once, at the quoted price", async () => {
  const product = await addProduct();
  const quote = (await one(
    `INSERT INTO custom_size_requests (request_id, customer_id, customer_name, customer_email, product_id, product_name, length_cm, width_cm, height_cm, status, customer_decision, quotation_amount)
     VALUES ('CSR-1', $1, 'c', 'c@example.test', $2, 'Desk', 1, 1, 1, 'Approved', 'Accepted', 60000) RETURNING id`, [customer.id, product])).id;
  const item = { product_id: product, custom_size_request_id: quote, unit_price: 60000 };
  assert.equal((await checkout(item, {}, other.token)).status, 400); // not their address or quote
  const { status, body } = await checkout(item);
  assert.deepEqual([status, body.data.total_amount], [201, "60000.00"]);
  assert.equal((await checkout(item)).status, 409);
  assert.equal(await stockOf(product), 10);
});

test("a quotation is charged with its additional charges, and can be revised after rejection or expiry", async () => {
  const product = await addProduct();
  const id = (await one(
    `INSERT INTO custom_size_requests (request_id, customer_id, customer_name, customer_email, product_id, product_name, length_cm, width_cm, height_cm, status)
     VALUES ('CSR-2', $1, 'c', 'c@example.test', $2, 'Desk', 1, 1, 1, 'Under Review') RETURNING id`, [customer.id, product])).id;
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const quote = (quotation_amount: number, extra = {}) => call("POST", `/api/custom-size-requests/admin/${id}/quote`, {
    token: admin.token, body: { quotation_amount, additional_charges: 500.5, quotation_details: "Teak", validity_date: today, ...extra },
  });
  const decide = (decision: string, extra = {}) => call("POST", `/api/custom-size-requests/${id}/decision`, { token: customer.token, body: { decision, ...extra } });

  assert.equal((await quote(18500, { validity_date: "2020-01-01" })).status, 400);
  const first = await quote(18500);
  assert.deepEqual([first.status, first.body.data.validity_date, first.body.data.quotation_expired], [200, today, false]);
  assert.equal((await quote(1)).status, 400); // still open for the customer

  const rejected = await decide("Rejected", { reason: "Too much" });
  assert.deepEqual([rejected.status, rejected.body.data.customer_rejection_reason], [200, "Too much"]);
  const second = await quote(17000);
  assert.deepEqual([second.status, second.body.data.status, second.body.data.customer_decision, second.body.data.customer_rejection_reason], [200, "Quotation Sent", null, null]);

  await pool.query(`UPDATE custom_size_requests SET validity_date = '2020-01-01' WHERE id = $1`, [id]);
  assert.equal((await decide("Accepted")).status, 400); // expired
  assert.equal((await call("GET", "/api/custom-size-requests/my", { token: customer.token })).body.data[0].quotation_expired, true);
  const third = await quote(16000);
  assert.equal(third.status, 200);

  // a page that still shows the previous quotation cannot accept the new one
  assert.equal((await decide("Accepted", { quotation_sent_at: second.body.data.quotation_sent_at })).status, 409);
  assert.equal((await decide("Accepted", { quotation_sent_at: third.body.data.quotation_sent_at })).status, 200);
  assert.equal((await quote(1)).status, 400); // accepted: final

  const item = { product_id: product, custom_size_request_id: id };
  assert.equal((await checkout({ ...item, unit_price: 16000 })).body.code, "PRICE_CHANGED");
  const { status, body } = await checkout({ ...item, unit_price: 16500.5 });
  assert.deepEqual([status, body.data.subtotal], [201, "16500.50"]);
});

test("custom size emails go to the right person, are escaped, and a mail failure changes nothing", async () => {
  const product = await addProduct({ name: "Desk <b>X</b>" });
  outbox.length = 0;
  const created = await call("POST", "/api/custom-size-requests", {
    token: customer.token, body: { productId: product, length: 100, width: 50, height: 70, unit: "CM", additional_requirements: "<script>x</script>" },
  });
  assert.equal(created.status, 201);
  assert.equal(outbox[0].to, "owner@example.test");
  assert.ok(!outbox[0].html.includes("<script>") && !outbox[0].html.includes("<b>X"));

  const route = `/api/custom-size-requests/admin/${created.body.data.id}`;
  await call("POST", `${route}/review`, { token: admin.token, body: {} });
  const body = { quotation_amount: 18500, additional_charges: 500, quotation_details: "Teak", validity_date: "2099-01-05" };
  const quoted = await call("POST", `${route}/quote`, { token: admin.token, body });
  assert.deepEqual([quoted.status, quoted.body.emailed, outbox[1].to], [200, true, "customer@example.test"]);
  assert.match(outbox[1].text, /Total: ₹19,000[\s\S]*Valid until: 5 January 2099[\s\S]*https:\/\/shop\.example\.test\/my-custom-size-requests/);

  await call("POST", `/api/custom-size-requests/${created.body.data.id}/decision`, { token: customer.token, body: { decision: "Rejected", reason: "Costly" } });
  assert.deepEqual([outbox[2].to, /rejected/.test(outbox[2].subject), /Reason: Costly/.test(outbox[2].text)], ["owner@example.test", true, true]);

  mail.broken = true;
  const revised = await call("POST", `${route}/quote`, { token: admin.token, body });
  mail.broken = false;
  assert.deepEqual([revised.status, revised.body.emailed, revised.body.data.status], [200, false, "Quotation Sent"]);
});

/* ---------- payments ---------- */

test("a verified payment marks the order paid, for the order's own amount", async () => {
  const order = await placeOrder();
  const { status, body } = await call("POST", "/api/payments", { token: customer.token, body: { order_id: order.id, method: "card", amount: 1 } });
  assert.deepEqual([status, body.data.amount], [201, 1249900]);
  assert.ok(!JSON.stringify(body).includes(KEY_SECRET));
  assert.equal((await orderRow(order.id)).payment_status, "pending");

  const payment = gateway.pay(body.data.razorpay_order_id, "authorized", "card");
  const verified = await verify(payment);
  assert.deepEqual([verified.status, verified.body.data.order.payment_status, verified.body.data.amount_due_on_delivery], [200, "paid", 0]);
  assert.equal(payment.status, "captured");
  assert.equal((await verify(payment)).status, 200); // repeating it changes nothing
  assert.equal((await one(`SELECT COUNT(*)::int AS n FROM payments WHERE order_id = $1`, [order.id])).n, 1);
});

test("a forged signature, another customer or a failed payment never marks an order paid", async () => {
  const order = await placeOrder();
  const { body } = await openPayment(order.id);
  const failed = gateway.pay(body.data.razorpay_order_id, "failed");
  assert.equal((await verify(failed, customer.token, "0".repeat(64))).status, 400);
  assert.equal((await verify(failed, customer.token, "x")).status, 400);
  assert.equal((await verify(failed)).status, 402);
  assert.equal((await verify(failed, other.token)).status, 404);
  assert.equal((await openPayment(order.id, "upi", other.token)).status, 404);
  assert.equal((await call("POST", "/api/payments/cod", { token: other.token, body: { order_id: order.id } })).status, 404);
  assert.equal((await orderRow(order.id)).payment_status, "pending");
});

test("a cancelled attempt can be retried on the same gateway order", async () => {
  const order = await placeOrder();
  const first = (await openPayment(order.id)).body.data.razorpay_order_id;
  await call("POST", "/api/payments/failure", { token: customer.token, body: { razorpay_order_id: first, reason: "Closed" } });
  assert.equal((await one(`SELECT payment_status FROM payments WHERE razorpay_order_id = $1`, [first])).payment_status, "failed");
  const again = (await openPayment(order.id, "card")).body.data.razorpay_order_id;
  assert.equal(again, first);
  assert.equal((await verify(gateway.pay(again))).status, 200);
});

test("if the confirmation was lost, retrying finds the payment instead of charging again", async () => {
  const order = await placeOrder();
  const { body } = await openPayment(order.id);
  gateway.pay(body.data.razorpay_order_id);
  const retry = await openPayment(order.id);
  assert.deepEqual([retry.status, retry.body.data.already_settled, retry.body.data.order.payment_status], [200, true, "paid"]);
});

test("a gateway outage during verification is reported as pending, not failed", async () => {
  const order = await placeOrder();
  const payment = gateway.pay((await openPayment(order.id)).body.data.razorpay_order_id);
  gateway.offline = true;
  const { status, body } = await verify(payment);
  assert.deepEqual([status, body.code], [502, "CONFIRMING"]);
  gateway.offline = false;
  assert.equal((await verify(payment)).status, 200);
});

test("cash on delivery is confirmed once and stays unpaid", async () => {
  const order = await placeOrder();
  const cod = () => call("POST", "/api/payments/cod", { token: customer.token, body: { order_id: order.id } });
  const results = await Promise.all([cod(), cod(), cod()]);
  assert.ok(results.every((r) => r.status === 201 && r.body.data.amount_due_on_delivery === 12499));
  assert.equal((await one(`SELECT COUNT(*)::int AS n FROM payments WHERE order_id = $1`, [order.id])).n, 1);
  const row = await orderRow(order.id);
  assert.deepEqual([row.payment_status, row.payment_expires_at], ["pending", null]);
});

test("partial COD collects 20% online and leaves the rest due", async () => {
  const order = await placeOrder();
  const { body } = await openPayment(order.id, "partial_cod");
  assert.equal(body.data.amount, 250000);
  const verified = await verify(gateway.pay(body.data.razorpay_order_id));
  assert.deepEqual([verified.body.data.amount_paid_online, verified.body.data.amount_due_on_delivery], [2500, 9999]);
  const row = await orderRow(order.id);
  assert.equal(row.payment_status, "pending");
  assert.match(row.notes, /collect Rs 9999/);
});

/* ---------- webhooks ---------- */

test("webhooks need a valid signature", async () => {
  const response = await call("POST", "/api/payments/webhook", { body: "{}", headers: { "x-razorpay-signature": "bad" } });
  assert.equal(response.status, 400);
  assert.equal((await call("POST", "/api/payments/webhook", { body: "{}" })).status, 400);
});

test("a webhook alone settles the order, and simultaneous reports count once", async () => {
  const order = await placeOrder();
  const payment = gateway.pay((await openPayment(order.id)).body.data.razorpay_order_id);
  const results = await Promise.all([
    webhook("payment.captured", payment, "evt_1"), webhook("payment.captured", payment, "evt_1"),
    webhook("order.paid", payment, "evt_2"), verify(payment),
  ]);
  assert.ok(results.every((r) => r.status === 200));
  assert.equal((await orderRow(order.id)).payment_status, "paid");
  assert.equal((await one(`SELECT COUNT(*)::int AS n FROM payments WHERE order_id = $1 AND payment_status = 'paid'`, [order.id])).n, 1);
  // a late failure event of an earlier attempt must not undo it
  await webhook("payment.failed", { ...payment, id: "pay_old", status: "failed" }, "evt_3");
  assert.equal((await orderRow(order.id)).payment_status, "paid");
});

test("refunds are recorded cumulatively", async () => {
  const order = await placeOrder();
  const payment = gateway.pay((await openPayment(order.id)).body.data.razorpay_order_id);
  await verify(payment);
  await webhook("refund.processed", { ...payment, amount_refunded: 100000 }, "evt_r1");
  const state = () => one(`SELECT p.payment_status, p.refunded_amount, o.payment_status AS order_status FROM payments p JOIN orders o ON o.id = p.order_id WHERE o.id = $1`, [order.id]);
  assert.deepEqual(await state(), { payment_status: "partially_refunded", refunded_amount: "1000.00", order_status: "paid" });
  await webhook("refund.processed", { ...payment, amount_refunded: 1249900 }, "evt_r2");
  assert.deepEqual(await state(), { payment_status: "refunded", refunded_amount: "12499.00", order_status: "refunded" });
});

/* ---------- expiry and cancellation ---------- */

const makeDue = (id: number) => pool.query(`UPDATE orders SET payment_expires_at = NOW() - INTERVAL '1 minute' WHERE id = $1`, [id]);

test("an abandoned order is cancelled and its stock returned once", async () => {
  const order = await placeOrder(3);
  await openPayment(order.id);
  assert.equal(await stockOf(order.product), 7);
  await makeDue(order.id);
  await Promise.all([expireUnpaidOrders(), expireUnpaidOrders()]);
  assert.equal((await orderRow(order.id)).status, "cancelled");
  assert.equal(await stockOf(order.product), 10);
  assert.equal((await openPayment(order.id)).status, 409);
});

test("an order that was paid without us hearing is settled, not cancelled", async () => {
  const order = await placeOrder();
  gateway.pay((await openPayment(order.id)).body.data.razorpay_order_id);
  await makeDue(order.id);
  gateway.offline = true;
  await expireUnpaidOrders();
  assert.equal((await orderRow(order.id)).status, "order_placed"); // could not ask: leave it
  gateway.offline = false;
  await expireUnpaidOrders();
  const row = await orderRow(order.id);
  assert.deepEqual([row.status, row.payment_status], ["order_placed", "paid"]);
});

test("COD, paid and older orders never expire", async () => {
  const order = await placeOrder();
  await pool.query(`UPDATE orders SET payment_expires_at = NULL, created_at = NOW() - INTERVAL '1 year' WHERE id = $1`, [order.id]);
  await expireUnpaidOrders();
  assert.equal((await orderRow(order.id)).status, "order_placed");
});

test("money that arrives for a cancelled order is flagged for a refund", async () => {
  const order = await placeOrder();
  const payment = gateway.pay((await openPayment(order.id)).body.data.razorpay_order_id);
  await call("PUT", `/api/orders/${order.id}`, { token: admin.token, body: { status: "cancelled" } });
  const { body } = await verify(payment);
  assert.equal(body.data.needs_review, true);
  assert.equal((await orderRow(order.id)).status, "cancelled");
});

test("staff edits change only what was sent, and cancelling returns stock once", async () => {
  const order = await placeOrder(2);
  const put = (body: unknown) => call("PUT", `/api/orders/${order.id}`, { token: admin.token, body });
  assert.equal((await put({ status: "processing", total_amount: 1 })).body.data.total_amount, "24499.00");
  assert.equal((await put({ status: "nonsense" })).status, 400);
  await put({ status: "cancelled" });
  await put({ status: "cancelled" });
  assert.equal(await stockOf(order.product), 10);
  assert.equal((await put({ status: "processing" })).status, 409);
  const shipment = await one(`SELECT id FROM shipments WHERE order_id = $1`, [order.id]);
  assert.equal((await call("PUT", `/api/shipments/${shipment.id}`, { token: admin.token, body: { shipment_status: "delivered" } })).status, 409);
  assert.equal((await call("DELETE", `/api/orders/${order.id}`, { token: admin.token })).status, 409);
});

test("cancelling closes what was still to be collected, keeps what was paid, and is refused after delivery", async () => {
  const cancel = (id: number) => call("PUT", `/api/orders/${id}`, { token: admin.token, body: { status: "cancelled" } });
  const payments = async (id: number) => (await pool.query(`SELECT payment_status FROM payments WHERE order_id = $1`, [id])).rows.map((row) => row.payment_status);

  const cod = await placeOrder(2);
  assert.equal((await call("POST", "/api/payments/cod", { token: customer.token, body: { order_id: cod.id } })).status < 300, true);
  assert.equal((await call("PUT", `/api/orders/${cod.id}`, { token: customer.token, body: { status: "cancelled" } })).status, 403);
  assert.equal((await cancel(cod.id)).body.data.payment_status, "failed");
  assert.deepEqual([await payments(cod.id), await stockOf(cod.product)], [["failed"], 10]);

  const paid = await placeOrder();
  await verify(gateway.pay((await openPayment(paid.id)).body.data.razorpay_order_id));
  assert.equal((await cancel(paid.id)).body.data.payment_status, "paid");
  assert.deepEqual([await payments(paid.id), await stockOf(paid.product)], [["paid"], 10]);

  const delivered = await placeOrder();
  await pool.query(`UPDATE orders SET status = 'delivered' WHERE id = $1`, [delivered.id]);
  assert.equal((await cancel(delivered.id)).status, 409);
  assert.equal(await stockOf(delivered.product), 9);
});

test("moving a shipment updates its order", async () => {
  const order = await placeOrder();
  const shipment = await one(`SELECT id FROM shipments WHERE order_id = $1`, [order.id]);
  assert.equal((await call("PUT", `/api/shipments/${shipment.id}`, { token: shipper.token, body: { shipment_status: "shipped" } })).status, 200);
  assert.equal((await orderRow(order.id)).status, "in_transit");
});

/* ---------- catalogue and HTTP ---------- */

test("the public catalogue is paged, cached and refreshed by edits", async () => {
  const product = await addProduct({ name: "Before" });
  await call("PATCH", `/api/products/${product}/status`, { token: admin.token, body: { status: "active" } });
  const first = await call("GET", `/api/products/${product}`);
  assert.equal(first.body.data.name, "Before");
  const etag = first.headers.get("etag")!;
  assert.equal((await call("GET", `/api/products/${product}?_t=1`, { headers: { "If-None-Match": etag, "Cache-Control": "max-age=0" } })).status, 304);
  await call("PATCH", `/api/products/${product}/status`, { token: admin.token, body: { status: "draft" } });
  assert.equal((await call("GET", `/api/products/${product}`)).status, 404);

  const page = await call("GET", "/api/products?page=2&limit=3");
  assert.equal(page.body.data.length, 3);
  assert.equal(page.body.pagination.page, 2);
  assert.equal((await call("GET", "/api/products")).body.data.length, page.body.pagination.total);
  assert.equal((await call("GET", "/api/products/abc")).status, 404);
  assert.equal((await call("GET", "/api/products/99999999999")).status, 404);
});

test("bad input and unknown routes give clean errors", async () => {
  assert.equal((await call("POST", "/api/auth/login", { body: "{bad" })).status, 400);
  assert.equal((await call("GET", "/api/nope")).status, 404);
  const health = await call("GET", "/api/health");
  assert.deepEqual(health.body, { status: "ok", database: "connected" });
  assert.ok(health.headers.get("x-content-type-options"));
});

test("website settings can be read and saved", async () => {
  assert.equal((await call("GET", "/api/website-control")).status, 200);
  assert.equal((await call("PUT", "/api/website-control", { token: admin.token, body: { section_key: "categories", heading: "Shop" } })).status, 200);
  assert.equal((await call("GET", "/api/website-control")).body.data[0].heading, "Shop");
});

test("uploads are judged by content, not by their claimed type", async () => {
  const send = (content: Buffer | string) => {
    const boundary = "xx";
    return call("POST", "/api/upload/image", {
      token: admin.token,
      body: `--${boundary}\r\nContent-Disposition: form-data; name="image"; filename="a.png"\r\nContent-Type: image/png\r\n\r\n${content}\r\n--${boundary}--\r\n`,
      headers: { "Content-Type": `multipart/form-data; boundary=${boundary}` },
    });
  };
  assert.equal((await send("<script>alert(1)</script>")).status, 400);
  assert.equal((await call("DELETE", "/api/media/furniture-migration%2Fx", { token: admin.token })).status, 404);
});

test("repeated sign-in attempts are limited", async () => {
  let limited = false;
  for (let i = 0; i < 25 && !limited; i++) limited = (await call("POST", "/api/auth/login", { body: { email: "a@b.c", password: "x" }, headers: { "X-Forwarded-For": "10.0.0.1" } })).status === 429;
  assert.ok(limited);
});

/* ---------- reviews ---------- */

test("a customer can review with only a star rating, and it shows once approved", async () => {
  const product = await addProduct();
  const route = `/api/products/${product}/reviews`;
  const shown = async () => (await call("GET", route)).body.data;

  assert.equal((await call("POST", route, { body: { rating: 4 } })).status, 401);
  assert.equal((await call("POST", route, { token: customer.token, body: { title: "Nice", comment: "" } })).status, 400);
  assert.equal((await call("POST", route, { token: customer.token, body: { rating: 4, title: "Good Product", comment: "" } })).status, 201);
  assert.equal((await call("POST", route, { token: customer.token, body: { rating: 5 } })).status, 409);
  assert.equal((await shown()).summary.count, 0);

  const review = await one(`SELECT id, title, comment, status, is_verified_purchase FROM product_reviews WHERE product_id = $1`, [product]);
  assert.deepEqual({ ...review, id: 0 }, { id: 0, title: "Good Product", comment: null, status: "pending", is_verified_purchase: false });

  assert.equal((await call("PUT", `/api/reviews/${review.id}`, { token: admin.token, body: { status: "approved" } })).status, 200);
  assert.deepEqual([(await shown()).summary.count, (await shown()).summary.average], [1, 4]);
});

/* ---------- contact ---------- */

test("a contact message reaches the shop, and a failed one is never reported as sent", async () => {
  process.env.ADMIN_EMAIL = "shop@example.test";
  const send = (body: unknown) => call("POST", "/api/contact", { body });
  const valid = { name: "Asha\r\nBcc: x@y.z", email: "asha@example.test", message: "Hello <b>there</b>" };
  outbox.length = 0;

  for (const bad of [{}, { ...valid, message: " " }, { ...valid, email: "nope" }, { ...valid, email: "a@b.c, d@e.f" }, { ...valid, message: "x".repeat(5001) }, { ...valid, name: { a: 1 } }]) {
    assert.equal((await send(bad)).status, 400);
  }
  assert.equal(outbox.length, 0);

  assert.equal((await send(valid)).status, 201);
  assert.equal(outbox.length, 1);
  assert.deepEqual([outbox[0].to, outbox[0].replyTo?.address], ["shop@example.test", "asha@example.test"]);
  assert.ok(!/[\r\n]/.test(outbox[0].subject));
  assert.ok(outbox[0].text.includes("Hello <b>there</b>") && !outbox[0].html.includes("<b>there"));

  mail.broken = true;
  const failed = await send(valid);
  mail.broken = false;
  assert.equal(failed.status, 503);
});
