import { API_URL } from "../auth/authContext";

export type OnlineMethod = "upi" | "card" | "netbanking" | "partial_cod";

export interface PaymentResult {
  order: { id: number; order_number: string; status: string; payment_status: string; total_amount: string };
  payment: { transaction_id: string };
  /** Money arrived for an order that can no longer take it (cancelled or already paid). */
  needs_review: boolean;
  amount_paid_online: number;
  amount_due_on_delivery: number;
}

interface GatewayOrder {
  already_settled?: undefined;
  key_id: string;
  razorpay_order_id: string;
  amount: number;
  currency: string;
  order_number: string;
}

interface RazorpayResponse {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

interface RazorpayCheckout {
  open: () => void;
  on: (event: "payment.failed", handler: (response: { error?: { description?: string } }) => void) => void;
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => RazorpayCheckout;
  }
}

/** The customer closed the payment window; nothing was charged. */
export class PaymentCancelled extends Error {}

/** Razorpay accepted the payment but we could not confirm it yet: it must not be paid again. */
export class PaymentUnconfirmed extends Error {}

type ApiError = Error & { status?: number };

const post = async <T>(path: string, token: string, body: unknown): Promise<T> => {
  const response = await fetch(`${API_URL}/api/payments${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw Object.assign(new Error(result.message || "Payment failed. Please try again."), { status: response.status });
  }
  return result.data as T;
};

let checkoutScript: Promise<void> | null = null;

const loadCheckout = () => {
  checkoutScript ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.onload = () => resolve();
    script.onerror = () => {
      checkoutScript = null;
      script.remove();
      reject(new Error("The payment window could not be loaded. Please check your connection and try again."));
    };
    document.head.appendChild(script);
  });
  return checkoutScript;
};

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const confirm = async (token: string, response: RazorpayResponse) => {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await post<PaymentResult>("/verify", token, response);
    } catch (error) {
      const status = (error as ApiError).status;
      // A clear answer from the server is final; an outage is worth another try.
      if (status && status < 500 && status !== 429) throw error;
      if (attempt === 3) {
        throw new PaymentUnconfirmed(
          "We have received your payment and are confirming it. Please do not pay again. The status will appear under My Orders shortly."
        );
      }
      await wait(1500 * (attempt + 1));
    }
  }
};

const indianMobile = (phone: string | null) => {
  const digits = (phone ?? "").replace(/\D/g, "").slice(-10);
  return /^[6-9]\d{9}$/.test(digits) && !/^(\d)\1+$/.test(digits) ? `+91${digits}` : null;
};

export const confirmCashOnDelivery = (token: string, orderId: number) =>
  post<PaymentResult>("/cod", token, { order_id: orderId });

export const payOnline = async (
  token: string,
  orderId: number,
  method: OnlineMethod,
  customer: { name: string; email: string; phone: string | null }
): Promise<PaymentResult> => {
  const [gatewayOrder] = await Promise.all([
    post<GatewayOrder | (PaymentResult & { already_settled: true })>("", token, { order_id: orderId, method }),
    loadCheckout(),
  ]);
  if (gatewayOrder.already_settled) return gatewayOrder;

  const contact = indianMobile(customer.phone);
  const response = await new Promise<RazorpayResponse>((resolve, reject) => {
    let reason = "";
    const checkout = new window.Razorpay!({
      key: gatewayOrder.key_id,
      order_id: gatewayOrder.razorpay_order_id,
      amount: gatewayOrder.amount,
      currency: gatewayOrder.currency,
      name: "Staging Spaces",
      description: `Order ${gatewayOrder.order_number}`,
      prefill: {
        name: customer.name,
        email: customer.email,
        // Razorpay needs a phone number. Without a usable one it must show its first step, where it
        // asks for it; preselecting a method would skip that and the payment would be refused.
        ...(contact ? { contact } : {}),
        ...(contact && method !== "partial_cod" ? { method } : {}),
      },
      handler: resolve,
      modal: {
        confirm_close: true,
        ondismiss: () => {
          // Only a note for the shop; the customer can retry whatever happens to it.
          post("/failure", token, { razorpay_order_id: gatewayOrder.razorpay_order_id, reason }).catch(() => undefined);
          reject(new PaymentCancelled(reason ? `${reason} You can try again.` : "Payment was cancelled. You have not been charged. You can try again."));
        },
      },
    });
    checkout.on("payment.failed", ({ error }) => {
      reason = error?.description ?? "The payment failed.";
    });
    checkout.open();
  });

  return confirm(token, response);
};
