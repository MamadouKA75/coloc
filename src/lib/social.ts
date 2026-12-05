/**
 * Vie de coloc : fêtes (RSVP, « qui apporte quoi ») et discussion de groupe.
 * Types + données fictives. Miroir des tables `events`, `event_rsvps`,
 * `event_items` et `messages` de supabase/schema.sql.
 */
import { addDays } from "./equityEngine";

export type Rsvp = "yes" | "maybe" | "no";

export interface EventItem {
  id: string;
  label: string;
  memberId: string | null; // qui s'en charge
}

export interface CollocEvent {
  id: string;
  title: string;
  date: string; // YYYY-MM-DD
  time: string; // HH:MM
  place: string;
  description: string;
  hostId: string;
  rsvps: Record<string, Rsvp>;
  items: EventItem[];
  /** Tâche de rangement créée le lendemain (id de la tâche du moteur). */
  cleanupTaskId?: string | null;
  /** Thème visuel de la carte. */
  tone: "ember" | "night" | "olive";
  createdAt: number;
}

export interface ChatMessage {
  id: string;
  authorId: string | null; // null = message système
  text: string;
  createdAt: number;
  reactions: Record<string, string[]>; // emoji → memberIds
  /** Lien éventuel vers une fête ou une preuve. */
  ref?: { kind: "event" | "proof"; id: string };
  /** Envoyé hors ligne, pas encore reçu par le serveur. */
  pending?: boolean;
}

export const REACTIONS = ["👍", "😂", "🔥", "❤️", "👀"] as const;

export function buildSocialData(today: string, now = Date.now()) {
  const d = (n: number) => addDays(today, n);
  const H = 3600_000;
  const M = 60_000;

  const events: CollocEvent[] = [
    {
      id: "ev-cremaillere",
      title: "Crémaillère de Karim",
      date: d(6),
      time: "20:00",
      place: "Salon + balcon",
      description: "Karim arrive, on fête ça comme il se doit. Chacun peut inviter 2 personnes max.",
      hostId: "karim",
      rsvps: { karim: "yes", sam: "yes", lea: "maybe" },
      items: [
        { id: "i1", label: "Boissons", memberId: "sam" },
        { id: "i2", label: "Playlist & enceinte", memberId: "karim" },
        { id: "i3", label: "Chips, apéro", memberId: null },
        { id: "i4", label: "Gâteau", memberId: null },
        { id: "i5", label: "Gobelets réutilisables", memberId: "lea" },
      ],
      cleanupTaskId: "t-party-ev-cremaillere",
      tone: "ember",
      createdAt: now - 26 * H,
    },
    {
      id: "ev-raclette",
      title: "Soirée raclette",
      date: d(13),
      time: "19:30",
      place: "Cuisine",
      description: "Appareil prêté par la sœur d'Alex. On partage les courses.",
      hostId: "alex",
      rsvps: { alex: "yes" },
      items: [
        { id: "i6", label: "Fromage (1,5 kg)", memberId: "alex" },
        { id: "i7", label: "Pommes de terre", memberId: null },
        { id: "i8", label: "Charcuterie", memberId: null },
      ],
      cleanupTaskId: null,
      tone: "olive",
      createdAt: now - 5 * H,
    },
  ];

  const messages: ChatMessage[] = [
    { id: "m1", authorId: "lea", text: "Je rentre ce soir 🙌 quelqu'un a pensé à arroser le basilic ?", createdAt: now - 30 * H, reactions: { "❤️": ["sam"] } },
    { id: "m2", authorId: "sam", text: "Oui, il est vivant. De justesse.", createdAt: now - 29.8 * H, reactions: { "😂": ["lea", "alex"] } },
    { id: "m3", authorId: null, text: "Karim a créé l'événement « Crémaillère de Karim »", createdAt: now - 26 * H, reactions: {}, ref: { kind: "event", id: "ev-cremaillere" } },
    { id: "m4", authorId: "karim", text: "Venez nombreux samedi prochain ! J'ai mis une liste de ce qu'il manque", createdAt: now - 25.9 * H, reactions: { "🔥": ["sam", "lea"] } },
    { id: "m5", authorId: "alex", text: "Je serai pas là ce week-end-là, désolé… je vous laisse une bouteille", createdAt: now - 25 * H, reactions: {} },
    { id: "m6", authorId: null, text: "Sam a validé « Poubelle noire » avec une photo", createdAt: now - 19 * H, reactions: {} },
    { id: "m7", authorId: "alex", text: "Qui a fini le lait sans en racheter 👀", createdAt: now - 3 * H, reactions: { "👀": ["lea", "sam", "karim"] } },
    { id: "m8", authorId: "lea", text: "Coupable. J'en prends en rentrant.", createdAt: now - 2.9 * H, reactions: { "👍": ["alex"] } },
    { id: "m9", authorId: "sam", text: "Raclette le 19 ça vous va ?", createdAt: now - 42 * M, reactions: {} },
  ];

  return { events, messages };
}
