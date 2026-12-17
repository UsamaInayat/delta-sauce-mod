import { RaffleStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export const ARTWORK_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const ARTWORK_IMAGE_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

const ALLOWED_MIME = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
]);

export function isAllowedArtworkMimeType(mimeType: string) {
  return ALLOWED_MIME.has(mimeType.toLowerCase());
}

export function artworkImageExpiresAt(publishedAt: Date) {
  return new Date(publishedAt.getTime() + ARTWORK_IMAGE_RETENTION_MS);
}

export function isArtworkImageExpired(
  expiresAt: Date | null | undefined,
  now = new Date(),
) {
  if (!expiresAt) return false;
  return expiresAt.getTime() <= now.getTime();
}

export function canMutateArtworkImage(status: RaffleStatus) {
  return status === RaffleStatus.DRAFT;
}

export async function clearExpiredArtworkImages(now = new Date()) {
  const expired = await prisma.raffleArtworkImage.findMany({
    where: { expiresAt: { lte: now } },
    select: { raffleId: true },
  });
  if (!expired.length) return 0;

  await prisma.$transaction([
    prisma.raffleArtworkImage.deleteMany({
      where: { expiresAt: { lte: now } },
    }),
    prisma.raffle.updateMany({
      where: { id: { in: expired.map((row) => row.raffleId) } },
      data: { customArtworkEnabled: false },
    }),
  ]);

  return expired.length;
}

export async function hasActiveArtworkImageForRaffle(
  raffleId: string,
  options: { customArtworkEnabled: boolean; now?: Date },
) {
  if (!options.customArtworkEnabled) return false;

  const row = await prisma.raffleArtworkImage.findUnique({
    where: { raffleId },
    select: { expiresAt: true },
  });
  if (!row) return false;
  return !isArtworkImageExpired(row.expiresAt, options.now);
}

export async function getActiveArtworkImageForRaffle(
  raffleId: string,
  options: { customArtworkEnabled: boolean; now?: Date },
) {
  if (!options.customArtworkEnabled) return null;

  const row = await prisma.raffleArtworkImage.findUnique({
    where: { raffleId },
    select: {
      fileName: true,
      mimeType: true,
      data: true,
      expiresAt: true,
    },
  });
  if (!row) return null;
  if (isArtworkImageExpired(row.expiresAt, options.now)) return null;
  return row;
}