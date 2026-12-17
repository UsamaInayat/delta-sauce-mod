import { NextRequest, NextResponse } from "next/server";
import { RaffleStatus, RaffleType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAdminSession } from "@/lib/auth/admin-session";
import { parseStoredDateTime } from "@/lib/datetime/local-input";
import { getRaffleLifecycleLabel } from "@/lib/raffles/lifecycle";
import { sanitizeRaffleForAdmin } from "@/lib/auth/raffle-password";
import {
  buildRafflePasswordUpdate,
  validatePasswordProtectedForPublish,
} from "@/lib/raffles/raffle-password-fields";
import { normalizeXProfileUrl } from "@/lib/raffles/artist-x";
import { artworkImageExpiresAt } from "@/lib/raffles/artwork-image";

function parseOptionalText(value: unknown) {
  const trimmed = String(value ?? "").trim();
  return trimmed || null;
}

function parseArtistXUrl(value: unknown, isArtwork: boolean) {
  if (isArtwork) return null;
  const trimmed = String(value ?? "").trim();
  if (!trimmed) return null;
  const normalized = normalizeXProfileUrl(trimmed);
  if (!normalized) {
    throw new Error("Enter a valid X / Twitter profile link or handle.");
  }
  return normalized;
}

function parseOptionalDate(value: unknown) {
  return parseStoredDateTime(value);
}

function buildUpdateData(body: Record<string, unknown>) {
  const isArtwork = body.type === RaffleType.ARTWORK_GIVEAWAY;
  const title = isArtwork
    ? String(body.itemName ?? body.title ?? "").trim()
    : String(body.title ?? "").trim();

  return {
    title: title || undefined,
    phase: isArtwork ? null : (body.phase as string | null | undefined) ?? null,
    artist: isArtwork ? null : (body.artist as string | null | undefined) ?? null,
    artistXUrl: parseArtistXUrl(body.artistXUrl, isArtwork),
    mintPrice: parseOptionalText(body.mintPrice),
    supply: parseOptionalText(body.supply),
    description: isArtwork ? "" : String(body.description ?? ""),
    type: body.type as RaffleType | undefined,
    chain: body.chain as import("@prisma/client").RaffleChain | undefined,
    startsAt: parseOptionalDate(body.startsAt),
    endsAt: parseOptionalDate(body.endsAt),
    winnerCount:
      body.winnerCount != null && body.winnerCount !== ""
        ? Number(body.winnerCount)
        : null,
    spotCap:
      body.spotCap != null && body.spotCap !== ""
        ? Number(body.spotCap)
        : null,
    autoFinalize: body.autoFinalize !== false,
    tokenGated: Boolean(body.tokenGated),
    passwordProtected: Boolean(body.passwordProtected),
    itemName: (body.itemName as string | null | undefined) ?? null,
    openseaUrl: (body.openseaUrl as string | null | undefined) ?? null,
    artworkCollection:
      (body.artworkCollection as string | null | undefined) ?? null,
    customArtworkEnabled:
      body.customArtworkEnabled == null
        ? undefined
        : Boolean(body.customArtworkEnabled),
  };
}

