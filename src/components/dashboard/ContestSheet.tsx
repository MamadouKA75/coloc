"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Camera, Flag, Loader2, RotateCcw } from "lucide-react";
import { useState } from "react";
import { ErrorBox } from "@/components/ProofCamera";
import { FitImage } from "@/components/ui/fit-image";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { usePhotoCapture } from "@/components/usePhotoCapture";
import { cn } from "@/lib/utils";

const REASONS = ["Pas fait", "Mal fait", "Photo ancienne", "Pas le bon endroit"];

export interface ContestPayload {
  comment: string;
  photoUrl?: string;
  blob?: Blob;
  takenAt?: Date;
}

/**
 * Contester une preuve : on peut prendre une contre-photo (horodatée, bandeau rouge)
 * qui s'affichera en duo avec la photo d'origine dans le feed.
 */
export function ContestSheet({
  open,
  onClose,
  taskTitle,
  authorName,
  originalUrl,
  memberName,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  taskTitle: string;
  authorName: string;
  originalUrl: string;
  memberName: string;
  onSubmit: (p: ContestPayload) => Promise<void> | void;
}) {
  const cam = usePhotoCapture({ memberName, taskTitle, kind: "contest" });
  const [reason, setReason] = useState<string | null>(null);
  const [comment, setComment] = useState("");
  const [sending, setSending] = useState(false);

  const close = () => {
    cam.reset();
    setReason(null);
    setComment("");
    setSending(false);
    onClose();
  };

  const submit = async () => {
    setSending(true);
    try {
      const text = [reason, comment.trim()].filter(Boolean).join(" · ");
      await onSubmit({ comment: text, photoUrl: cam.photo?.dataUrl, blob: cam.photo?.blob, takenAt: cam.photo?.takenAt });
      close();
    } catch (e) {
      cam.setError(`Envoi impossible : ${(e as Error).message}`);
      setSending(false);
    }
  };

  return (
    <Sheet open={open} onClose={close} title="Contester" eyebrow={`${taskTitle} · ${authorName}`}>
      {cam.input}

      {/* Aperçu du duo */}
      <div className="grid grid-cols-2 gap-2">
        <figure className="relative">
          <FitImage src={originalUrl} alt="Preuve d'origine" className="aspect-[3/4] w-full rounded-[18px]" />
          <Label>Sa preuve</Label>
        </figure>
        <figure className="relative">
          <AnimatePresence mode="wait">
            {cam.phase === "preview" && cam.photo ? (
              <motion.div key="img" initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} className="relative">
                <FitImage src={cam.photo.dataUrl} alt="Ta contre-photo" className="aspect-[3/4] w-full rounded-[18px] ring-2 ring-inset ring-danger" />
              </motion.div>
            ) : cam.phase === "processing" ? (
              <motion.div key="proc" className="flex aspect-[3/4] items-center justify-center rounded-[18px] bg-foreground/[0.05]">
                <Loader2 className="size-6 animate-spin text-muted" />
              </motion.div>
            ) : (
              <motion.button
                key="slot"
                onClick={cam.open}
                whileTap={{ scale: 0.97 }}
                className="flex aspect-[3/4] w-full flex-col items-center justify-center gap-2.5 rounded-[18px] border border-dashed border-danger/45 bg-danger/[0.05] px-3 text-center text-danger"
              >
                <span className="flex size-12 items-center justify-center rounded-full bg-danger text-white">
                  <Camera className="size-5" />
                </span>
                <span className="text-[13px] font-medium leading-tight">Prendre une contre-photo</span>
                <span className="text-[11px] leading-tight text-danger/70">recommandé</span>
              </motion.button>
            )}
          </AnimatePresence>
          <Label
            tone="danger"
            action={
              cam.phase === "preview" && (
                <button onClick={cam.open} className="inline-flex items-center gap-1 text-[12px] font-medium text-muted hover:text-foreground">
                  <RotateCcw className="size-3.5" /> Reprendre
                </button>
              )
            }
          >
            Ta photo
          </Label>
        </figure>
      </div>

      {cam.error && <div className="mt-3"><ErrorBox>{cam.error}</ErrorBox></div>}

      <p className="eyebrow mb-2 mt-5">Le problème</p>
      <div className="flex flex-wrap gap-1.5">
        {REASONS.map((r) => (
          <button
            key={r}
            onClick={() => setReason(reason === r ? null : r)}
            className={cn("rounded-full border px-3.5 py-1.5 text-[13px] transition", reason === r ? "border-danger bg-danger text-white" : "border-border hover:bg-foreground/[0.04]")}
          >
            {r}
          </button>
        ))}
      </div>
      <textarea
        value={comment}
        onChange={(e) => setComment(e.target.value)}
        maxLength={160}
        rows={2}
        placeholder="Un mot (facultatif) : « la poubelle est encore dans la cour »"
        className="mt-3 w-full resize-none rounded-2xl border border-border bg-background px-4 py-3 text-[14px] outline-none transition focus:border-foreground/40"
      />

      <Button size="lg" className="mt-4 w-full bg-danger text-white" onClick={submit} disabled={sending || (!reason && !comment.trim() && !cam.photo)}>
        {sending ? <Loader2 className="animate-spin" /> : <Flag />}
        {cam.photo ? "Contester avec la photo" : "Contester"}
      </Button>
      <p className="mt-2 text-center text-[12px] leading-relaxed text-muted">Si la majorité conteste, les points sont annulés et la tâche est à refaire.</p>
    </Sheet>
  );
}

function Label({ children, tone, action }: { children: React.ReactNode; tone?: "danger"; action?: React.ReactNode }) {
  return (
    <figcaption className="mt-2 flex min-h-6 items-center justify-between gap-2 px-1">
      <span className={cn("text-[10.5px] font-semibold uppercase tracking-wider", tone === "danger" ? "text-danger" : "text-muted")}>{children}</span>
      {action}
    </figcaption>
  );
}
