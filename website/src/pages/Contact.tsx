import { useState, type ChangeEvent, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Clock, Mail, Phone } from "lucide-react";
import { useWebsiteContent } from "../hooks/useWebsiteContent";

import { API_URL } from "../auth/authContext";
import "./info.css";

export default function Contact() {
  const { content } = useWebsiteContent("contact_content");
  const contactEmail = typeof content?.email === "string" ? content.email : (import.meta.env.VITE_CONTACT_EMAIL ?? "contactstagingspaces@gmail.com");
  const contactPhone = typeof content?.phone === "string" ? content.phone : "+91 8669944932";
  const responseTime = "Usually within 24 hours";
  
const [form, setForm] = useState({
  name: "",
  email: "",
  message: "",
});

  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);

  const handleChange = (
    e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
  ) => {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
    setError("");
    setSent(false);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (sending) return;
    setSent(false);

    if (!form.name.trim() || !form.email.trim() || !form.message.trim()) {
      setError("Please fill in all fields.");
      return;
    }

    setError("");
    setSending(true);
    try {
      const response = await fetch(`${API_URL}/api/contact`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const result = await response.json().catch(() => ({}));
      if (response.ok) {
        setForm({ name: "", email: "", message: "" });
        setSent(true);
      } else {
        setError(result.message || "Your message could not be sent. Please try again.");
      }
    } catch {
      setError("Could not connect. Please check your internet and try again.");
    } finally {
      setSending(false);
    }
  };

  return (
    <main className="info-page contact-page" aria-busy={!content}>
      <section className="info-section">
        <div className="info-wrap contact-layout">
          <p className="contact-breadcrumb"><Link to="/">Home</Link><span>/</span>Contact Us</p>
          <div className="contact-cards">
            <div className="contact-intro">
              <h2>Get in touch with us</h2>
              <p>Our team is here to help with your order, products and delivery questions.</p>
            </div>
            <div className="contact-card">
              <div className="value-icon">
                <Mail size={20} strokeWidth={1.6} />
              </div>
              <div>
                <h3>Email</h3>
                <a
                  className="contact-email-link"
                  href={`https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(contactEmail.trim())}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {contactEmail}
                </a>
              </div>
            </div>

            <div className="contact-card">
              <div className="value-icon">
                <Clock size={20} strokeWidth={1.6} />
              </div>
              <div>
                <h3>Response time</h3>
                <p>{responseTime}</p>
              </div>
            </div>

            <div className="contact-card">
              <div className="value-icon"><Phone size={20} strokeWidth={1.6} /></div>
              <div><h3>Phone</h3><a href={`tel:${contactPhone.replace(/\s/g, "")}`}>{contactPhone}</a></div>
            </div>

            <div className="contact-card">
              <div className="value-icon">
                <svg
                  width={20}
                  height={20}
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <rect x="2" y="2" width="20" height="20" rx="5" ry="5" />
                  <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
                  <line x1="17.5" y1="6.5" x2="17.51" y2="6.5" />
                </svg>
              </div>
              <div>
                <h3>Instagram</h3>
                <a href="https://www.instagram.com/staging_spaces__/" target="_blank" rel="noopener noreferrer">
                  @staging_spaces__
                </a>
              </div>
            </div>

          </div>

          <form className="contact-form-card" onSubmit={handleSubmit} noValidate>
            <h2>Send us a message</h2>
            <p>Fill in the form and we will reply to you by email.</p>

            <div className="contact-row">
              <div className="contact-field">
                <label htmlFor="name">Your name</label>
                <input id="name" name="name" autoComplete="name" maxLength={100} disabled={sending} value={form.name} onChange={handleChange} />
              </div>

              <div className="contact-field">
                <label htmlFor="email">Your email</label>
                <input
                  id="email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  maxLength={254}
                  disabled={sending}
                  value={form.email}
                  onChange={handleChange}
                />
              </div>
            </div>

            <div className="contact-field">
              <label htmlFor="message">Message</label>
              <textarea
                id="message"
                name="message"
                maxLength={5000}
                disabled={sending}
                value={form.message}
                onChange={handleChange}
              />
            </div>

            {error && <div className="contact-error" role="alert">{error}</div>}
            {sent && (
              <div className="contact-sent" role="status">
                Thank you! Your message has been sent. We will reply to you by email.
              </div>
            )}

            <button type="submit" className="info-btn" disabled={sending}>
              {sending ? "Sending..." : "Send message"}
            </button>
          </form>
        </div>
      </section>
    </main>
  );
}
