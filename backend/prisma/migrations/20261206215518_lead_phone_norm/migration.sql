-- DropIndex
DROP INDEX "leads_companyId_phone_idx";

-- AlterTable
ALTER TABLE "leads" ADD COLUMN     "phoneNorm" TEXT;

-- CreateIndex
CREATE INDEX "leads_companyId_phoneNorm_idx" ON "leads"("companyId", "phoneNorm");
