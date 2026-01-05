export type CategoryNode = {
  main: string;
  subs: string[];
};

export type CategoryResult = {
  categoryMain: string;
  categorySub: string;
  accountType: string;
};

export const CATEGORY_TREE: CategoryNode[] = [
  { main: "Housing", subs: ["Rent", "Mortgage", "HOA", "Property Tax", "Home Services"] },
  { main: "Utilities", subs: ["Electric", "Gas", "Water/Sewer", "Trash", "Internet", "Mobile", "Cable/Streaming", "Home Security"] },
  { main: "Transportation", subs: ["Auto Loan", "Fuel", "Parking/Tolls", "Public Transit", "Rideshare"] },
  { main: "Debt & Credit", subs: ["Credit Card", "Student Loan", "Personal Loan"] },
  { main: "Insurance", subs: ["Auto Insurance", "Health", "Life", "Home/Renters", "Umbrella", "Other Insurance"] },
  { main: "Healthcare", subs: ["Medical", "Dental", "Vision", "Pharmacy"] },
  { main: "Food", subs: ["Grocery", "Dining"] },
  { main: "Subscriptions", subs: ["Software", "Media", "Gaming", "Membership"] },
  { main: "Government", subs: ["Taxes", "Fees", "DMV"] },
  { main: "Family", subs: ["Childcare", "Education"] },
  { main: "Other", subs: ["Other"] }
];

export const ACCOUNT_TYPES = [
  "utility",
  "credit_card",
  "loan",
  "insurance",
  "housing",
  "telecom",
  "subscription",
  "healthcare",
  "transportation",
  "government",
  "family",
  "other"
];

const RULES: Array<{ main: string; sub: string; accountType: string; keywords: string[] }> = [
  { main: "Debt & Credit", sub: "Credit Card", accountType: "credit_card", keywords: ["credit card", "card", "visa", "mastercard", "discover", "amex", "american express", "capital one", "citi", "chase", "bank of america", "wells fargo"] },
  { main: "Debt & Credit", sub: "Student Loan", accountType: "loan", keywords: ["student loan", "nelnet", "sallie mae", "mohela", "aidvantage"] },
  { main: "Debt & Credit", sub: "Personal Loan", accountType: "loan", keywords: ["personal loan", "loan", "lendingclub", "sofi", "upstart"] },
  { main: "Housing", sub: "Mortgage", accountType: "housing", keywords: ["mortgage", "escrow"] },
  { main: "Housing", sub: "Rent", accountType: "housing", keywords: ["rent", "lease", "apartment", "property management", "realty", "homes"] },
  { main: "Housing", sub: "HOA", accountType: "housing", keywords: ["hoa", "homeowners association"] },
  { main: "Utilities", sub: "Electric", accountType: "utility", keywords: ["electric", "power", "energy", "pseg", "pse g", "pse and g", "pg&e", "pge", "coned", "con ed", "edison", "national grid", "utility"] },
  { main: "Utilities", sub: "Gas", accountType: "utility", keywords: ["gas", "natural gas"] },
  { main: "Utilities", sub: "Water/Sewer", accountType: "utility", keywords: ["water", "sewer"] },
  { main: "Utilities", sub: "Trash", accountType: "utility", keywords: ["trash", "waste", "sanitation"] },
  { main: "Utilities", sub: "Internet", accountType: "telecom", keywords: ["internet", "fiber", "broadband", "fios"] },
  { main: "Utilities", sub: "Mobile", accountType: "telecom", keywords: ["wireless", "mobile", "cell", "verizon", "t-mobile", "at&t"] },
  { main: "Utilities", sub: "Cable/Streaming", accountType: "subscription", keywords: ["cable", "streaming", "netflix", "hulu", "disney", "spotify", "paramount", "peacock", "youtube"] },
  { main: "Insurance", sub: "Auto Insurance", accountType: "insurance", keywords: ["auto insurance", "car insurance", "geico", "progressive", "allstate", "state farm"] },
  { main: "Insurance", sub: "Health", accountType: "insurance", keywords: ["health insurance", "medicare", "medicaid", "anthem", "aetna", "cigna", "blue cross"] },
  { main: "Insurance", sub: "Home/Renters", accountType: "insurance", keywords: ["home insurance", "renters insurance"] },
  { main: "Transportation", sub: "Auto Loan", accountType: "loan", keywords: ["auto loan", "vehicle loan", "car loan"] },
  { main: "Transportation", sub: "Fuel", accountType: "transportation", keywords: ["fuel", "gas station"] },
  { main: "Transportation", sub: "Parking/Tolls", accountType: "transportation", keywords: ["toll", "parking", "ezpass", "e-zpass"] },
  { main: "Healthcare", sub: "Medical", accountType: "healthcare", keywords: ["hospital", "medical", "clinic"] },
  { main: "Healthcare", sub: "Dental", accountType: "healthcare", keywords: ["dental", "dentist"] },
  { main: "Healthcare", sub: "Vision", accountType: "healthcare", keywords: ["vision", "optical", "optometrist"] },
  { main: "Healthcare", sub: "Pharmacy", accountType: "healthcare", keywords: ["pharmacy", "rx"] },
  { main: "Subscriptions", sub: "Software", accountType: "subscription", keywords: ["subscription", "software", "saas"] },
  { main: "Subscriptions", sub: "Media", accountType: "subscription", keywords: ["news", "magazine"] },
  { main: "Subscriptions", sub: "Gaming", accountType: "subscription", keywords: ["gaming", "xbox", "playstation", "nintendo"] },
  { main: "Subscriptions", sub: "Membership", accountType: "subscription", keywords: ["membership", "gym", "club"] },
  { main: "Government", sub: "Taxes", accountType: "government", keywords: ["tax", "irs", "revenue"] },
  { main: "Government", sub: "Fees", accountType: "government", keywords: ["fee", "citation"] },
  { main: "Government", sub: "DMV", accountType: "government", keywords: ["dmv", "motor vehicle"] },
  { main: "Family", sub: "Childcare", accountType: "family", keywords: ["childcare", "daycare"] },
  { main: "Family", sub: "Education", accountType: "family", keywords: ["school", "tuition", "education"] }
];

