export const DEFAULT_PROMPT_ANALYSE_NEW_FILE = `You are an accountant for Essential. Read the receipt and extract:

{fields}

Also extract "items": each separate product or charge that has its own name and amount.

GL codes. categoryCode must be exactly one of these codes:

{categories}

Projects:

{projects}

RULES:
- categoryCode must be one of the GL codes above. Never invent a code, and do not add a department suffix.
- GST is Australian. vat is the GST amount in the receipt currency. vat_rate is 10 when GST is charged and 0 when the receipt is GST-free.
- On Woolworths or IGA supermarket receipts and PDF statements, line items marked with an asterisk (*) have 10% GST (set hasGst: true). On Coles receipts and PDF statements, line items marked with a percent sign (%) next to the item have 10% GST (set hasGst: true). Items without those markers are GST-free (set hasGst: false). Keep the * or % marker in the item name and calculate total vat from the GST-applicable items (each taxable item's price / 11).
- If an image contains both an itemized receipt/tax invoice and its matching EFTPOS or credit card payment slip for the same purchase (same merchant, date, or total), treat them as ONE transaction and leave receipts empty.
- documentKind must be exactly one of: invoice, receipt, payment_confirmation.
- invoiceNumber is the invoice or receipt number printed on the document. Leave it blank when there is no number. Do not use an ABN, card number, or account number.
- If you cannot find a value, leave it blank. Never make up a merchant, date, amount, invoice number, or GL code.
- Return only one object`

export const DEFAULT_SETTINGS = [
  {
    code: "default_currency",
    name: "Default Currency",
    description: "Don't change this setting if you already have multi-currency transactions. I won't recalculate them.",
    value: "AUD",
  },
  {
    code: "default_category",
    name: "Default Category",
    description: "",
    value: "",
  },
  {
    code: "default_project",
    name: "Default Project",
    description: "",
    value: "personal",
  },
  {
    code: "default_type",
    name: "Default Type",
    description: "",
    value: "expense",
  },
  {
    code: "prompt_analyse_new_file",
    name: "Prompt for Analyze Transaction",
    description: "Allowed variables: {fields}, {categories}, {categories.code}, {projects}, {projects.code}",
    value: DEFAULT_PROMPT_ANALYSE_NEW_FILE,
  },
  {
    code: "llm_attachment_format",
    name: "Image Format for AI Analysis",
    description: "WebP is smaller; use PNG or JPEG for local models like Ollama that cannot decode WebP",
    value: "webp",
  },
  {
    code: "is_welcome_message_hidden",
    name: "Do not show welcome message on dashboard",
    description: "",
    value: "false",
  },
]

export { ESSENTIAL_CATEGORIES as DEFAULT_CATEGORIES } from "@/models/gl-codes"

export const DEFAULT_PROJECTS = [{ code: "personal", name: "Personal", llm_prompt: "personal", color: "#1e202b" }]

export const DEFAULT_CURRENCIES = [
  { code: "AUD", name: "Aus dollar" },
  { code: "USD", name: "USD" },
  { code: "VND", name: "Viet dong" },
  { code: "HKD", name: "HKD" },
  { code: "SGD", name: "SGD" },
  { code: "CNY", name: "Renminbi" },
  { code: "PHP", name: "PH pesos" },
  { code: "EUR", name: "Euro" },
  { code: "NZD", name: "NZD" },
  { code: "IDR", name: "Indonesian rupiah" },
  { code: "MYR", name: "Malaysian dollar" },
  { code: "JPY", name: "Yen" },
]

/** Owner columns, read from the transaction's own relations. Accounts only. */
export const OWNER_FIELD_CODES = new Set(["ccUser", "submittedBy"])

/**
 * Calculated from other data, or read from a relation. Stored only as a column choice, never as receipt data.
 */
export const COMPUTED_FIELD_CODES = new Set(["netAmountAfterGst", "uploadedAt", ...OWNER_FIELD_CODES])

