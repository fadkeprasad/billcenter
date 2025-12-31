export type ExtractionCandidate = {
  messageId: string;
  threadId: string;
  fromEmail: string | null;
  fromName?: string | null;
  subject: string | null;
  internalDate: Date | null;
  snippet: string;
};

export type MerchantRule = {
  id: string;
  merchant_norm: string;
  sender_domains: string[] | null;
  regex_due_date: string | null;
  regex_amount: string | null;
  notes: string | null;
};

export type BillExtraction = {
  merchantDisplay: string;
  merchantNorm: string;
  amountCents: number | null;
  dueDate: string | null;
  confidence: number;
};
