import { useEffect, useState } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Lock,
  CheckCircle2,
  Smartphone,
  CreditCard,
  Landmark,
  Banknote,
  Wallet,
} from "lucide-react";

import { API_URL, useAuth } from "../auth/authContext";
import { useCart } from "../context/CartContext";
import { confirmCashOnDelivery, payOnline, PaymentUnconfirmed } from "../services/payments";

type MethodKey = "upi" | "card" | "netbanking" | "cod" | "partial_cod";

// Share of the total paid online for Partial COD (must match the backend).
const PARTIAL_COD_ADVANCE_RATE = 0.2;

const METHODS: {
  key: MethodKey;
  title: string;
  subtitle: string;
  icon: typeof Smartphone;
}[] = [
  {
    key: "upi",
    title: "Pay with UPI",
    subtitle: "Google Pay, PhonePe, Paytm or any UPI app",
    icon: Smartphone,
  },
  {
    key: "card",
    title: "Credit or debit card",
    subtitle: "Visa, Mastercard, American Express",
    icon: CreditCard,
  },
  {
    key: "netbanking",
    title: "Net Banking",
    subtitle: "Pay directly from your bank account",
    icon: Landmark,
  },
  {
    key: "cod",
    title: "Cash on Delivery / Pay on Delivery",
    subtitle: "Cash, UPI and cards accepted at your doorstep",
    icon: Banknote,
  },
  {
    key: "partial_cod",
    title: "Partial COD",
    subtitle: "Pay a small advance online now, rest as cash on delivery",
    icon: Wallet,
  },
];

const METHOD_LABELS: Record<MethodKey, string> = {
  upi: "UPI",
  card: "Card",
  netbanking: "Net Banking",
  cod: "Cash on Delivery",
  partial_cod: "Partial COD",
};

const ONLINE_HINTS: Partial<Record<MethodKey, string>> = {
  upi: "You will choose your UPI app or enter your UPI ID in the secure Razorpay window.",
  card: "You will enter your card details in the secure Razorpay window. We never see or store them.",
  netbanking: "You will choose your bank in the secure Razorpay window.",
};

const rupees = (value: number) => `₹${value.toLocaleString("en-IN")}`;

