"use client";

type DeltaArtworkPreviewProps = {
  imageUrl: string;
  alt: string;
  caption?: string | null;
};

export function DeltaArtworkPreview({
  imageUrl,
  alt,
  caption,
}: DeltaArtworkPreviewProps) {
  return (
    <figure className="al-artwork-preview" aria-label="Artwork preview">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={imageUrl} alt={alt} decoding="async" />
      {caption ? <figcaption className="al-artwork-caption">{caption}</figcaption> : null}
    </figure>
  );
}