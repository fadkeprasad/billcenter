function buildKeywordQuery() {
  const keywords = [
    "bill",
    "statement",
    "invoice",
    "amount due",
    "payment due",
    "total due",
    "balance due",
    "past due",
    "due date",
    "statement ready",
    "statement is ready",
    "paperless statement",
    "new statement",
    "minimum due",
    "minimum payment",
    "statement balance",
    "new balance",
    "bill is ready",
    "view statement"
  ];

  const subjectQuery = keywords.map((word) => `subject:("${word}")`).join(" OR ");
  const bodyQuery = keywords.map((word) => `"${word}"`).join(" OR ");

  return `(${subjectQuery} OR ${bodyQuery} OR has:attachment filename:pdf)`;
}

export function buildInitialQuery(lookbackDays = 90) {
  return `newer_than:${lookbackDays}d ${buildKeywordQuery()}`;
}

export function buildBroadQuery(lookbackDays = 90) {
  return `newer_than:${lookbackDays}d (category:updates OR category:primary)`;
}

export function buildIncrementalQuery(lastScannedAt: Date) {
  const epochSeconds = Math.floor(lastScannedAt.getTime() / 1000);
  return `after:${epochSeconds} ${buildKeywordQuery()}`;
}

export function buildBroadIncrementalQuery(lastScannedAt: Date) {
  const epochSeconds = Math.floor(lastScannedAt.getTime() / 1000);
  return `after:${epochSeconds} (category:updates OR category:primary)`;
}
