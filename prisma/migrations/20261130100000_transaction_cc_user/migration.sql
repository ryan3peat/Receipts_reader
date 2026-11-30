-- Which cardholder a transaction belongs to. Additive, with a backfill from the submitter.
ALTER TABLE "transactions" ADD COLUMN "cc_user_id" UUID;

CREATE INDEX "transactions_cc_user_id_idx" ON "transactions"("cc_user_id");

ALTER TABLE "transactions" ADD CONSTRAINT "transactions_cc_user_id_fkey" FOREIGN KEY ("cc_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Rows submitted by a cardholder belong to that cardholder. Rows submitted by Accounts stay empty until assigned.
UPDATE "transactions" AS t
SET "cc_user_id" = t."submitted_by_id"
FROM "users" AS u
WHERE u."id" = t."submitted_by_id" AND u."role" IN ('cardholder', 'sales');
