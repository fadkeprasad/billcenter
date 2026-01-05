import { describe, expect, it } from "vitest";
import { applyStructuredExtraction, detectPaymentReceipt, extractBill, extractStructuredFields } from "@/lib/extraction/parser";
import { findBillerName } from "@/lib/extraction/billers";
import { categorizeBill } from "@/lib/extraction/categories";
import type { ExtractionCandidate } from "@/lib/extraction/types";

const baseCandidate: ExtractionCandidate = {
  messageId: "msg_123",
  threadId: "thr_123",
  fromEmail: "billing@oceanenergy.com",
  subject: "Your Ocean Energy bill is ready",
  internalDate: new Date("2025-03-01T00:00:00Z"),
  snippet: "Amount Due: $128.44 Due Date: 04/11/2025"
};

describe("extractBill", () => {
  it("extracts amount and due date from snippet", () => {
    const result = extractBill(baseCandidate);
    expect(result).not.toBeNull();
    expect(result?.amountCents).toBe(12844);
    expect(result?.dueDate).toBe("2025-04-11");
    expect(result?.merchantNorm).toBe("ocean energy");
  });

  it("returns null for non-bill emails", () => {
    const candidate: ExtractionCandidate = {
      ...baseCandidate,
      subject: "Welcome to Ocean Energy",
      snippet: "Your account was created."
    };
    const result = extractBill(candidate);
    expect(result).toBeNull();
  });

  it("extracts due date and minimum payment from statement ready copy", () => {
    const candidate: ExtractionCandidate = {
      ...baseCandidate,
      subject: "Your paperless statement is ready",
      snippet: "Your minimum payment of $35.00 is due on January 24, 2026."
    };
    const result = extractBill(candidate);
    expect(result).not.toBeNull();
    expect(result?.amountCents).toBe(3500);
    expect(result?.dueDate).toBe("2026-01-24");
  });

  it("prefers minimum payment when statement balance is also present", () => {
    const candidate: ExtractionCandidate = {
      ...baseCandidate,
      subject: "You have a new statement online",
      snippet:
        "Statement Balance: $848.14. Your minimum payment of $35.00 is due on January 24, 2026."
    };
    const result = extractBill(candidate);
    expect(result).not.toBeNull();
    expect(result?.amountCents).toBe(3500);
    expect(result?.dueDate).toBe("2026-01-24");
  });

  it("extracts structured invoice data from JSON-LD", () => {
    const html = `
      <html>
        <head>
          <script type="application/ld+json">
            {
              "@context": "https://schema.org",
              "@type": "Invoice",
              "totalPaymentDue": { "@type": "MonetaryAmount", "value": "848.14", "currency": "USD" },
              "paymentDueDate": "2026-01-24",
              "provider": { "@type": "Organization", "name": "Discover Financial Services" }
            }
          </script>
        </head>
      </html>
    `;
    const structured = extractStructuredFields(html);
    expect(structured).not.toBeNull();
    expect(structured?.amountCents).toBe(84814);
    expect(structured?.dueDate).toBe("2026-01-24");
    expect(structured?.merchantDisplay).toBe("Discover Financial Services");

    const merged = applyStructuredExtraction(baseCandidate, null, structured);
    expect(merged).not.toBeNull();
    expect(merged?.amountCents).toBe(84814);
    expect(merged?.dueDate).toBe("2026-01-24");
  });
  it("maps biller variations to canonical name", () => {
    const result = findBillerName("Your new PSE&G bill is ready");
    expect(result).toBe("PSE&G");
  });

  it("derives account type from sender domain", () => {
    const result = categorizeBill({ merchantDisplay: "Unknown Merchant", fromEmail: "billing@myaccount.pseg.com" });
    expect(result.accountType).toBe("utility");
    expect(result.categoryMain).toBe("Utilities");
  });

  it("detects payment receipts without confusing payment due", () => {
    const receipt = detectPaymentReceipt(
      { ...baseCandidate, subject: "Payment received", snippet: "Thank you for your payment of $91.74." },
      "Thank you for your payment of $91.74."
    );
    expect(receipt).not.toBeNull();
    expect(receipt?.amountCents).toBe(9174);

    const due = detectPaymentReceipt(
      { ...baseCandidate, subject: "Payment due", snippet: "Your payment due is $91.74." },
      "Your payment due is $91.74."
    );
    expect(due).toBeNull();
  });
});
