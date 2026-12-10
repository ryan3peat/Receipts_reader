import { Field } from "@/prisma/client"

export const fieldsToJsonSchema = (fields: Field[]) => {
  const fieldsWithPrompt = fields.filter((field) => field.llm_prompt)
  const schemaProperties = fieldsWithPrompt.reduce(
    (acc, field) => {
      acc[field.code] = { type: field.type, description: field.llm_prompt || "" }
      return acc
    },
    {} as Record<string, { type: string; description: string }>
  )

  const entrySchema = {
    type: "object",
    properties: schemaProperties,
    required: [...Object.keys(schemaProperties)],
    additionalProperties: false,
  }

  const itemSchema = {
    type: "object",
    properties: {
      ...schemaProperties,
      hasGst: {
        type: "boolean",
        description:
          "True if Australian 10% GST applies to this line item, false if GST-free. On Woolworths or IGA receipts/statements, items with an asterisk (*) have GST (true). On Coles receipts/statements, items with a percent sign (%) next to the item have GST (true). Items without those markers are GST-free (false).",
      },
    },
    required: [...Object.keys(schemaProperties), "hasGst"],
    additionalProperties: false,
  }

  const schema = {
    type: "object",
    properties: {
      ...schemaProperties,
      items: {
        type: "array",
        description:
          "Separate items, products or transactions in the file which have own name and price or sum. Find all items! Keep leading * or % tax markers on Woolworths/IGA/Coles item names.",
        items: itemSchema,
      },
      receipts: {
        type: "array",
        description:
          "Only when the file clearly shows more than one separate purchase/transaction (for example two different merchants, dates, or distinct purchases photographed together): one entry per transaction with that receipt's own details. Leave this empty for a single transaction, including when an itemized receipt is photographed next to its matching EFTPOS/card payment slip for the same purchase. When there are several, still fill the top-level fields from the first receipt.",
        items: entrySchema,
      },
    },
    required: [...Object.keys(schemaProperties), "items", "receipts"],
    additionalProperties: false,
  }

  return schema
}
