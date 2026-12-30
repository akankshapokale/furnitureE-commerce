import Razorpay from "razorpay";

/** null when the keys are not configured; online payment is then unavailable. */
export const getRazorpayClient = (): Razorpay | null => {
  const key_id = process.env.RAZORPAY_KEY_ID?.trim();
  const key_secret = process.env.RAZORPAY_KEY_SECRET?.trim();
  return key_id && key_secret ? new Razorpay({ key_id, key_secret }) : null;
};