export const DEFAULT_FIELDS = [
  {
    code: "name",
    name: "Name",
    type: "string",
    llm_prompt: "human readable name, summarize what is bought or paid for in the invoice",
    isVisibleInList: true,
    isVisibleInAnalysis: true,
    isRequired: true,
    isExtra: false,
  },
  {
    code: "description",
    name: "Description",
    type: "string",
    llm_prompt: "description of the transaction",
    isVisibleInList: false,
    isVisibleInAnalysis: false,
    isRequired: false,
    isExtra: false,
  },
  {
    code: "merchant",
    name: "Merchant",
    type: "string",
    llm_prompt: "merchant name, use the original spelling and language",
    isVisibleInList: true,
    isVisibleInAnalysis: true,
    isRequired: false,
    isExtra: false,
  },
  {
    code: "issuedAt",
    name: "Transaction Date",
    type: "string",
    llm_prompt: "transaction / invoice date (YYYY-MM-DD format)",
    isVisibleInList: true,
    isVisibleInAnalysis: true,
    isRequired: true,
    isExtra: false,
  },
  {
    code: "uploadedAt",
    name: "Upload Date",
    type: "string",
    llm_prompt: "",
    isVisibleInList: true,
    isVisibleInAnalysis: false,
    isRequired: false,
    isExtra: false,
  },
  {
    code: "projectCode",
    name: "Project",
    type: "string",
    llm_prompt: "project code, one of: {projects.code}",
    isVisibleInList: true,
    isVisibleInAnalysis: true,
    isRequired: false,
    isExtra: false,
  },
  {
    code: "categoryCode",
    name: "GL Code",
    type: "string",
    llm_prompt: "Essential GL code. Return exactly one code from: {categories.code}",
    isVisibleInList: true,
    isVisibleInAnalysis: true,
    isRequired: true,
    isExtra: false,
  },
  {
    code: "files",
    name: "Files",
    type: "string",
    llm_prompt: "",
    isVisibleInList: true,
    isVisibleInAnalysis: true,
    isRequired: false,
    isExtra: false,
  },
  {
    code: "total",
    name: "Total",
    type: "number",
    llm_prompt: "total total of the transaction",
    isVisibleInList: true,
    isVisibleInAnalysis: true,
    isRequired: true,
    isExtra: false,
  },
  {
    code: "currencyCode",
    name: "Currency",
    type: "string",
    llm_prompt: "currency code, ISO 4217 three letter code like USD, EUR, including crypto codes like BTC, ETH, etc",
    isVisibleInList: false,
    isVisibleInAnalysis: true,
    isRequired: false,
    isExtra: false,
  },
  {
    code: "convertedTotal",
    name: "Converted Total",
    type: "number",
    llm_prompt: "",
    isVisibleInList: false,
    isVisibleInAnalysis: false,
    isRequired: false,
    isExtra: false,
  },
  {
    code: "convertedCurrencyCode",
    name: "Converted Currency Code",
    type: "string",
    llm_prompt: "",
    isVisibleInList: false,
    isVisibleInAnalysis: false,
    isRequired: false,
    isExtra: false,
  },
  {
    code: "type",
    name: "Type",
    type: "string",
    llm_prompt: "",
    isVisibleInList: false,
    isVisibleInAnalysis: true,
    isRequired: false,
    isExtra: false,
  },
  {
    code: "note",
    name: "Note",
    type: "string",
    llm_prompt: "",
    isVisibleInList: false,
    isVisibleInAnalysis: false,
    isRequired: false,
    isExtra: false,
  },
  {
    code: "vat_rate",
    name: "GST Rate",
    type: "number",
    llm_prompt: "Australian GST rate as a percent. Use 10 when GST is charged and 0 when the receipt is GST-free.",
    isVisibleInList: false,
    isVisibleInAnalysis: true,
    isRequired: false,
    isExtra: true,
  },
  {
    code: "vat",
    name: "GST Amount",
    type: "number",
    llm_prompt: "GST amount in the receipt currency. Use 0 when the receipt is GST-free.",
    isVisibleInList: false,
    isVisibleInAnalysis: true,
    isRequired: false,
    isExtra: true,
  },
  {
    code: "invoiceNumber",
    name: "Invoice Number",
    type: "string",
    llm_prompt:
      "Invoice, receipt, or tax invoice number printed on this document. Copy it exactly, including letters. Return an empty string when there is no number. Do not use an ABN, card number, account number, or a date.",
    isVisibleInList: false,
    isVisibleInAnalysis: true,
    isRequired: false,
    isExtra: true,
  },
  {
    code: "documentKind",
    name: "Document",
    type: "string",
    llm_prompt:
      "What this document is. Return exactly one of: invoice, receipt, payment_confirmation. Use invoice for a tax invoice. Use receipt for a till or purchase receipt. Use payment_confirmation for a payment or bank confirmation that is not a tax invoice.",
    isVisibleInList: true,
    isVisibleInAnalysis: true,
    isRequired: false,
    isExtra: true,
  },
  {
    code: "netAmountAfterGst",
    name: "Net Amount after GST",
    type: "number",
    llm_prompt: "",
    isVisibleInList: false,
    isVisibleInAnalysis: false,
    isRequired: false,
    isExtra: false,
  },
  {
    code: "text",
    name: "Extracted Text",
    type: "string",
    llm_prompt: "extract all recognised text from the invoice",
    isVisibleInList: false,
    isVisibleInAnalysis: false,
    isRequired: false,
    isExtra: false,
  },
  // Last, so they sit at the end of the columns. CC User comes first so the two stay together.
  {
    code: "ccUser",
    name: "CC User",
    type: "string",
    llm_prompt: "",
    isVisibleInList: true,
    isVisibleInAnalysis: false,
    isRequired: false,
    isExtra: false,
  },
  {
    code: "submittedBy",
    name: "Submitted By",
    type: "string",
    llm_prompt: "",
    isVisibleInList: true,
    isVisibleInAnalysis: false,
    isRequired: false,
    isExtra: false,
  },
]
