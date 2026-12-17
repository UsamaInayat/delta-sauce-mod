export function artworkGiveawayAboutText(input: {
  itemName?: string | null;
  description?: string;
  hasCustomArtworkImage: boolean;
}) {
  if (input.hasCustomArtworkImage) return "";
  const itemName = (input.itemName ?? "").trim();
  if (itemName) return itemName;
  return (input.description ?? "").replace(/<[^>]+>/g, "").trim();
}

export function artworkGiveawayImageCaption(input: {
  itemName?: string | null;
  hasCustomArtworkImage: boolean;
}) {
  if (!input.hasCustomArtworkImage) return null;
  const itemName = (input.itemName ?? "").trim();
  return itemName || null;
}