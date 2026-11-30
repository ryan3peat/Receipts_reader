-- EFI codes can be ignored when they do not need a GL code (NR). Additive only; existing rows stay not ignored.

ALTER TABLE "efi_codes" ADD COLUMN "ignored" BOOLEAN NOT NULL DEFAULT false;
