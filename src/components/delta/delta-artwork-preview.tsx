"use client";

type DeltaArtworkPreviewProps = {
  imageUrl: string;
  alt: string;
};

export function DeltaArtworkPreview({ imageUrl, alt }: DeltaArtworkPreviewProps) {
  return (
    <figure className="al-artwork-preview" aria-label="Artwork preview">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={imageUrl} alt={alt} decoding="async" />
    </figure>
  );
}