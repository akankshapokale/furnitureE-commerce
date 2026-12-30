import { adminEmail, dashboardUrl, getMailTransport, mailFrom, websiteUrl } from "../config/mail";

type Row = [label: string, value: string];
type Message = { to: string; replyTo?: { name: string; address: string }; subject: string; heading: string; intro: string; rows?: Row[]; outro?: string; link?: { label: string; url: string } | null; /** Looks like an ordinary typed email: no coloured header, box or table. */ plain?: boolean };

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`).replace(/\r?\n/g, "<br>");

/** Never throws: a mail problem must not undo or fail what the person just did. */
export const sendMail = async ({ to, replyTo, subject, heading, intro, rows = [], outro, link, plain }: Message): Promise<boolean> => {
  const transport = getMailTransport();
  if (!transport || !to) return false;

  const text = [heading, intro, rows.map(([label, value]) => `${label}: ${value}`).join("\n"), outro, link && `${link.label}: ${link.url}`, "Staging Spaces"]
    .filter(Boolean)
    .join("\n\n");
  const cells = rows.map(([label, value]) =>
    `<tr><td style="padding:8px 12px 8px 0;color:#64748b;vertical-align:top;white-space:nowrap">${escapeHtml(label)}</td><td style="padding:8px 0;color:#0f172a">${escapeHtml(value)}</td></tr>`).join("");
  const plainHtml = () => `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;color:#222222">
${[
    `<b>${escapeHtml(heading)}</b>`,
    escapeHtml(intro),
    rows.map(([label, value]) => `<b>${escapeHtml(label)}:</b> ${escapeHtml(value)}`).join("<br>"),
    outro && escapeHtml(outro),
    link && `<a href="${escapeHtml(link.url)}">${escapeHtml(link.label)}</a>`,
    "Staging Spaces",
  ].filter(Boolean).map((part) => `<p style="margin:0 0 16px">${part}</p>`).join("\n")}
</div>`;
  const html = plain ? plainHtml() : `<div style="background:#f3f4f6;padding:24px 12px;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#334155">
<div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e5e7eb">
<div style="background:#15803d;color:#ffffff;padding:16px 24px;font-size:16px;font-weight:bold">Staging Spaces</div>
<div style="padding:24px">
<h1 style="margin:0 0 12px;font-size:20px;color:#0f172a">${escapeHtml(heading)}</h1>
<p style="margin:0 0 16px">${escapeHtml(intro)}</p>
${cells && `<table style="width:100%;border-collapse:collapse;border-top:1px solid #e5e7eb;border-bottom:1px solid #e5e7eb;font-size:14px">${cells}</table>`}
${outro ? `<p style="margin:16px 0 0">${escapeHtml(outro)}</p>` : ""}
${link ? `<p style="margin:20px 0 0"><a href="${escapeHtml(link.url)}" style="display:inline-block;background:#16a34a;color:#ffffff;text-decoration:none;font-weight:bold;padding:11px 20px">${escapeHtml(link.label)}</a></p>` : ""}
</div></div></div>`;

  try {
    await transport.sendMail({ from: mailFrom(), to, replyTo, subject, text, html });
    return true;
  } catch (error) {
    console.error(`Email "${subject}" could not be sent:`, (error as Error).message);
    return false;
  }
};

/** A message from the Contact page. "Reply" in the mail app answers the visitor. */
export const mailContactMessage = ({ name, email, message }: { name: string; email: string; message: string }) =>
  sendMail({
    to: adminEmail() || (process.env.SMTP_USER?.trim() ?? ""),
    replyTo: { name, address: email },
    subject: `Contact form: message from ${name}`,
    plain: true,
    heading: "Thank you for contacting Staging Spaces",
    intro: "We have received the following message from the Contact page.",
    rows: [["Name", name], ["Email", email], ["Message", message]],
  });

// The fields of a custom_size_requests row that the emails use.
type CustomSizeRequest = {
  id: number | string;
  request_id: string;
  customer_name: string;
  customer_email: string;
  customer_phone: string | null;
  product_name: string;
  length_cm: string;
  width_cm: string;
  height_cm: string;
  additional_requirements?: string | null;
  quotation_amount: string | null;
  additional_charges: string | null;
  quotation_details: string | null;
  terms_and_conditions: string | null;
  validity_date: string | null;
  customer_rejection_reason: string | null;
};

const rupees = (value: number) => `₹${value.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const total = (request: CustomSizeRequest) => Number(request.quotation_amount ?? 0) + Number(request.additional_charges ?? 0);
const productRows = (request: CustomSizeRequest): Row[] => [
  ["Request ID", request.request_id],
  ["Product", request.product_name],
  ["Size (L × W × H)", `${Number(request.length_cm)} × ${Number(request.width_cm)} × ${Number(request.height_cm)} CM`],
];
const dashboardLink = (request: CustomSizeRequest) => {
  const url = dashboardUrl();
  return url ? { label: "Open in Dashboard", url: `${url}/custom-size-requests?request=${request.id}` } : null;
};

/** Tells the customer that a quotation waits for their answer. */
export const mailQuotation = (request: CustomSizeRequest, isRevision: boolean) => {
  const extra = Number(request.additional_charges ?? 0);
  const url = websiteUrl();
  const validUntil = request.validity_date &&
    new Date(`${request.validity_date}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const rows: Row[] = productRows(request);
  if (extra > 0) rows.push(["Quotation amount", rupees(Number(request.quotation_amount))], ["Additional charges", rupees(extra)]);
  rows.push(["Total", rupees(total(request))]);
  if (validUntil) rows.push(["Valid until", validUntil]);
  if (request.quotation_details) rows.push(["Details", request.quotation_details]);
  if (request.terms_and_conditions) rows.push(["Terms", request.terms_and_conditions]);
  return sendMail({
    to: request.customer_email,
    subject: `${isRevision ? "Revised quotation" : "Your quotation"} for ${request.product_name} (${request.request_id})`,
    heading: isRevision ? "Your revised quotation is ready" : "Your quotation is ready",
    intro: `Hello ${request.customer_name}, here is our quotation for your custom size request.`,
    rows,
    outro: "To accept or reject it, log in to our website and open My Custom Size Requests. Delivery charges, if any, are shown at checkout.",
    link: url ? { label: "View Quotation", url: `${url}/my-custom-size-requests` } : null,
  });
};

export const mailNewRequest = (request: CustomSizeRequest) =>
  sendMail({
    to: adminEmail(),
    subject: `New custom size request: ${request.product_name} (${request.request_id})`,
    heading: "New custom size request",
    intro: `${request.customer_name} asked for a custom size.`,
    rows: [
      ...productRows(request),
      ["Customer", [request.customer_name, request.customer_email, request.customer_phone].filter(Boolean).join("\n")],
      ...(request.additional_requirements ? [["Requirements", request.additional_requirements] as Row] : []),
    ],
    link: dashboardLink(request),
  });

export const mailDecision = (request: CustomSizeRequest, accepted: boolean) =>
  sendMail({
    to: adminEmail(),
    subject: `Quotation ${accepted ? "accepted" : "rejected"}: ${request.product_name} (${request.request_id})`,
    heading: `Quotation ${accepted ? "accepted" : "rejected"}`,
    intro: `${request.customer_name} ${accepted ? "accepted the quotation. The order appears once they check out." : "rejected the quotation. You can send a revised one from the dashboard."}`,
    rows: [
      ...productRows(request),
      ["Total", rupees(total(request))],
      ...(request.customer_rejection_reason ? [["Reason", request.customer_rejection_reason] as Row] : []),
    ],
    link: dashboardLink(request),
  });
