-- AlterTable
ALTER TABLE "PriceHistory" ADD COLUMN     "crateId" UUID;

-- CreateIndex
CREATE INDEX "PriceHistory_crateId_createdAt_idx" ON "PriceHistory"("crateId", "createdAt");

-- AddForeignKey
ALTER TABLE "PriceHistory" ADD CONSTRAINT "PriceHistory_crateId_fkey" FOREIGN KEY ("crateId") REFERENCES "Crate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Keep ambiguous historical entries batch-only.
UPDATE "PriceHistory" p SET "crateId" = s."crateId"
FROM "Shipment" s
WHERE p.stage = 'CUSTOMER_SELLING' AND s.status = 'DELIVERED'
AND s."batchId" = p."batchId" AND s."retailerId" = p."actorId"
AND NOT EXISTS (SELECT 1 FROM "Shipment" other WHERE other."batchId" = s."batchId"
AND other."retailerId" = s."retailerId" AND other.status = 'DELIVERED'
AND other."crateId" <> s."crateId");
