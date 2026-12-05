import { Bath, Sparkles, Trash2, UtensilsCrossed, Wind, Wine, PartyPopper } from "lucide-react";
import { useContext } from "react";
import { StoreContext } from "@/lib/store";
import { cn } from "@/lib/utils";

/** Couleur de bac (champ trash_color des tâches Supabase). */
const COLOR_HEX: Record<string, string> = { yellow: "#e3b30f", black: "#2b2923", green: "#3e8a55", blue: "#2f6db3", brown: "#7a5236" };

const TRASH_HEX: Record<string, string> = {
  "t-yellow": "#e3b30f",
  "t-black": "#2b2923",
  "t-glass": "#3e8a55",
};

/** Pictogramme de tâche : bac coloré pour les poubelles, icône fine pour le ménage. */
export function TaskIcon({ taskId, size = "md", className }: { taskId: string | null | undefined; size?: "sm" | "md" | "lg"; className?: string }) {
  const box = { sm: "size-8 rounded-[10px] [&_svg]:size-4", md: "size-10 rounded-xl [&_svg]:size-[18px]", lg: "size-14 rounded-2xl [&_svg]:size-6" }[size];
  // Mode live : on retrouve la tâche (ids uuid) pour sa couleur et son titre
  const task = useContext(StoreContext)?.state.tasks.find((t) => t.id === taskId);
  const trash = taskId ? (TRASH_HEX[taskId] ?? (task?.kind === "trash" ? (COLOR_HEX[task.trashColor ?? ""] ?? "#6b665c") : undefined)) : undefined;
  const title = task?.title.toLowerCase() ?? "";
  if (trash) {
    const Icon = taskId === "t-glass" || task?.trashColor === "green" || title.includes("verre") ? Wine : Trash2;
    return (
      <span className={cn("inline-flex shrink-0 items-center justify-center text-white", box, className)} style={{ backgroundColor: trash }}>
        <Icon strokeWidth={1.8} />
      </span>
    );
  }
  const Icon =
    taskId === "t-kitchen" || title.includes("cuisine")
      ? UtensilsCrossed
      : taskId === "t-bath" || title.includes("bain")
        ? Bath
        : taskId === "t-vacuum" || title.includes("aspirateur")
          ? Wind
          : taskId?.startsWith("t-party") || title.startsWith("rangement")
            ? PartyPopper
            : Sparkles;
  return (
    <span className={cn("inline-flex shrink-0 items-center justify-center bg-foreground/[0.06] text-foreground", box, className)}>
      <Icon strokeWidth={1.6} />
    </span>
  );
}
