import { notFound } from "next/navigation";
import { DeltaShell } from "@/components/delta/delta-shell";
import { DeltaReadme } from "@/components/delta/delta-readme";
import { DeltaArtworkPreview } from "@/components/delta/delta-artwork-preview";
import { DeltaWindow } from "@/components/delta/delta-window";

/** Local-only layout check — not available in production builds. */
export default function ArtworkRafflePreviewPage() {
  if (process.env.NODE_ENV === "production") {
    notFound();
  }

  const sampleImageUrl = "/dev-preview-artwork.jpg";
  const sampleAbout =
    "Frank Manzano, Deniz Korkmaz, Fuchur3000, Regularguy, Babyplus, Dickis, Miglito, Manomiser, LuckyLuke, DeltaSauce, Skringle, Greener, AngelRose, LFZ, Fernet, FluffyCloud. Only 10 artworks in the collection are by DeltaSauce. You won't know which work you'll receive until after the draw. Each piece is unique — scroll this panel to read details below the artwork image.";

  return (
    <DeltaShell
      breadcrumb={[{ label: "Raffles", href: "/raffles" }]}
      pageTitle="Demo Artwork Giveaway"
      taskLabel="RAFFLE.EXE — DEV PREVIEW"
    >
      <p className="al-empty-copy" style={{ marginBottom: 12 }}>
        Dev preview: artwork on top, README scrolls underneath (drag the notepad
        scrollbar for ABOUT + DETAILS).
      </p>

      <div className="al-windows">
        <div className="al-raffle-left-stack">
          <DeltaArtworkPreview
            imageUrl={sampleImageUrl}
            alt="Mystery Art Pool — artwork preview"
            caption="Edition #42 — sample item name under image"
          />
          <DeltaReadme
            inactive
            details={{
              about: undefined,
              status: "LIVE",
              statusOpen: true,
              chain: "ETHEREUM",
              entries: "1 PER WALLET",
              mintPrice: "0.08 ETH",
              mintPriceLabel: "PRICE",
              dropDate: "Fri, Dec 19, 8:00 PM",
              usedFor: "ARTWORK GIVEAWAY",
              artist: "DeltaSauce",
            }}
          />
        </div>

        <DeltaWindow title="Enter Demo Artwork Giveaway" icon="exe">
          <p className="arena-form-sub">
            Entry window placeholder — your real page shows the enter form or
            winners here on the right.
          </p>
        </DeltaWindow>
      </div>
    </DeltaShell>
  );
}