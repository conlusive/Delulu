import { EVENT_STATUSES, type EventInput, type EventStatus } from "./admin-types.ts";
import type { EventTone } from "./events.ts";

const TIME_ZONE = "Europe/Kyiv";
const TONES: readonly EventTone[] = ["cobalt", "ember", "lime", "pink"];
const TICKET_STATUSES = ["available", "low", "soldOut", "soon"] as const;

/** Every field as the admin typed it. The form keeps this; `validateEventForm` turns it into input. */
export type EventFormValues = {
  slug: string;
  title: string;
  summary: string;
  tone: string;
  routeNumber: string;
  genres: string;
  /** `YYYY-MM-DDTHH:mm`, Kyiv time (the value of a datetime-local input). */
  startsAt: string;
  endsAt: string;
  venueId: string;
  minAge: string;
  dressCode: string;
  ticketUrl: string;
  status: string;
  lineup: { time: string; artist: string; style: string }[];
  /** `capacity` is empty for no limit. */
  tickets: { name: string; priceUah: string; status: string; note: string; capacity: string }[];
};

const LOCAL_FORMAT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

function kyivOffsetMs(utcMs: number): number {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(utcMs));
  const part = (type: string) => Number(parts.find((item) => item.type === type)?.value);
  const wall = Date.UTC(part("year"), part("month") - 1, part("day"), part("hour"), part("minute"), part("second"));
  return wall - Math.floor(utcMs / 1000) * 1000;
}

/** A wall clock time in Kyiv to an ISO instant; null when the text is not a real date. */
export function kyivLocalToIso(local: string): string | null {
  const match = LOCAL_FORMAT.exec(local);
  if (!match) return null;
  const [year, month, day, hour, minute] = match.slice(1).map(Number);
  const asUtc = Date.UTC(year, month - 1, day, hour, minute);
  const check = new Date(asUtc);
  if (check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day || hour > 23 || minute > 59) {
    return null;
  }
  // Around a clock change the same wall time can map to two instants (autumn) or none (spring).
  // Keep the candidates that read back as the same wall time; the earlier one wins when ambiguous.
  const candidates = [3, 2]
    .map((hours) => asUtc - hours * 3_600_000)
    .filter((instant) => isoToKyivLocal(new Date(instant).toISOString()) === local);
  return candidates.length ? new Date(candidates[0]).toISOString() : null;
}

/** An ISO instant to the Kyiv wall clock for a datetime-local input. */
export function isoToKyivLocal(iso: string): string {
  const instant = new Date(iso).getTime();
  return new Date(instant + kyivOffsetMs(instant)).toISOString().slice(0, 16);
}

const CYRILLIC_TO_LATIN: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "h", ґ: "g", д: "d", е: "e", є: "ie", ж: "zh", з: "z", и: "y",
  і: "i", ї: "i", й: "i", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s",
  т: "t", у: "u", ф: "f", х: "kh", ц: "ts", ч: "ch", ш: "sh", щ: "shch", ь: "", ю: "iu", я: "ia",
};

/** A page address from a title: Ukrainian letters become Latin, everything else becomes a dash. */
export function slugify(title: string): string {
  const latin = [...title.toLowerCase()].map((char) => CYRILLIC_TO_LATIN[char] ?? char).join("");
  return latin
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
}

export function emptyFormValues(routeNumber?: number): EventFormValues {
  return {
    slug: "",
    title: "",
    summary: "",
    tone: "ember",
    routeNumber: routeNumber === undefined ? "" : String(routeNumber),
    genres: "",
    startsAt: "",
    endsAt: "",
    venueId: "",
    minAge: "18",
    dressCode: "",
    ticketUrl: "",
    status: "draft",
    lineup: [],
    tickets: [],
  };
}

/** A new draft that starts as a copy of an event: it needs its own address, number and date. */
export function copyValues(event: EventInput, routeNumber: number): EventFormValues {
  return {
    ...toFormValues(event),
    slug: `${slugify(event.title)}-copy`.slice(0, 80),
    routeNumber: String(routeNumber),
    status: "draft",
    // The old dates would only be a trap: the admin must pick the new ones.
    startsAt: "",
    endsAt: "",
  };
}

export function toFormValues(event: EventInput): EventFormValues {
  return {
    slug: event.slug,
    title: event.title,
    summary: event.summary,
    tone: event.tone,
    routeNumber: String(event.routeNumber),
    genres: event.genres.join(", "),
    startsAt: isoToKyivLocal(event.startsAt),
    endsAt: isoToKyivLocal(event.endsAt),
    venueId: String(event.venueId),
    minAge: String(event.minAge),
    dressCode: event.dressCode,
    ticketUrl: event.ticketUrl ?? "",
    status: event.status,
    lineup: event.lineup.map((slot) => ({ ...slot })),
    tickets: event.tickets.map((tier) => ({
      name: tier.name,
      priceUah: String(tier.priceUah),
      status: tier.status,
      note: tier.note ?? "",
      capacity: tier.capacity === null ? "" : String(tier.capacity),
    })),
  };
}

export type FormResult = { ok: true; input: EventInput } | { ok: false; errors: string[] };

