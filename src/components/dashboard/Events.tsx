"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Check, ChevronDown, Clock, MapPin, Plus, Sparkles } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { addDays } from "@/lib/equityEngine";
import type { CollocEvent, Rsvp } from "@/lib/social";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { Avatar, AvatarStack } from "./Avatar";

const TONES: Record<CollocEvent["tone"], { bg: string; fg: string; sub: string; chip: string }> = {
  ember: { bg: "bg-primary", fg: "text-primary-foreground", sub: "text-primary-foreground/70", chip: "bg-black/10" },
  night: { bg: "bg-ink", fg: "text-ink-foreground", sub: "text-ink-foreground/60", chip: "bg-ink-foreground/10" },
  olive: { bg: "bg-[#56633a]", fg: "text-[#f4f0e2]", sub: "text-[#f4f0e2]/65", chip: "bg-black/15" },
};

const RSVP_LABEL: Record<Rsvp, string> = { yes: "J'y serai", maybe: "Peut-être", no: "Pas dispo" };

export function Events() {
  const { events, today } = useStore();
  const [creating, setCreating] = useState(false);
  const upcoming = events.filter((e) => e.date >= today).sort((a, b) => (a.date < b.date ? -1 : 1));
  const past = events.filter((e) => e.date < today).sort((a, b) => (a.date < b.date ? 1 : -1));
  const [openId, setOpenId] = useState<string | null>(upcoming[0]?.id ?? null);

  return (
    <div className="space-y-4">
      <Button variant="ink" size="lg" className="w-full" onClick={() => setCreating(true)}>
        <Plus /> Organiser quelque chose
      </Button>

      {upcoming.length === 0 && (
        <p className="py-10 text-center font-serif text-[24px] text-muted">
          Calme plat. <em>Pour l&apos;instant.</em>
        </p>
      )}

      {upcoming.map((ev, i) => (
        <EventCard key={ev.id} ev={ev} index={i} open={openId === ev.id} onToggle={() => setOpenId(openId === ev.id ? null : ev.id)} />
      ))}

      {past.length > 0 && (
        <div className="pt-2">
          <p className="eyebrow mb-2">Passées</p>
          <ul className="divide-y divide-border border-y border-border">
            {past.map((ev) => (
              <li key={ev.id} className="flex items-center justify-between py-3 text-[14px]">
                <span>{ev.title}</span>
                <span className="text-muted">{fmtShort(ev.date)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <CreateEventSheet
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={(id) => {
          setCreating(false);
          setOpenId(id);
        }}
      />
    </div>
  );
}

function fmtShort(d: string) {
  return new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));
}

function EventCard({ ev, index, open, onToggle }: { ev: CollocEvent; index: number; open: boolean; onToggle: () => void }) {
  const { state, me, today, rsvp, claimItem, addItem } = useStore();
  const [newItem, setNewItem] = useState("");
  const tone = TONES[ev.tone];
  const names = Object.fromEntries(state.members.map((m) => [m.id, m.name]));
  const going = Object.entries(ev.rsvps).filter(([, r]) => r === "yes").map(([id]) => id);
  const maybe = Object.entries(ev.rsvps).filter(([, r]) => r === "maybe").length;
  const mine = ev.rsvps[me];
  const dt = new Date(`${ev.date}T00:00:00Z`);
  const inDays = Math.round((dt.getTime() - new Date(`${today}T00:00:00Z`).getTime()) / 86_400_000);
  const cleanup = ev.cleanupTaskId ? state.assignments.find((a) => a.taskId === ev.cleanupTaskId) : undefined;
  const claimed = ev.items.filter((i) => i.memberId).length;

  return (
    <motion.article
      layout
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: "spring", damping: 26, stiffness: 240, delay: index * 0.06 }}
      className="overflow-hidden rounded-[28px] border border-border bg-card"
    >
      {/* Affiche */}
      <button onClick={onToggle} className={cn("relative block w-full overflow-hidden p-5 text-left", tone.bg, tone.fg)}>
        <Confetti />
        <div className="relative flex items-start gap-4">
          <div className="text-center">
            <p className={cn("text-[11px] font-semibold uppercase tracking-[0.14em]", tone.sub)}>
              {new Intl.DateTimeFormat("fr-FR", { month: "short", timeZone: "UTC" }).format(dt).replace(".", "")}
            </p>
            <p className="font-serif text-[64px] leading-[0.85]">{dt.getUTCDate()}</p>
            <p className={cn("text-[11px] font-medium", tone.sub)}>{new Intl.DateTimeFormat("fr-FR", { weekday: "long", timeZone: "UTC" }).format(dt)}</p>
          </div>
          <div className="min-w-0 flex-1 pt-1">
            <span className={cn("inline-block rounded-full px-2.5 py-1 text-[10.5px] font-semibold uppercase tracking-wider", tone.chip)}>
              {inDays === 0 ? "Ce soir" : inDays === 1 ? "Demain" : `Dans ${inDays} jours`}
            </span>
            <h3 className="mt-2 font-serif text-[30px] leading-[0.98]">{ev.title}</h3>
            <p className={cn("mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px]", tone.sub)}>
              <span className="inline-flex items-center gap-1">
                <Clock className="size-3.5" /> {ev.time.replace(":", " h ")}
              </span>
              {ev.place && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="size-3.5" /> {ev.place}
                </span>
              )}
            </p>
          </div>
          <ChevronDown className={cn("mt-1 size-5 shrink-0 transition-transform", open && "rotate-180", tone.sub)} />
        </div>
      </button>

      {/* Résumé participants */}
      <div className="flex items-center gap-3 px-5 py-3.5">
        {going.length > 0 ? <AvatarStack ids={going} names={names} /> : <span className="text-[13px] text-muted">Personne pour l&apos;instant</span>}
        <p className="flex-1 text-[13px] text-muted">
          {going.length} partant{going.length > 1 ? "s" : ""}
          {maybe > 0 && ` · ${maybe} peut-être`}
        </p>
        <span className="text-[12px] text-muted tabular">
          {claimed}/{ev.items.length} prévus
        </span>
      </div>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }} className="overflow-hidden">
            <div className="space-y-5 border-t border-border px-5 pb-5 pt-4">
              {ev.description && <p className="text-[14px] leading-relaxed">{ev.description}</p>}

              {/* RSVP */}
              <div>
                <p className="eyebrow mb-2">Ta réponse</p>
                <div className="relative grid grid-cols-3 rounded-full bg-foreground/[0.06] p-1">
                  {(Object.keys(RSVP_LABEL) as Rsvp[]).map((r) => (
                    <button key={r} onClick={() => rsvp(ev.id, r)} className={cn("relative rounded-full py-2 text-[13px] font-medium transition-colors", mine === r ? "text-ink-foreground" : "text-muted hover:text-foreground")}>
                      {mine === r && <motion.span layoutId={`rsvp-${ev.id}`} className="absolute inset-0 rounded-full bg-ink" transition={{ type: "spring", damping: 30, stiffness: 400 }} />}
                      <span className="relative">{RSVP_LABEL[r]}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Qui apporte quoi */}
              <div>
                <p className="eyebrow mb-1">Qui apporte quoi</p>
                <ul className="divide-y divide-border">
                  {ev.items.map((it) => {
                    const isMine = it.memberId === me;
                    const taken = it.memberId && !isMine;
                    return (
                      <li key={it.id}>
                        <button disabled={!!taken} onClick={() => claimItem(ev.id, it.id)} className="flex w-full items-center gap-3 py-3 text-left disabled:cursor-default">
                          <motion.span
                            animate={{ scale: isMine ? [1, 1.25, 1] : 1 }}
                            className={cn(
                              "flex size-5 shrink-0 items-center justify-center rounded-md border transition-colors",
                              isMine ? "border-primary bg-primary text-primary-foreground" : taken ? "border-foreground/20 bg-foreground/10" : "border-foreground/25",
                            )}
                          >
                            {(isMine || taken) && <Check className="size-3" strokeWidth={3} />}
                          </motion.span>
                          <span className={cn("flex-1 text-[14px]", taken && "text-muted")}>{it.label}</span>
                          {it.memberId ? (
                            <span className="flex items-center gap-1.5 text-[12px] text-muted">
                              {isMine ? "toi" : names[it.memberId]}
                              <Avatar id={it.memberId} name={names[it.memberId] ?? "?"} size="xs" />
                            </span>
                          ) : (
                            <span className="text-[12px] text-primary">je m&apos;en charge</span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    addItem(ev.id, newItem);
                    setNewItem("");
                  }}
                  className="mt-1 flex items-center gap-2 border-t border-border pt-3"
                >
                  <Plus className="size-4 text-muted" />
                  <input
                    value={newItem}
                    onChange={(e) => setNewItem(e.target.value)}
                    placeholder="Ajouter quelque chose à apporter"
                    className="flex-1 bg-transparent text-[14px] outline-none placeholder:text-muted"
                    maxLength={60}
                  />
                  {newItem.trim() && (
                    <button type="submit" className="text-[13px] font-medium text-primary">
                      Ajouter
                    </button>
                  )}
                </form>
              </div>

              {/* Rangement lié à l'algorithme */}
              {ev.cleanupTaskId && (
                <div className="flex items-center gap-3 rounded-2xl bg-foreground/[0.04] p-3.5">
                  <span className="flex size-9 items-center justify-center rounded-full bg-card">
                    <Sparkles className="size-4" />
                  </span>
                  <p className="flex-1 text-[13px] leading-snug">
                    <span className="font-medium">Rangement le {fmtShort(addDays(ev.date, 1))}</span>
                    <br />
                    <span className="text-muted">
                      {cleanup?.memberId
                        ? `Confié à ${cleanup.memberId === me ? "toi" : names[cleanup.memberId]} par l'algorithme · ${cleanup.points} pts`
                        : "Sera attribué automatiquement · 40 pts"}
                    </span>
                  </p>
                </div>
              )}

              <p className="text-[12px] text-muted">Organisé par {ev.hostId === me ? "toi" : names[ev.hostId]}</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.article>
  );
}

/** Confettis géométriques discrets dans l'affiche. */
function Confetti() {
  const bits = [
    { x: "72%", y: "12%", r: 18, w: 22, h: 6 },
    { x: "86%", y: "52%", r: -30, w: 8, h: 8 },
    { x: "62%", y: "78%", r: 45, w: 16, h: 5 },
    { x: "92%", y: "22%", r: 70, w: 6, h: 14 },
    { x: "78%", y: "88%", r: -12, w: 10, h: 10 },
  ];
  return (
    <span aria-hidden className="pointer-events-none absolute inset-0">
      {bits.map((b, i) => (
        <motion.span
          key={i}
          className={cn("absolute bg-current opacity-[0.16]", i % 2 ? "rounded-full" : "rounded-[2px]")}
          style={{ left: b.x, top: b.y, width: b.w, height: b.h, rotate: b.r }}
          animate={{ y: [0, -4, 0], rotate: [b.r, b.r + 10, b.r] }}
          transition={{ duration: 4 + i, repeat: Infinity, ease: "easeInOut" }}
        />
      ))}
    </span>
  );
}

function CreateEventSheet({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (id: string) => void }) {
  const { today, createEvent } = useStore();
  const [title, setTitle] = useState("");
  const [date, setDate] = useState(addDays(today, 7));
  const [time, setTime] = useState("20:00");
  const [place, setPlace] = useState("");
  const [description, setDescription] = useState("");
  const [items, setItems] = useState("Boissons\nApéro\nMusique");
  const [cleanup, setCleanup] = useState(true);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || date < today) return;
    const id = createEvent({ title, date, time, place, description, items: items.split("\n"), cleanup });
    setTitle("");
    setPlace("");
    setDescription("");
    onCreated(id);
  };

  const field = "w-full rounded-2xl border border-border bg-background px-4 py-3 text-[15px] outline-none transition focus:border-foreground/40";

  return (
    <Sheet open={open} onClose={onClose} title="Nouvelle soirée" eyebrow="Organiser">
      <form onSubmit={submit} className="space-y-3">
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Nom (ex : Soirée crêpes)" className={cn(field, "font-serif text-[22px]")} maxLength={60} required autoFocus />
        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="eyebrow mb-1 block">Date</span>
            <input type="date" value={date} min={today} onChange={(e) => setDate(e.target.value)} className={field} required />
          </label>
          <label className="block">
            <span className="eyebrow mb-1 block">Heure</span>
            <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className={field} required />
          </label>
        </div>
        <input value={place} onChange={(e) => setPlace(e.target.value)} placeholder="Lieu (salon, toit, chez un pote…)" className={field} maxLength={60} />
        <textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Un mot pour les colocs" rows={2} className={cn(field, "resize-none")} maxLength={300} />
        <label className="block">
          <span className="eyebrow mb-1 block">À apporter · une ligne par chose</span>
          <textarea value={items} onChange={(e) => setItems(e.target.value)} rows={3} className={cn(field, "resize-none")} />
        </label>
        <button type="button" onClick={() => setCleanup((v) => !v)} className="flex w-full items-center gap-3 rounded-2xl border border-border p-3.5 text-left">
          <span className={cn("flex h-6 w-10 shrink-0 items-center rounded-full p-0.5 transition-colors", cleanup ? "bg-primary" : "bg-foreground/15")}>
            <motion.span layout className={cn("size-5 rounded-full bg-white shadow", cleanup && "ml-auto")} />
          </span>
          <span className="text-[13px] leading-snug">
            <span className="font-medium">Prévoir le rangement le lendemain</span>
            <br />
            <span className="text-muted">Une tâche de 40 pts, attribuée équitablement</span>
          </span>
        </button>
        <Button type="submit" variant="ink" size="lg" className="w-full" disabled={!title.trim()}>
          Créer et prévenir la coloc
        </Button>
      </form>
    </Sheet>
  );
}
