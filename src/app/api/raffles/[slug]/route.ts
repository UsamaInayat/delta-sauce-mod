import { NextRequest, NextResponse } from "next/server";
import { enforceRaffleGateApi } from "@/lib/auth/gate-api";
import { enforceRafflePasswordApi } from "@/lib/auth/raffle-password";
import { RaffleStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { countActiveEntries } from "@/lib/raffles/blacklist";
import {
  getRaffleLifecycleLabel,
  isRaffleEnterable,
  isRafflePasswordActive,
  isRafflePubliclyVisible,
} from "@/lib/raffles/lifecycle";
import {
  getDrawWinChance,
  getPublicDrawWinners,
  lookupEntryResult,
} from "@/lib/raffles/entry";
import { isDrawRaffleType } from "@/lib/raffles/win-chance";
import { triggerAutoFinalizeIfDue } from "@/lib/raffles/auto-finalize";
import { hasActiveArtworkImageForRaffle } from "@/lib/raffles/artwork-image";

export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ slug: string }> },
) {
  const gateResponse = await enforceRaffleGateApi();
  if (gateResponse) return gateResponse;

  const { slug } = await ctx.params;
  const walletQuery = req.nextUrl.searchParams.get("wallet") ?? "";

  let raffle = await prisma.raffle.findFirst({
    where: { slug, status: { not: RaffleStatus.DRAFT } },
    include: {
      collections: { include: { collection: true } },
    },
  });

  if (!raffle) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const finalizedNow = await triggerAutoFinalizeIfDue(raffle);
  if (finalizedNow) {
    raffle =
      (await prisma.raffle.findFirst({
        where: { slug, status: { not: RaffleStatus.DRAFT } },
        include: {
          collections: { include: { collection: true } },
        },
      })) ?? raffle;
  }

  if (!isRafflePubliclyVisible(raffle)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const passwordResponse = await enforceRafflePasswordApi(raffle, slug);
  if (passwordResponse) return passwordResponse;

  const lifecycle = getRaffleLifecycleLabel(raffle);
  let userEntry = null;
  let result = null;

  if (walletQuery.trim()) {
    try {
      const lookup = await lookupEntryResult({
        raffleId: raffle.id,
        walletInput: walletQuery,
      });
      if (lookup.found) {
        userEntry = {
          walletAddress: lookup.entry.walletAddress,
          walletEns: lookup.entry.walletEns,
          xHandle: lookup.entry.xHandle,
          status: lookup.entry.status,
        };
        result = {
          finalized: lookup.finalized,
          won: lookup.won,
          lost: lookup.lost,
          wallet: lookup.wallet,
        };
      }
    } catch {
      // ignore invalid wallet query
    }
  }

  const drawWinners = isDrawRaffleType(raffle.type)
    ? await getPublicDrawWinners(raffle)
    : null;

  const hasCustomArtwork =
    raffle.type === "ARTWORK_GIVEAWAY" &&
    (await hasActiveArtworkImageForRaffle(raffle.id, {
      customArtworkEnabled: raffle.customArtworkEnabled,
    }));
  const customArtworkUrl = hasCustomArtwork
    ? `/api/raffles/${raffle.slug}/artwork-image`
    : null;

  return NextResponse.json({
    raffle: {
      slug: raffle.slug,
      title: raffle.title,
      phase: raffle.phase,
      artist: raffle.artist,
      artistXUrl: raffle.artistXUrl,
      mintPrice: raffle.mintPrice,
      supply: raffle.supply,
      description: raffle.description,
      type: raffle.type,
      chain: raffle.chain,
      startsAt: raffle.startsAt?.toISOString() ?? null,
      endsAt: raffle.endsAt?.toISOString() ?? null,
      winnerCount: raffle.winnerCount,
      spotCap: raffle.spotCap,
      tokenGated: raffle.tokenGated,
      passwordProtected: isRafflePasswordActive(raffle),
      lifecycle,
      enterable: isRaffleEnterable(raffle),
      collections: raffle.collections.map((rc) => ({
        name: rc.collection.name,
      })),
      entryCount: await countActiveEntries(raffle.id),
      winChance: await getDrawWinChance(raffle),
      userEntry,
      result,
      drawWinners,
      customArtworkUrl,
      itemName: raffle.itemName,
    },
  });
}
