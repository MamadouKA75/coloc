"use client";

import { motion } from "framer-motion";
import { useEffect, useState } from "react";
import { FitImage } from "@/components/ui/fit-image";
import { cn } from "@/lib/utils";

export interface DuoShot {
  url: string;
  label: string;
  tone: "proof" | "contest";
}

/** Lit les dimensions réelles d'une image. */
function useImageRatio(url: string) {
  const [ratio, setRatio] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    const img = new Image();
    img.onload = () => alive && setRatio(img.naturalWidth / Math.max(1, img.naturalHeight));
    img.src = url;
    return () => {
      alive = false;
    };
  }, [url]);
  return ratio;
}

/**
 * Duo preuve / contestation, adapté à l'orientation des photos :
 *  - photos portrait (cas normal au téléphone) → côte à côte, cadres 3:4 ;
 *  - au moins une photo paysage → l'une au-dessus de l'autre, cadres 4:3.
 * Les photos sont toujours affichées en entier (filigrane lisible).
 */
export function DuoPhotos({ shots }: { shots: [DuoShot, DuoShot] }) {
  const r1 = useImageRatio(shots[0].url);
  const r2 = useImageRatio(shots[1].url);
  const stacked = (r1 ?? 0.75) > 1.05 || (r2 ?? 0.75) > 1.05;

  return (
    <div className={cn("relative grid gap-x-1.5 gap-y-3", stacked ? "grid-cols-1" : "grid-cols-2")}>
      {shots.map((s, k) => (
        <motion.figure
          key={k}
          layout
          initial={{ opacity: 0, [stacked ? "y" : "x"]: k ? 12 : -12 }}
          animate={{ opacity: 1, x: 0, y: 0 }}
          transition={{ type: "spring", damping: 28, stiffness: 260, delay: 0.04 + k * 0.08 }}
          className="relative"
        >
          <FitImage
            src={s.url}
            alt={s.label}
            className={cn(
              "w-full",
              stacked ? "aspect-[4/3]" : "aspect-[3/4]",
              stacked ? (k ? "rounded-b-[20px] rounded-t-md" : "rounded-b-md rounded-t-[20px]") : k ? "rounded-l-md rounded-r-[20px]" : "rounded-l-[20px] rounded-r-md",
              s.tone === "contest" && "ring-2 ring-inset ring-danger/70",
            )}
          />
          {/* Légende sous la photo : rien ne masque le filigrane */}
          <figcaption className="mt-1.5 flex items-center gap-1.5 px-1 text-[10.5px] font-semibold uppercase tracking-wider">
            <span className={cn("size-1.5 rounded-full", s.tone === "contest" ? "bg-danger" : "bg-foreground/40")} />
            <span className={cn("truncate", s.tone === "contest" ? "text-danger" : "text-muted")}>{s.label}</span>
          </figcaption>
        </motion.figure>
      ))}
      <motion.span
        layout
        className={cn(
          "absolute left-1/2 z-10 flex size-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-card font-serif text-[15px] italic shadow-lg ring-4 ring-card",
          // côte à côte : centré sur les photos (hors légende) ; empilé : entre les deux
          stacked ? "top-1/2" : "top-[calc(50%-11px)]",
        )}
      >
        vs
      </motion.span>
    </div>
  );
}

/** Photo seule, entière : 4:3 si paysage, 4:5 si portrait. */
export function SinglePhoto({ url, alt }: { url: string; alt: string }) {
  const r = useImageRatio(url);
  const landscape = (r ?? 1.33) > 1.05;
  return <FitImage src={url} alt={alt} className={cn("w-full rounded-[20px] transition-[aspect-ratio]", landscape ? "aspect-[4/3]" : "aspect-[4/5]")} />;
}
