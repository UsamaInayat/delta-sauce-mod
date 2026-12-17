import { NextRequest, NextResponse } from "next/server";
import { RaffleStatus } from "@prisma/client";
import { enforceRaffleGateApi } from "@/lib/auth/gate-api";
import { enforceRafflePasswordApi } from "@/lib/auth/raffle-password";
import { prisma } from "@/lib/prisma";
import {
  clearExpiredArtworkImages,
  getActiveArtworkImageForRaffle,
  isArtworkImageExpired,
} from "@/lib/raffles/artwork-image";
import { isRafflePubliclyVisible } from "@/lib/raffles/lifecycle";

export async function GET(
  _req: NextRequest,
  ctx: { params: Promise<{ slug: string }> },
) {
  const gateResponse = await enforceRaffleGateApi();
  if (gateResponse) return gateResponse;

  const { slug } = await ctx.params;

  const raffle = await prisma.raffle.findFirst({
    where: { slug, status: { not: RaffleStatus.DRAFT } },
    select: {
      id: true,
      slug: true,
      status: true,
      startsAt: true,
      endsAt: true,
      closedAt: true,
      passwordProtected: true,
      passwordEnc: true,
      passwordUpdatedAt: true,
      customArtworkEnabled: true,
    },
  });

  if (!raffle || !isRafflePubliclyVisible(raffle)) {
    return new NextResponse(null, { status: 404 });
  }

  const passwordResponse = await enforceRafflePasswordApi(raffle, slug);
  if (passwordResponse) return passwordResponse;

  const image = await getActiveArtworkImageForRaffle(raffle.id, {
    customArtworkEnabled: raffle.customArtworkEnabled,
  });

  if (!image) {
    if (raffle.customArtworkEnabled) {
      await clearExpiredArtworkImages().catch(() => null);
    }
    return new NextResponse(null, { status: 404 });
  }

  const headers = new Headers({
    "Content-Type": image.mimeType,
    "Content-Length": String(image.data.length),
    "Cache-Control": isArtworkImageExpired(image.expiresAt)
      ? "no-store"
      : "public, max-age=3600",
  });

  return new NextResponse(image.data, { status: 200, headers });
}