function wholeNumber(text: string, min: number, max: number): number | null {
  if (!/^\d+$/.test(text.trim())) return null;
  const value = Number(text);
  return value >= min && value <= max ? value : null;
}

function isOneOf<T extends string>(options: readonly T[], value: string): value is T {
  return (options as readonly string[]).includes(value);
}

/** The API checks the same rules again; this gives the admin the first, readable answer. */
export function validateEventForm(values: EventFormValues): FormResult {
  const errors: string[] = [];
  const text = (value: string) => value.trim();

  const slug = text(values.slug);
  if (slug.length > 80 || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) {
    errors.push("Адреса: лише малі латинські літери, цифри та дефіси, наприклад route-5-night.");
  }
  if (!text(values.title) || text(values.title).length > 120) errors.push("Назва: від 1 до 120 символів.");
  if (!text(values.summary) || text(values.summary).length > 4000) errors.push("Опис: від 1 до 4000 символів.");
  if (!isOneOf(TONES, values.tone)) errors.push("Колір: оберіть зі списку.");

  const routeNumber = wholeNumber(values.routeNumber, 1, 100_000);
  if (routeNumber === null) errors.push("Номер у списку: ціле число від 1.");
  const minAge = wholeNumber(values.minAge, 0, 99);
  if (minAge === null) errors.push("Вік: ціле число від 0 до 99.");
  const venueId = wholeNumber(values.venueId, 1, 2_147_483_647);
  if (venueId === null) errors.push("Майданчик: оберіть зі списку.");

  const genres = values.genres.split(",").map(text).filter(Boolean);
  if (genres.length > 8 || genres.some((genre) => genre.length > 40)) {
    errors.push("Жанри: до 8 штук, кожен до 40 символів, через кому.");
  }

  const startsAt = kyivLocalToIso(values.startsAt);
  const endsAt = kyivLocalToIso(values.endsAt);
  if (startsAt === null) errors.push("Початок: вкажіть дату й час.");
  if (endsAt === null) errors.push("Кінець: вкажіть дату й час.");
  if (startsAt !== null && endsAt !== null) {
    const length = Date.parse(endsAt) - Date.parse(startsAt);
    if (length <= 0) errors.push("Кінець має бути пізніше за початок.");
    else if (length >= 24 * 3_600_000) errors.push("Вечірка має тривати менше доби.");
  }

  if (text(values.dressCode).length > 1000) errors.push("Дрес-код: до 1000 символів.");
  const ticketUrl = text(values.ticketUrl);
  if (ticketUrl && (!ticketUrl.startsWith("https://") || ticketUrl.length > 500)) {
    errors.push("Посилання на квитки: має починатися з https://.");
  }
  if (!isOneOf(EVENT_STATUSES, values.status)) errors.push("Статус: оберіть зі списку.");

  if (values.lineup.length > 30) errors.push("Лайнап: не більше 30 виступів.");
  values.lineup.forEach((slot, index) => {
    const row = `Виступ ${index + 1}`;
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(slot.time)) errors.push(`${row}: вкажіть час.`);
    if (!text(slot.artist) || text(slot.artist).length > 120) errors.push(`${row}: ім'я артиста до 120 символів.`);
    if (!text(slot.style) || text(slot.style).length > 60) errors.push(`${row}: стиль до 60 символів.`);
  });

  if (values.tickets.length > 10) errors.push("Квитки: не більше 10 типів.");
  values.tickets.forEach((tier, index) => {
    const row = `Квиток ${index + 1}`;
    if (!text(tier.name) || text(tier.name).length > 80) errors.push(`${row}: назва до 80 символів.`);
    if (wholeNumber(tier.priceUah, 0, 1_000_000) === null) errors.push(`${row}: ціна — ціле число від 0.`);
    if (!isOneOf(TICKET_STATUSES, tier.status)) errors.push(`${row}: оберіть статус.`);
    if (text(tier.note).length > 160) errors.push(`${row}: примітка до 160 символів.`);
    if (text(tier.capacity) && wholeNumber(tier.capacity, 0, 100_000) === null) {
      errors.push(`${row}: кількість квитків — ціле число від 0 до 100000 або порожньо.`);
    }
  });
  const names = values.tickets.map((tier) => text(tier.name)).filter(Boolean);
  if (new Set(names).size !== names.length) errors.push("Квитки: назви типів мають бути різними.");

  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    input: {
      slug,
      title: text(values.title),
      summary: text(values.summary),
      tone: values.tone as EventTone,
      routeNumber: routeNumber as number,
      genres,
      startsAt: startsAt as string,
      endsAt: endsAt as string,
      venueId: venueId as number,
      minAge: minAge as number,
      dressCode: text(values.dressCode),
      ticketUrl: ticketUrl || null,
      status: values.status as EventStatus,
      lineup: values.lineup.map((slot) => ({
        time: slot.time,
        artist: text(slot.artist),
        style: text(slot.style),
      })),
      tickets: values.tickets.map((tier) => ({
        name: text(tier.name),
        priceUah: Number(tier.priceUah),
        status: tier.status as (typeof TICKET_STATUSES)[number],
        note: text(tier.note) || null,
        capacity: text(tier.capacity) ? Number(tier.capacity) : null,
      })),
    },
  };
}
