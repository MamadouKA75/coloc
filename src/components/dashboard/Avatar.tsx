import { cn, initials } from "@/lib/utils";

/** Teintes terreuses, lisibles en clair comme en sombre. */
const PALETTE: Record<string, string> = {
  alex: "#3f6f8f", // bleu ardoise
  sam: "#7a5c99", // prune
  lea: "#b4533c", // argile
  karim: "#a07a1c", // moutarde
};
const FALLBACK = ["#4e7a5a", "#2f7f86", "#8a4f6e", "#6b6f2a", "#a0603a"];

export function memberHex(id: string) {
  if (PALETTE[id]) return PALETTE[id];
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return FALLBACK[h % FALLBACK.length];
}

/** Compat : classe Tailwind arbitraire pour une pastille de couleur. */
export function memberColor(id: string) {
  return `bg-[${memberHex(id)}]`;
}

export function Avatar({
  id,
  name,
  size = "md",
  ring,
  className,
}: {
  id: string;
  name: string;
  size?: "xs" | "sm" | "md" | "lg";
  ring?: boolean;
  className?: string;
}) {
  const s = { xs: "size-6 text-[9.5px]", sm: "size-7 text-[10.5px]", md: "size-9 text-xs", lg: "size-12 text-sm" }[size];
  return (
    <span
      className={cn("inline-flex shrink-0 items-center justify-center rounded-full font-semibold tracking-wide text-white", ring && "ring-2 ring-card", s, className)}
      style={{ backgroundColor: memberHex(id) }}
      aria-label={name}
      title={name}
    >
      {initials(name)}
    </span>
  );
}

export function AvatarStack({ ids, names, max = 4, size = "sm" }: { ids: string[]; names: Record<string, string>; max?: number; size?: "xs" | "sm" }) {
  const shown = ids.slice(0, max);
  return (
    <span className="flex -space-x-2">
      {shown.map((id) => (
        <Avatar key={id} id={id} name={names[id] ?? "?"} size={size} ring />
      ))}
      {ids.length > max && (
        <span className={cn("inline-flex items-center justify-center rounded-full bg-foreground/10 font-semibold ring-2 ring-card", size === "xs" ? "size-6 text-[9.5px]" : "size-7 text-[10.5px]")}>
          +{ids.length - max}
        </span>
      )}
    </span>
  );
}
