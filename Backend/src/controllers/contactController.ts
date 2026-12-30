import { Request, Response } from "express";
import { mailContactMessage } from "../utils/mail";

const EMAIL = /^[^\s@<>,;:"()[\]\\]+@[^\s@<>,;:"()[\]\\]+\.[^\s@<>,;:"()[\]\\]+$/;
const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

export const sendContactMessage = async (req: Request, res: Response) => {
  const name = text(req.body?.name).replace(/\s+/g, " ");
  const email = text(req.body?.email);
  const message = text(req.body?.message);

  const reject = (reason: string) => res.status(400).json({ success: false, message: reason });
  if (!name || !email || !message) return reject("Please fill in all fields.");
  if (name.length > 100) return reject("Please enter a shorter name.");
  if (email.length > 254 || !EMAIL.test(email)) return reject("Please enter a valid email address.");
  if (message.length > 5000) return reject("Please keep your message under 5000 characters.");

  // The message is stored nowhere else, so only say it was sent when it was.
  if (!(await mailContactMessage({ name, email, message }))) {
    return res.status(503).json({ success: false, message: "Your message could not be sent. Please try again, or email us directly." });
  }
  res.status(201).json({ success: true, message: "Your message has been sent." });
};
