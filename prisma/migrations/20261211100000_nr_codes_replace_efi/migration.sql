-- Network Research codes replace the old Essential Flavours NNNN-DD table.
-- Cardholders pick 4-digit EFI codes. NR rows optionally link to one of those codes.

DROP TABLE IF EXISTS "efi_codes";

CREATE TABLE "nr_codes" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "efi_code" TEXT,
    "ignored" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nr_codes_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "nr_codes_user_id_code_key" ON "nr_codes"("user_id", "code");

ALTER TABLE "nr_codes" ADD CONSTRAINT "nr_codes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