const Payment = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { clearCart } = useCart();

  const { user, token, loading } = useAuth();

  const orderId =
    searchParams.get("order_id") || sessionStorage.getItem("currentOrderId");

  // Shown until the order itself has loaded; what is charged always comes from the server.
  const [amount, setAmount] = useState(() =>
    Number(searchParams.get("amount") || sessionStorage.getItem("checkoutTotal")) || 0
  );

  const advance = Math.round(amount * PARTIAL_COD_ADVANCE_RATE);
  const balance = amount - advance;

  const [method, setMethod] = useState<MethodKey | null>(null);

  const [processing, setProcessing] = useState(false);
  // The payment went through but is not confirmed yet: paying again must not be possible.
  const [locked, setLocked] = useState(false);
  const [error, setError] = useState("");

  const payableNow =
    method === "cod" ? 0 : method === "partial_cod" ? advance : amount;

  useEffect(() => {
    if (!token || !orderId) return;
    let active = true;
    fetch(`${API_URL}/api/orders/${encodeURIComponent(orderId)}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => {
        if (active && body?.data) setAmount(Number(body.data.total_amount));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [token, orderId]);

  const handlePayment = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (processing || locked) return;
    setError("");

    if (!method) {
      setError("Please choose a payment method.");
      return;
    }

    if (!orderId) {
      setError("We couldn't find your order. Please go back to checkout.");
      return;
    }

    if (!user || !token) {
      setError(loading ? "Please wait a moment and try again." : "Please sign in to pay for your order.");
      return;
    }

    setProcessing(true);

    try {
      const result =
        method === "cod"
          ? await confirmCashOnDelivery(token, Number(orderId))
          : await payOnline(token, Number(orderId), method, user);

      if (result.needs_review) {
        setLocked(true);
        throw new Error(
          `We received your payment, but order ${result.order.order_number} was already closed. Please contact us for a refund.`
        );
      }

      // An order that turned out to be settled already may have used another method.
      const settledAs: MethodKey =
        result.amount_paid_online === 0
          ? "cod"
          : result.amount_due_on_delivery > 0
            ? "partial_cod"
            : method === "cod" || method === "partial_cod" ? "upi" : method;

      sessionStorage.setItem(
        "lastPayment",
        JSON.stringify({
          orderNumber: result.order.order_number,
          transactionId: result.payment.transaction_id,
          method: settledAs,
          methodLabel: settledAs === method ? METHOD_LABELS[method] : settledAs === "upi" ? "Online" : METHOD_LABELS[settledAs],
          total: Number(result.order.total_amount),
          paidOnline: result.amount_paid_online,
          dueOnDelivery: result.amount_due_on_delivery,
          paymentDate: new Date().toISOString(),
        })
      );

      let fromCart = true;
      try {
        fromCart = JSON.parse(sessionStorage.getItem("checkoutData") || "{}").fromCart !== false;
      } catch {
        /* unreadable: treat as a cart order */
      }
      // "Buy now" skips the cart, so what is in it was not ordered.
      if (fromCart) clearCart();
      navigate("/payment-success", { replace: true });
    } catch (err) {
      if (err instanceof PaymentUnconfirmed) setLocked(true);
      setError(err instanceof Error ? err.message : "Payment failed.");
      setProcessing(false);
    }
  };

  const buttonLabel = () => {
    if (processing) return "Processing...";
    if (method === "cod") return `Place Order · Pay ${rupees(amount)} on delivery`;
    if (method === "partial_cod") return `Pay ${rupees(advance)} advance & place order`;
    return `Pay ${rupees(amount)}`;
  };

  return (
    <section className="checkout-page">
      <div className="checkout-container">
        <div className="checkout-header">
          <button
            type="button"
            className="back-to-cart"
            onClick={() => navigate("/checkout")}
          >
            <ArrowLeft size={16} />
            Back to Checkout
          </button>

          <p className="cart-eyebrow">SECURE PAYMENT</p>

          <h1>Payment</h1>

          <p>Choose how you would like to pay for your order.</p>
        </div>

        <div className="checkout-layout">
          <form className="checkout-form" onSubmit={handlePayment}>
            <div className="checkout-card">
              <div className="checkout-card-header">
                <div>
                  <p className="checkout-step">STEP 02</p>
                  <h2>Payment method</h2>
                </div>
              </div>

              <div className="pay-methods">
                {METHODS.map(({ key, title, subtitle, icon: Icon }) => {
                  const selected = method === key;

                  return (
                    <div
                      key={key}
                      className={`pay-method ${selected ? "selected" : ""}`}
                    >
                      <label className="pay-method-head">
                        <input
                          type="radio"
                          name="payment-method"
                          checked={selected}
                          onChange={() => {
                            setMethod(key);
                            setError("");
                          }}
                        />

                        <span className="pay-method-text">
                          <strong>{title}</strong>
                          <span>{subtitle}</span>
                        </span>

                        <Icon size={20} />
                      </label>

                      {selected && (
                        <div className="pay-method-body">
                          {ONLINE_HINTS[key] && (
                            <p className="pay-hint">{ONLINE_HINTS[key]}</p>
                          )}

                          {key === "cod" && (
                            <p className="pay-hint">
                              Pay {rupees(amount)} when your order is delivered. No
                              payment is needed now.
                            </p>
                          )}

                          {key === "partial_cod" && (
                            <div className="pay-split">
                              <div className="summary-row">
                                <span>Pay now (20% advance)</span>
                                <strong>{rupees(advance)}</strong>
                              </div>
                              <div className="summary-row">
                                <span>Pay on delivery</span>
                                <strong>{rupees(balance)}</strong>
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {error && (
                <p style={{ color: "#d93025", marginTop: "16px" }} role="alert">
                  {error}
                </p>
              )}
            </div>

            <div className="checkout-security">
              <Lock size={17} />

              <span>
                Online payments are processed securely by Razorpay.
              </span>
            </div>

            <button
              type="submit"
              className="checkout-payment-button"
              disabled={processing || locked || !method}
            >
              {buttonLabel()}

              {!processing && <CheckCircle2 size={17} />}
            </button>
          </form>

          <aside className="checkout-summary">
            <div className="checkout-card">
              <div className="checkout-card-header">
                <div>
                  <p className="checkout-step">ORDER</p>

                  <h2>Payment Summary</h2>
                </div>
              </div>

              <div className="checkout-summary-details">
                <div className="summary-row">
                  <span>Payment Method</span>
                  <strong>{method ? METHOD_LABELS[method] : "Not selected"}</strong>
                </div>

                <div className="summary-row">
                  <span>Order Total</span>
                  <strong>{rupees(amount)}</strong>
                </div>

                {method === "partial_cod" && (
                  <div className="summary-row">
                    <span>Due on delivery</span>
                    <strong>{rupees(balance)}</strong>
                  </div>
                )}

                <div className="summary-divider" />

                <div className="summary-total">
                  <span>Pay Now</span>

                  <strong>{rupees(method ? payableNow : amount)}</strong>
                </div>
              </div>
            </div>
          </aside>
        </div>
      </div>
    </section>
  );
};

export default Payment;
