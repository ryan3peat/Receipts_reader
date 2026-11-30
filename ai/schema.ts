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

  const schema = {
    type: "object",
    properties: {
      ...schemaProperties,
      items: {
        type: "array",
        description:
          "Separate items, products or transactions in the file which have own name and price or sum. Find all items!",
        items: entrySchema,
      },
      receipts: {
        type: "array",
        description:
          "Only when the file clearly shows more than one separate receipt or invoice, for example several receipts photographed together in one image: one entry per receipt with that receipt's own details. Leave this empty for a single receipt, even one with many line items. When there are several, still fill the top-level fields from the first receipt.",
        items: entrySchema,
      },
    },
    required: [...Object.keys(schemaProperties), "items", "receipts"],
    additionalProperties: false,
  }

  return schema
}
