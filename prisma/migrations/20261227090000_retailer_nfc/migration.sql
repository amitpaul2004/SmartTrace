BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE TYPE "NFCTagType" AS ENUM ('CRATE', 'RETAILER');
ALTER TABLE "Retailer" ADD COLUMN "publicToken" UUID NOT NULL DEFAULT gen_random_uuid();
CREATE UNIQUE INDEX "Retailer_publicToken_key" ON "Retailer"("publicToken");

ALTER TABLE "NFCTag"
  ADD COLUMN "tagType" "NFCTagType" NOT NULL DEFAULT 'CRATE',
  ADD COLUMN "retailerId" UUID REFERENCES "Retailer"("userId") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD COLUMN "registeredById" UUID REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "NFCTag_owner_check" CHECK (
    ("tagType" = 'CRATE' AND "retailerId" IS NULL AND "registeredById" IS NULL)
    OR ("tagType" = 'RETAILER' AND "retailerId" IS NOT NULL AND "registeredById" IS NOT NULL
        AND "crateId" IS NULL AND "batchId" IS NULL
        AND uid ~ '^([0-9A-F]{8}|[0-9A-F]{14}|[0-9A-F]{20})$'
        AND "assignedAt" IS NOT NULL AND
        ((status = 'ASSIGNED' AND "deactivatedAt" IS NULL)
          OR (status = 'DEACTIVATED' AND "deactivatedAt" IS NOT NULL)))
  );
CREATE UNIQUE INDEX "NFCTag_active_retailer" ON "NFCTag"("retailerId")
  WHERE "tagType" = 'RETAILER' AND status = 'ASSIGNED';
-- Reserve physical UIDs even when a legacy tag uses separators or lower case.
CREATE UNIQUE INDEX "NFCTag_physical_uid" ON "NFCTag"
  (upper(regexp_replace(uid, '[[:space:]:-]', '', 'g')))
  WHERE upper(regexp_replace(uid, '[[:space:]:-]', '', 'g')) ~ '^([0-9A-F]{8}|[0-9A-F]{14}|[0-9A-F]{20})$';

CREATE TABLE "CardEvent" (
  id UUID PRIMARY KEY,
  "tagId" UUID NOT NULL REFERENCES "NFCTag"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "actorId" UUID NOT NULL REFERENCES "User"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  action TEXT NOT NULL CHECK (action IN ('REGISTER','DEACTIVATE','ACTIVATE','REPLACE','REPLACEMENT')),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE "CardEvent" ENABLE ROW LEVEL SECURITY;
CREATE INDEX "CardEvent_tagId_createdAt_idx" ON "CardEvent"("tagId","createdAt");

ALTER TABLE "ChickenBatch" ADD COLUMN "submissionKey" TEXT, ADD COLUMN "submissionHash" TEXT;
CREATE UNIQUE INDEX "ChickenBatch_farmerId_submissionKey_key" ON "ChickenBatch"("farmerId","submissionKey");
CREATE INDEX "ChickenBatch_farmerId_submissionHash_createdAt_idx" ON "ChickenBatch"("farmerId","submissionHash","createdAt");
CREATE UNIQUE INDEX "Shipment_one_non_cancelled_per_crate" ON "Shipment"("crateId") WHERE status <> 'CANCELLED';
COMMIT;