export async function GET(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  try {
    await requireAdminSession();
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await ctx.params;
  const raffle = await prisma.raffle.findUnique({
    where: { id },
    include: {
      collections: { include: { collection: true } },
      artworkImageUpload: { select: { fileName: true, expiresAt: true } },
      _count: { select: { entries: true } },
    },
  });

  if (!raffle) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const { artworkImageUpload, ...rest } = raffle;

  return NextResponse.json({
    raffle: sanitizeRaffleForAdmin({
      ...rest,
      lifecycle: getRaffleLifecycleLabel(raffle),
      customArtworkFileName: artworkImageUpload?.fileName ?? null,
      artworkImageLocked: raffle.status !== RaffleStatus.DRAFT,
    }),
  });
}

export async function PATCH(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  try {
    await requireAdminSession();
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await ctx.params;
  const body = await req.json();

  if (body.startsAt && parseOptionalDate(body.startsAt) == null) {
    return NextResponse.json({ error: "Invalid starts at time" }, { status: 400 });
  }
  if (body.endsAt && parseOptionalDate(body.endsAt) == null) {
    return NextResponse.json({ error: "Invalid ends at time" }, { status: 400 });
  }

  let updateData;
  try {
    updateData = buildUpdateData(body);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Invalid raffle data" },
      { status: 400 },
    );
  }

  const existing = await prisma.raffle.findUnique({ where: { id } });
  if (!existing) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  if (existing.status !== RaffleStatus.DRAFT) {
    delete (updateData as { passwordProtected?: boolean }).passwordProtected;
    delete (updateData as { customArtworkEnabled?: boolean }).customArtworkEnabled;
  } else if (body.customArtworkEnabled === false) {
    await prisma.raffleArtworkImage.deleteMany({ where: { raffleId: id } });
  } else {
    Object.assign(
      updateData,
      buildRafflePasswordUpdate(body, Boolean(existing.passwordEnc)),
    );
  }

  if (
    existing.status === RaffleStatus.DRAFT &&
    Boolean(body.passwordProtected) &&
    !String(body.password ?? "").trim() &&
    !existing.passwordEnc
  ) {
    return NextResponse.json(
      { error: "Password is required for password-protected raffles." },
      { status: 400 },
    );
  }

  await prisma.raffle.update({
    where: { id },
    data: updateData,
  });

  if (existing.status === RaffleStatus.PUBLISHED) {
    const { kickRaffleMaintenance } = await import("@/lib/raffles/maintenance");
    await kickRaffleMaintenance();
  }

  if (Array.isArray(body.collectionIds)) {
    await prisma.raffleCollection.deleteMany({ where: { raffleId: id } });
    if (body.collectionIds.length) {
      await prisma.raffleCollection.createMany({
        data: body.collectionIds.map((collectionId: string) => ({
          raffleId: id,
          collectionId,
        })),
      });
    }
  }

  const raffle = await prisma.raffle.findUnique({
    where: { id },
    include: {
      collections: { include: { collection: true } },
      artworkImageUpload: { select: { fileName: true } },
      _count: { select: { entries: true } },
    },
  });

  const { artworkImageUpload, ...rest } = raffle!;
  return NextResponse.json({
    raffle: sanitizeRaffleForAdmin({
      ...rest,
      customArtworkFileName: artworkImageUpload?.fileName ?? null,
      artworkImageLocked: rest.status !== RaffleStatus.DRAFT,
    }),
  });
}

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  try {
    await requireAdminSession();
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await ctx.params;
  const body = await req.json();
  const action = body.action as string;

  if (action === "publish") {
    const existing = await prisma.raffle.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    if (existing.status !== RaffleStatus.DRAFT) {
      return NextResponse.json(
        { error: "Only draft raffles can be published." },
        { status: 400 },
      );
    }

    const publishError = validatePasswordProtectedForPublish(
      existing.passwordProtected,
      existing.passwordEnc,
    );
    if (publishError) {
      return NextResponse.json({ error: publishError }, { status: 400 });
    }

    const publishedAt = new Date();
    await prisma.raffle.update({
      where: { id },
      data: {
        status: RaffleStatus.PUBLISHED,
        publishedAt,
      },
    });

    await prisma.raffleArtworkImage.updateMany({
      where: { raffleId: id },
      data: { expiresAt: artworkImageExpiresAt(publishedAt) },
    });

    const { kickRaffleMaintenance } = await import("@/lib/raffles/maintenance");
    await kickRaffleMaintenance();

    const full = await prisma.raffle.findUnique({
      where: { id },
      include: {
        collections: { include: { collection: true } },
        _count: { select: { entries: true } },
      },
    });

    const { suggestedFinalizeCronAt } = await import("@/lib/raffles/cron-minimal");
    const pingAt = suggestedFinalizeCronAt(full?.endsAt ?? null);

    return NextResponse.json({
      raffle: sanitizeRaffleForAdmin(full!),
      cronHint: pingAt
        ? {
            pingAt: pingAt.toISOString(),
            path: "/api/cron/process",
            note: "Schedule your external cron once at pingAt (backup if nobody visits the site at close).",
          }
        : null,
    });
  }

  if (action === "finalize") {
    const { finalizeRaffle } = await import("@/lib/raffles/finalize");
    const result = await finalizeRaffle(id);
    return NextResponse.json({ result });
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}

export async function DELETE(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  try {
    await requireAdminSession();
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await ctx.params;
  const raffle = await prisma.raffle.findUnique({ where: { id } });

  if (!raffle) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  await prisma.raffle.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