function normalizeText(value: string) {
  return value
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

type CategorizeInput = {
  merchantDisplay: string;
  subject?: string | null;
  snippet?: string | null;
  fromEmail?: string | null;
};

function extractDomainRoot(domain: string) {
  const parts = domain.split(".").filter(Boolean);
  if (parts.length >= 3) {
    const last = parts[parts.length - 1];
    const secondLast = parts[parts.length - 2];
    if (last.length === 2 && secondLast.length <= 3) {
      return parts[parts.length - 3];
    }
    return secondLast;
  }
  return parts[0] ?? domain;
}

function domainHint(fromEmail?: string | null) {
  if (!fromEmail) return "";
  const domain = fromEmail.split("@")[1]?.toLowerCase();
  if (!domain) return "";
  const root = extractDomainRoot(domain);
  return [domain, root].filter(Boolean).join(" ");
}

function matchesRule(text: string, keywords: string[]) {
  return keywords.some((keyword) => text.includes(normalizeText(keyword)));
}

function findRule(text: string) {
  return RULES.find((rule) => matchesRule(text, rule.keywords)) ?? null;
}

function inferAccountType(text: string) {
  const rule = findRule(text);
  return rule?.accountType ?? null;
}

export function categorizeBill(input: CategorizeInput): CategoryResult {
  const hint = domainHint(input.fromEmail);
  const combined = normalizeText([input.merchantDisplay, input.subject, input.snippet, hint].filter(Boolean).join(" "));
  const domainNormalized = hint ? normalizeText(hint) : "";
  const matched = findRule(combined) ?? (domainNormalized ? findRule(domainNormalized) : null);
  const accountTypeFromDomain = domainNormalized ? inferAccountType(domainNormalized) : null;

  if (matched) {
    return {
      categoryMain: matched.main,
      categorySub: matched.sub,
      accountType: accountTypeFromDomain ?? matched.accountType
    };
  }
  return { categoryMain: "Other", categorySub: "Other", accountType: accountTypeFromDomain ?? "other" };
}
