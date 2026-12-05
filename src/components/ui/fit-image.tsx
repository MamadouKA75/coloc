import { cn } from "@/lib/utils";

/**
 * Affiche une photo EN ENTIER dans un cadre de proportion fixe :
 * la photo est contenue (rien n'est coupé, filigrane compris) et l'espace
 * restant est rempli par la même photo, floutée. Fonctionne pour les photos
 * portrait comme paysage.
 */
export function FitImage({
  src,
  alt,
  className,
  imgClassName,
  children,
}: {
  src: string;
  alt: string;
  className?: string;
  imgClassName?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className={cn("relative overflow-hidden bg-[#1a1813]", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="" aria-hidden className="absolute inset-0 size-full scale-125 object-cover opacity-70 blur-2xl saturate-150" loading="lazy" />
      <div className="absolute inset-0 bg-black/15" />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={alt} className={cn("relative size-full object-contain drop-shadow-[0_6px_18px_rgba(0,0,0,0.35)]", imgClassName)} loading="lazy" />
      {children}
    </div>
  );
}
