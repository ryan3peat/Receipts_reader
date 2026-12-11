import { SEED_EFI_GL_CODES } from "@/models/gl-department-seed"

// Essential Flavours chart. The code is what the model must return as categoryCode.
export const ESSENTIAL_GL_CODES: { code: string; name: string }[] = SEED_EFI_GL_CODES.map(({ code, name }) => ({
  code,
  name,
}))

export const GL_CATALOG_VERSION = "efi-primary-1"

// Categories shipped before the Essential chart. Removed once, so the model cannot pick them.
export const LEGACY_CATEGORY_CODES = [
  "ads",
  "swag",
  "donations",
  "tools",
  "events",
  "food",
  "insurance",
  "invoice",
  "communication",
  "office",
  "online",
  "rental",
  "education",
  "salary",
  "fees",
  "travel",
  "utility_bills",
  "transport",
  "software",
  "other",
]

const GL_COLORS = ["#1e4d3a", "#0e7d86", "#064e85", "#6a0d83", "#882727", "#c69713", "#1e6359", "#af7e2e"]

export const ESSENTIAL_CATEGORIES = ESSENTIAL_GL_CODES.map((row, index) => ({
  code: row.code,
  name: row.name,
  color: GL_COLORS[index % GL_COLORS.length],
  llm_prompt: row.name,
}))
