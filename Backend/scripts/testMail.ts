// Checks the SMTP settings in .env and sends one test email.
// Usage: npm run mail:test -- someone@example.com
import "../src/config/env";
import { getMailTransport, mailFrom } from "../src/config/mail";

const main = async () => {
  const to = process.argv[2];
  if (!to?.includes("@")) throw new Error("Usage: npm run mail:test -- someone@example.com");
  const transport = getMailTransport();
  if (!transport) throw new Error("Set SMTP_HOST, SMTP_USER and SMTP_PASSWORD in Backend/.env first.");
  await transport.verify();
  console.log("SMTP login works.");
  await transport.sendMail({ from: mailFrom(), to, subject: "Staging Spaces test email", text: "SMTP is set up correctly." });
  console.log("Test email sent. Check the inbox, and the spam folder.");
};

main().catch((error) => {
  console.error("Failed:", error.message);
  process.exitCode = 1;
});
