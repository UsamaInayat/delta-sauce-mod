import { EntryStatus, RaffleStatus, RaffleType } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/auth/admin-session";
import { prisma } from "@/lib/prisma";
import { ACTIVE_ENTRY_STATUSES } from "@/lib/raffles/blacklist";
import { parseStoredDateTime } from "@/lib/datetime/local-input";
import { fetchOpenseaNft } from "@/lib/blockchain/holdings";
import { sanitizeRaffleForAdmin } from "@/lib/auth/raffle-password";
import { buildRafflePasswordUpdate } from "@/lib/raffles/raffle-password-fields";
import { normalizeXProfileUrl } from "@/lib/raffles/artist-x";
function parseArtistXUrl(value: unknown) {
  const trimmed = String(value ?? "").trim();
  if (!trimmed) return null;
  const normalized = normalizeXProfileUrl(trimmed);
  if (!normalized) {
    throw new Error("Enter a valid X / Twitter profile link or handle.");
  }
  return normalized;
}

function parseOptionalText(value: unknown) {
  const trimmed = String(value ?? "").trim();
  return trimmed || null;
}

function slugify(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
}

export async function GET() {
  try {
    await requireAdminSession();
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const raffles = await prisma.raffle.findMany({
    orderBy: { updatedAt: "desc" },
    include: {
      collections: { include: { collection: true } },
    },
  });

  const raffleIds = raffles.map((raffle) => raffle.id);
  const [activeCounts, shadowCounts] = await Promise.all([
    prisma.raffleEntry.groupBy({
      by: ["raffleId"],
      where: {
        raffleId: { in: raffleIds },
        status: { in: ACTIVE_ENTRY_STATUSES },
      },
      _count: { _all: true },
    }),
    prisma.raffleEntry.groupBy({
      by: ["raffleId"],
      where: {
        raffleId: { in: raffleIds },
        status: EntryStatus.BLACKLISTED,
        adminVisible: false,
      },
      _count: { _all: true },
    }),
  ]);

  const activeByRaffle = new Map(
    activeCounts.map((row) => [row.raffleId, row._count._all]),
  );
  const shadowByRaffle = new Map(
    shadowCounts.map((row) => [row.raffleId, row._count._all]),
  );

  return NextResponse.json({
    raffles: raffles.map((raffle) => ({
      ...sanitizeRaffleForAdmin(raffle),
      activeEntryCount: activeByRaffle.get(raffle.id) ?? 0,
      shadowEntryCount: shadowByRaffle.get(raffle.id) ?? 0,
    })),
  });
}

export async function POST(req: NextRequest) {
  try {
    await requireAdminSession();
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json();
  const type = (body.type as RaffleType) ?? RaffleType.LUCKY_DRAW;
  const title =
    type === RaffleType.ARTWORK_GIVEAWAY
      ? String(body.itemName ?? body.title ?? "").trim()
      : String(body.title ?? "").trim();
  if (!title) {
    return NextResponse.json(
      {
        error:
          type === RaffleType.ARTWORK_GIVEAWAY
            ? "Item name is required."
            : "Title required",
      },
      { status: 400 },
    );
  }

  const passwordFields = buildRafflePasswordUpdate(body, false);
  if (
    passwordFields.passwordProtected &&
    !passwordFields.passwordEnc
  ) {
    return NextResponse.json(
      { error: "Password is required for password-protected raffles." },
      { status: 400 },
    );
  }

  let artworkImage = body.artworkImage as string | null;
  let itemName = body.itemName as string | null;

  if (type === RaffleType.ARTWORK_GIVEAWAY && body.openseaUrl) {
    try {
      const nft = await fetchOpenseaNft(String(body.openseaUrl));
      artworkImage = nft.image;
      itemName = itemName ?? nft.name;
    } catch (e) {
      return NextResponse.json(
        { error: e instanceof Error ? e.message : "OpenSea fetch failed" },
        { status: 400 },
      );
    }
  }

  let artistXUrl: string | null = null;
  try {
    artistXUrl =
      type === RaffleType.ARTWORK_GIVEAWAY
        ? null
        : parseArtistXUrl(body.artistXUrl);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Invalid X account" },
      { status: 400 },
    );
  }

  const slugBase = slugify(title);
  let slug = slugBase || `raffle-${Date.now()}`;
  const existing = await prisma.raffle.findUnique({ where: { slug } });
  if (existing) slug = `${slug}-${Date.now().toString(36)}`;

  const raffle = await prisma.raffle.create({
    data: {
      slug,
      title,
      phase: type === RaffleType.ARTWORK_GIVEAWAY ? null : (body.phase ?? null),
      artist: type === RaffleType.ARTWORK_GIVEAWAY ? null : (body.artist ?? null),
      artistXUrl,
      mintPrice: parseOptionalText(body.mintPrice),
      supply: parseOptionalText(body.supply),
      description:
        type === RaffleType.ARTWORK_GIVEAWAY ? "" : (body.description ?? ""),
      type,
      chain: body.chain ?? "ETHEREUM",
      startsAt: parseStoredDateTime(body.startsAt),
      endsAt: parseStoredDateTime(body.endsAt),
      winnerCount: body.winnerCount ? Number(body.winnerCount) : null,
      spotCap: body.spotCap ? Number(body.spotCap) : null,
      autoFinalize: body.autoFinalize !== false,
      tokenGated: Boolean(body.tokenGated),
      passwordProtected: passwordFields.passwordProtected,
      passwordEnc: passwordFields.passwordEnc ?? null,
      passwordUpdatedAt: passwordFields.passwordUpdatedAt ?? null,
      itemName,
      openseaUrl: body.openseaUrl ?? null,
      artworkImage,
      artworkCollection: body.artworkCollection ?? null,
      customArtworkEnabled: Boolean(body.customArtworkEnabled),
      status: RaffleStatus.DRAFT,
    },
  });

  const collectionIds = (body.collectionIds as string[]) ?? [];
  if (collectionIds.length) {
    await prisma.raffleCollection.createMany({
      data: collectionIds.map((collectionId) => ({
        raffleId: raffle.id,
        collectionId,
      })),
      skipDuplicates: true,
    });
  }

  return NextResponse.json({ raffle: sanitizeRaffleForAdmin(raffle) });
}
