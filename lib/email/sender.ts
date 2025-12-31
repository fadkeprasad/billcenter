import "server-only";
import nodemailer from "nodemailer";

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT ?? 587),
  secure: false,
  auth: process.env.SMTP_USER
    ? {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS
      }
    : undefined
});

export async function sendDigestEmail(params: {
  to: string;
  timezone: string;
  reminderTime: string;
  bills: { merchant: string; amountCents: number; dueDate: string }[];
}) {
  if (!process.env.MAIL_FROM) {
    throw new Error("Missing MAIL_FROM");
  }

  const lines = params.bills.map((bill) => {
    const amount = (bill.amountCents / 100).toFixed(2);
    return `${bill.merchant} - $${amount} due ${bill.dueDate}`;
  });

  const subject = `Billcenter reminder (${params.bills.length})`;
  const text = [
    `Upcoming bills (timezone ${params.timezone}, daily digest at ${params.reminderTime}):`,
    "",
    ...lines
  ].join("\n");

  const html = `
    <div>
      <h2>Upcoming bills</h2>
      <p>Timezone: ${params.timezone}. Daily digest at ${params.reminderTime}.</p>
      <ul>
        ${params.bills.map((bill) => {
          const amount = (bill.amountCents / 100).toFixed(2);
          return `<li><strong>${bill.merchant}</strong> - $${amount} due ${bill.dueDate}</li>`;
        }).join("")}
      </ul>
    </div>
  `;

  await transporter.sendMail({
    from: process.env.MAIL_FROM,
    to: params.to,
    subject,
    text,
    html
  });
}
