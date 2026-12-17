import { RaffleType } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/auth/admin-session";
import { prisma } from "@/lib/prisma";
import {
  ARTWORK_IMAGE_MAX_BYTES,
  canMutateArtworkImage,
  isAllowedArtworkMimeType,
} from "@/lib/raffles/artwork-image";

export async function PUT(
  req: NextRequest,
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
    select: { id: true, type: true, status: true },
  });

  if (!raffle) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (raffle.type !== RaffleType.ARTWORK_GIVEAWAY) {
    return NextResponse.json(
      { error: "Custom artwork images are only for artwork giveaways." },
      { status: 400 },
    );
  }
  if (!canMutateArtworkImage(raffle.status)) {
    return NextResponse.json(
      { error: "Published raffles cannot change the artwork image." },
      { status: 403 },
    );
  }

  const formData = await req.formData();
  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Image file is required." }, { status: 400 });
  }

  const mimeType = file.type || "application/octet-stream";
  if (!isAllowedArtworkMimeType(mimeType)) {
    return NextResponse.json(
      { error: "Use a JPEG, PNG, GIF, or WebP image." },
      { status: 400 },
    );
  }

  if (file.size > ARTWORK_IMAGE_MAX_BYTES) {
    return NextResponse.json(
      { error: "Image must be 5 MB or smaller." },
      { status: 400 },
    );
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const fileName = file.name.trim().slice(0, 255) || "artwork-image";

  await prisma.$transaction([
    prisma.raffle.update({
      where: { id },
      data: { customArtworkEnabled: true },
    }),
    prisma.raffleArtworkImage.upsert({
      where: { raffleId: id },
      create: {
        raffleId: id,
        fileName,
        mimeType,
        data: buffer,
      },
      update: {
        fileName,
        mimeType,
        data: buffer,
        expiresAt: null,
      },
    }),
  ]);

  return NextResponse.json({ ok: true, fileName });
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
  const raffle = await prisma.raffle.findUnique({
    where: { id },
    select: { id: true, status: true },
  });

  if (!raffle) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (!canMutateArtworkImage(raffle.status)) {
    return NextResponse.json(
      { error: "Published raffles cannot change the artwork image." },
      { status: 403 },
    );
  }

  await prisma.$transaction([
    prisma.raffleArtworkImage.deleteMany({ where: { raffleId: id } }),
    prisma.raffle.update({
      where: { id },
      data: { customArtworkEnabled: false },
    }),
  ]);

  return NextResponse.json({ ok: true });
}