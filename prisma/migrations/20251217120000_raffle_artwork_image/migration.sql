-- AlterTable
ALTER TABLE "Raffle" ADD COLUMN IF NOT EXISTS "customArtworkEnabled" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE IF NOT EXISTS "RaffleArtworkImage" (
    "id" TEXT NOT NULL,
    "raffleId" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "data" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3),

    CONSTRAINT "RaffleArtworkImage_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "RaffleArtworkImage_raffleId_key" ON "RaffleArtworkImage"("raffleId");
CREATE INDEX IF NOT EXISTS "RaffleArtworkImage_expiresAt_idx" ON "RaffleArtworkImage"("expiresAt");

DO $$ BEGIN
  ALTER TABLE "RaffleArtworkImage"
    ADD CONSTRAINT "RaffleArtworkImage_raffleId_fkey"
    FOREIGN KEY ("raffleId") REFERENCES "Raffle"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;