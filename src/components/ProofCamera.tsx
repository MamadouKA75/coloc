"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Camera, Check, Loader2, RotateCcw, ShieldAlert } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { isSupabaseConfigured } from "@/lib/supabase/client";
import { uploadProof } from "@/lib/supabase/proofs";
import { usePhotoCapture } from "./usePhotoCapture";

/**
 * Preuve photo : caméra arrière → filigrane → aperçu → envoi.
 * - Supabase configuré + ids réels → upload Storage + ligne `proofs`.
 * - Sinon (démo) → la photo filigranée est renvoyée en data URL via onDone.
 */
export function ProofCamera({
  open,
  onClose,
  taskTitle,
  memberName,
  householdId,
  assignmentId,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  taskTitle: string;
  memberName: string;
  householdId?: string;
  assignmentId?: string;
  onDone: (photoUrl: string, takenAt: Date) => void;
}) {
  const cam = usePhotoCapture({ memberName, taskTitle, kind: "proof" });
  const [uploading, setUploading] = useState(false);

  const close = () => {
    cam.reset();
    setUploading(false);
    onClose();
  };

  async function send() {
    if (!cam.photo) return;
    setUploading(true);
    try {
      if (isSupabaseConfigured && householdId && assignmentId) {
        const { signedUrl } = await uploadProof({ householdId, assignmentId, blob: cam.photo.blob, takenAt: cam.photo.takenAt });
        onDone(signedUrl, cam.photo.takenAt);
      } else {
        await new Promise((r) => setTimeout(r, 450)); // simulation réseau en démo
        onDone(cam.photo.dataUrl, cam.photo.takenAt);
      }
      close();
    } catch (err) {
      cam.setError(`Envoi impossible : ${(err as Error).message}`);
      setUploading(false);
    }
  }

  return (
    <Sheet open={open} onClose={close} title={taskTitle || "Preuve"} eyebrow="Preuve photo">
      {cam.input}
      <p className="mb-5 text-[14px] leading-relaxed text-muted">La photo est horodatée et signée de ton nom. Les photos de la galerie sont refusées.</p>

      <AnimatePresence mode="wait">
        {(cam.phase === "idle" || cam.phase === "error") && (
          <motion.div key="idle" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="space-y-3">
            <CameraButton onClick={cam.open} label="Ouvrir l'appareil photo" />
            {cam.error && <ErrorBox>{cam.error}</ErrorBox>}
          </motion.div>
        )}
        {cam.phase === "processing" && <Processing key="proc" />}
        {cam.phase === "preview" && cam.photo && (
          <motion.div key="prev" initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} className="space-y-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={cam.photo.dataUrl} alt="Aperçu de la preuve" className="w-full rounded-[20px]" />
            <p className="text-center text-[12px] text-muted tabular">
              {Math.round(cam.photo.blob.size / 1024)} Ko · {cam.photo.width}×{cam.photo.height}
            </p>
            {cam.error && <ErrorBox>{cam.error}</ErrorBox>}
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" size="lg" onClick={cam.open} disabled={uploading}>
                <RotateCcw /> Reprendre
              </Button>
              <Button variant="ink" size="lg" onClick={send} disabled={uploading}>
                {uploading ? <Loader2 className="animate-spin" /> : <Check />} Envoyer
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </Sheet>
  );
}

export function CameraButton({ onClick, label, tone = "default", compact }: { onClick: () => void; label: string; tone?: "default" | "danger"; compact?: boolean }) {
  return (
    <button
      onClick={onClick}
      className={
        "group flex w-full flex-col items-center justify-center gap-3 rounded-[22px] border border-dashed transition " +
        (compact ? "aspect-[16/9] " : "aspect-[4/3] ") +
        (tone === "danger" ? "border-danger/40 bg-danger/[0.05] text-danger hover:bg-danger/[0.09]" : "border-foreground/25 bg-foreground/[0.03] hover:bg-foreground/[0.06]")
      }
    >
      <span className={"flex size-14 items-center justify-center rounded-full transition group-active:scale-90 " + (tone === "danger" ? "bg-danger text-white" : "bg-ink text-ink-foreground")}>
        <Camera className="size-6" strokeWidth={1.8} />
      </span>
      <span className="text-[14px] font-medium">{label}</span>
    </button>
  );
}

export function ErrorBox({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2 rounded-2xl bg-danger/10 p-3 text-[13px] text-danger">
      <ShieldAlert className="mt-0.5 size-4 shrink-0" />
      {children}
    </div>
  );
}

export function Processing() {
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex aspect-[4/3] flex-col items-center justify-center gap-2 text-[14px] text-muted">
      <Loader2 className="size-7 animate-spin" />
      Application du filigrane…
    </motion.div>
  );
}
