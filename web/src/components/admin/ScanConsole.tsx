"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  checkInGuestAction,
  manifestAction,
  scanAction,
  searchGuestsAction,
  syncAction,
  type ScanState,
} from "@/app/admin/actions";
import type { EntryState, Guest, ScannedTicket } from "@/lib/admin-types";
import { formatTime } from "@/lib/event-logic";
import {
  applySync,
  dismissConflicts,
  judge,
  loadState,
  recordScan,
  saveState,
  sha256Hex,
  withManifest,
  type OfflineState,
} from "@/lib/offline-scan";
import { cleanCode, shouldHandleRead, verdict, type JudgedKind, type LastRead } from "@/lib/scan-logic";
import { UndoCheckInButton } from "./UndoCheckInButton";

type Shown = { result: JudgedKind; ticket: ScannedTicket | null; tier?: string; offline: boolean };

// The Shape Detection API is not in the TypeScript DOM lib; only what is used here is declared.
type Detector = { detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]> };
type DetectorConstructor = new (options: { formats: string[] }) => Detector;

const READ_INTERVAL_MS = 200;
/** A server that does not answer in this time is treated as no connection. */
const ONLINE_SCAN_TIMEOUT_MS = 6_000;
const REFRESH_LIST_MS = 60_000;
const SYNC_RETRY_MS = 15_000;
const SYNC_BATCH = 200;

const TONE_CLASS = {
  ok: "bg-emerald-700 text-white",
  warn: "bg-amber-400 text-black",
  stop: "bg-red-700 text-white",
} as const;

/** Reads QR codes from video frames: the native detector where there is one, jsQR elsewhere (iOS Safari). */
async function createReader(): Promise<(video: HTMLVideoElement) => Promise<string | null>> {
  const Native = (window as unknown as { BarcodeDetector?: DetectorConstructor }).BarcodeDetector;
  if (Native) {
    const detector = new Native({ formats: ["qr_code"] });
    return async (video) => (await detector.detect(video))[0]?.rawValue ?? null;
  }
  const { default: jsQR } = await import("jsqr");
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Canvas is not available");
  return async (video) => {
    // A smaller frame is enough for a QR held close and keeps a phone's CPU cool.
    const scale = Math.min(1, 640 / (video.videoWidth || 640));
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    if (canvas.width === 0) return null;
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const image = context.getImageData(0, 0, canvas.width, canvas.height);
    return jsQR(image.data, image.width, image.height)?.data ?? null;
  };
}

function cameraProblem(error: unknown): string {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError") return "Немає доступу до камери. Дозвольте його в браузері або введіть код вручну.";
  if (name === "NotFoundError") return "Камеру не знайдено. Введіть код вручну.";
  return "Не вдалося запустити камеру. Введіть код вручну.";
}

/** Rejects when the call takes longer than `ms`, so a hanging connection cannot freeze the door. */
function withTimeout<T>(call: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), ms);
    call.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

export function ScanConsole({ eventId, initial }: { eventId: number; initial: EntryState }) {
  const [entry, setEntry] = useState(initial);
  const [shown, setShown] = useState<Shown | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [manual, setManual] = useState("");
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [online, setOnline] = useState(true);
  // The browser can be online while the server is not: the line shown to the staff needs both.
  const [reachable, setReachable] = useState(true);
  const [offline, setOffline] = useState<OfflineState>({ manifest: null, queue: [], conflicts: [] });
  const [syncing, setSyncing] = useState(false);
  const busy = useRef(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  // The latest state for callbacks that outlive a render (camera loop, timers).
  const offlineRef = useRef(offline);
  const syncingRef = useRef(false);
  const onlineRef = useRef(true);

  const commit = useCallback(
    (next: OfflineState) => {
      offlineRef.current = next;
      setOffline(next);
      if (!saveState(window.localStorage, eventId, next)) {
        setError("Браузер не зберігає дані для офлайну. Вимкніть приватний режим.");
      }
    },
    [eventId],
  );

  useEffect(() => {
    // The browser-only state (stored list, connection) cannot exist during the server render.
    queueMicrotask(() => {
      commit(loadState(window.localStorage, eventId));
      onlineRef.current = navigator.onLine;
      setOnline(navigator.onLine);
    });
    const up = () => {
      onlineRef.current = true;
      setOnline(true);
    };
    const down = () => {
      onlineRef.current = false;
      setOnline(false);
    };
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
    };
  }, [eventId, commit]);

  const refreshList = useCallback(async () => {
    if (!onlineRef.current) return;
    try {
      const manifest = await withTimeout(manifestAction(eventId), ONLINE_SCAN_TIMEOUT_MS * 2);
      // The server action answers null both for a gone event and for an API that did not respond.
      setReachable(manifest !== null);
      if (manifest) commit(withManifest(offlineRef.current, manifest));
    } catch (failure) {
      setReachable(false);
      console.error("Refreshing the ticket list failed", failure);
    }
  }, [eventId, commit]);

  const syncQueue = useCallback(async () => {
    const queue = offlineRef.current.queue;
    if (syncingRef.current || queue.length === 0 || !onlineRef.current) return;
    syncingRef.current = true;
    setSyncing(true);
    const sent = queue.slice(0, SYNC_BATCH);
    try {
      const state = await withTimeout(
        syncAction(
          eventId,
          sent.map(({ code, scannedAt }) => ({ code, scannedAt })),
        ),
        ONLINE_SCAN_TIMEOUT_MS * 2,
      );
      setReachable(state.outcome !== null);
      if (state.outcome) {
        commit(applySync(offlineRef.current, sent, state.outcome.results));
        setEntry((current) => ({ ...current, checkedIn: state.outcome!.checkedIn, total: state.outcome!.total }));
      }
    } catch (failure) {
      setReachable(false);
      console.error("Syncing offline scans failed", failure);
    } finally {
      syncingRef.current = false;
      setSyncing(false);
    }
  }, [eventId, commit]);

  // Keep the list fresh while online, and push the queue as soon as there is a way to.
  useEffect(() => {
    queueMicrotask(() => void refreshList());
    const list = setInterval(() => void refreshList(), REFRESH_LIST_MS);
    const queue = setInterval(() => void syncQueue(), SYNC_RETRY_MS);
    return () => {
      clearInterval(list);
      clearInterval(queue);
    };
  }, [refreshList, syncQueue]);

  useEffect(() => {
    if (online) {
      queueMicrotask(() => {
        void syncQueue();
        void refreshList();
      });
    }
  }, [online, syncQueue, refreshList]);

  /** With no connection: judge against the downloaded list and queue the admission. */
  const scanOffline = useCallback(
    async (code: string) => {
      const hash = await sha256Hex(code);
      const verdictNow = judge(offlineRef.current, hash);
      if (verdictNow.result === "ok") {
        commit(
          recordScan(offlineRef.current, {
            code,
            hash,
            scannedAt: new Date().toISOString(),
            ticketId: verdictNow.ticketId,
          }),
        );
        setEntry((current) => ({ ...current, checkedIn: current.checkedIn + 1 }));
        setShown({ result: "ok", ticket: null, tier: verdictNow.tier, offline: true });
        navigator.vibrate?.(80);
        return;
      }
      const ticket =
        verdictNow.result === "already_used"
          ? { id: verdictNow.ticketId, email: null, label: null, tierName: verdictNow.tier, checkedInAt: verdictNow.usedAt }
          : null;
      setShown({
        result: verdictNow.result,
        ticket,
        tier: "tier" in verdictNow ? verdictNow.tier : undefined,
        offline: true,
      });
      navigator.vibrate?.([200, 80, 200]);
    },
    [commit],
  );

  const applyOnline = useCallback((state: ScanState) => {
    setError(state.error);
    if (state.result) {
      setShown({ result: state.result, ticket: state.ticket, offline: false });
      navigator.vibrate?.(state.result === "ok" ? 80 : [200, 80, 200]);
    }
    if (state.entry) setEntry(state.entry);
  }, []);

  const submit = useCallback(
    async (raw: string) => {
      // One request at a time: a second read of a frame must not race the first.
      if (busy.current) return;
      busy.current = true;
      setPending(true);
      // A verdict from the previous guest must never stay on screen while the next one is checked.
      setShown(null);
      setError(null);
      try {
        const code = cleanCode(raw);
        if (code === null) {
          setShown({ result: "unknown", ticket: null, offline: false });
          return;
        }
        if (onlineRef.current) {
          try {
            const state = await withTimeout(scanAction(eventId, code), ONLINE_SCAN_TIMEOUT_MS);
            // The web server answered but the API behind it did not: that is no connection either.
            if (state.result !== null || state.error === null) {
              setReachable(true);
              applyOnline(state);
              void syncQueue();
              return;
            }
            setReachable(false);
          } catch (failure) {
            setReachable(false);
            console.error("Online scan failed, switching to the offline list", failure);
          }
        }
        await scanOffline(code);
      } finally {
        busy.current = false;
        setPending(false);
      }
    },
    [eventId, applyOnline, scanOffline, syncQueue],
  );

  useEffect(() => {
    if (!cameraOn) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stream: MediaStream | undefined;
    let last: LastRead | null = null;

    async function run() {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        setCameraError("Камера працює лише на захищеному з’єднанні (https). Введіть код вручну.");
        setCameraOn(false);
        return;
      }
      try {
        const opened = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
        if (stopped) {
          // The effect was cleaned up while the permission prompt was open: nobody else will stop this stream.
          opened.getTracks().forEach((track) => track.stop());
          return;
        }
        stream = opened;
        const read = await createReader();
        const video = videoRef.current;
        if (stopped || !video) return;
        video.srcObject = stream;
        await video.play();
        const tick = async () => {
          if (stopped) return;
          try {
            const code = video.readyState >= 2 ? await read(video) : null;
            if (code) {
              const now = Date.now();
              if (busy.current) {
                // A different code stays unread so it is handled as soon as the request ends.
                if (last?.code === code) last = { code, seenAt: now };
              } else {
                const handle = shouldHandleRead(last, code, now);
                last = { code, seenAt: now };
                if (handle) void submit(code);
              }
            }
          } catch (failure) {
            console.error("Reading a frame failed", failure);
          }
          if (!stopped) timer = setTimeout(tick, READ_INTERVAL_MS);
        };
        void tick();
      } catch (failure) {
        if (stopped) return;
        console.error("Starting the camera failed", failure);
        setCameraError(cameraProblem(failure));
        setCameraOn(false);
      }
    }
    void run();

    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [cameraOn, submit]);

  function submitManual(event: React.FormEvent) {
    event.preventDefault();
    if (!manual.trim() || busy.current) return;
    void submit(manual);
    setManual("");
  }

  const current = shown ? verdict(shown.result) : null;
  const queued = offline.queue.length;
  const listSize = offline.manifest?.tickets.length ?? 0;

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-3">
        <p className="text-5xl font-semibold tabular-nums" aria-label={`Зайшло ${entry.checkedIn} з ${entry.total}`}>
          {entry.checkedIn} <span className="text-muted">/ {entry.total}</span>
        </p>
        <ConnectionLine
          online={online && reachable}
          queued={queued}
          syncing={syncing}
          listSize={listSize}
          listAt={offline.manifest?.generatedAt ?? null}
          onSync={() => void syncQueue()}
        />
      </div>

      <div aria-live="assertive" className="min-h-40">
        {error ? (
          <p role="alert" className={`rounded-2xl p-6 text-xl font-semibold ${TONE_CLASS.stop}`}>
            {error}
          </p>
        ) : current && shown ? (
          <div className={`flex flex-col gap-1 rounded-2xl p-6 ${TONE_CLASS[current.tone]}`}>
            <p className="text-3xl font-semibold">{current.title}</p>
            {(shown.ticket || shown.tier) && (
              <p className="break-all text-lg">
                {shown.ticket?.tierName ?? shown.tier}
                {(shown.ticket?.email ?? shown.ticket?.label) && ` · ${shown.ticket?.email ?? shown.ticket?.label}`}
                {shown.result === "already_used" && shown.ticket?.checkedInAt && (
                  <> · зайшов о {formatTime(shown.ticket.checkedInAt)}</>
                )}
              </p>
            )}
            {shown.offline && <p className="text-sm opacity-90">Без зв’язку: перевірено за збереженим списком.</p>}
          </div>
        ) : (
          <p className="rounded-2xl border border-line p-6 text-muted">Наведіть камеру на QR-код або введіть код.</p>
        )}
      </div>

      {offline.conflicts.length > 0 && (
        <section className="flex flex-col gap-3 rounded-2xl border border-amber-400/60 p-4" aria-labelledby="conflicts">
          <h2 id="conflicts" className="text-lg font-semibold">
            Розбіжності після синхронізації
          </h2>
          <p className="text-sm text-muted">
            Ці гості пройшли без зв’язку, а сервер із цим не погодився: квиток уже використано, скасовано або
            невідомий.
          </p>
          <ul className="flex flex-col divide-y divide-line">
            {offline.conflicts.map((conflict, index) => (
              <li key={index} className="flex flex-col gap-0.5 py-2 text-sm">
                <span className="font-medium">{verdict(conflict.result).title}</span>
                <span className="text-muted">
                  Відскановано о {formatTime(conflict.scannedAt)}
                  {conflict.usedAt && `, на сервері вхід о ${formatTime(conflict.usedAt)}`} · код {conflict.code.slice(0, 6)}…
                </span>
              </li>
            ))}
          </ul>
          <button type="button" className="btn btn-quiet self-start" onClick={() => commit(dismissConflicts(offlineRef.current))}>
            Зрозуміло
          </button>
        </section>
      )}

      <section className="flex flex-col gap-3" aria-labelledby="camera">
        <h2 id="camera" className="text-xl font-semibold">
          Камера
        </h2>
        {cameraOn && (
          <video ref={videoRef} playsInline muted className="aspect-square w-full max-w-sm rounded-2xl bg-surface object-cover" />
        )}
        {cameraError && (
          <p role="alert" className="text-sm text-muted">
            {cameraError}
          </p>
        )}
        <button
          type="button"
          onClick={() => {
            setCameraError(null);
            setCameraOn((on) => !on);
          }}
          className="btn btn-quiet self-start"
        >
          {cameraOn ? "Вимкнути камеру" : "Увімкнути камеру"}
        </button>
      </section>

      <form onSubmit={submitManual} noValidate className="flex flex-col gap-3" aria-label="Ввести код вручну">
        <label className="flex flex-col gap-2 text-sm font-medium">
          Код квитка вручну
          <input
            className="field font-mono"
            maxLength={64}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            value={manual}
            onChange={(event) => setManual(event.target.value)}
          />
        </label>
        <button type="submit" disabled={pending || !manual.trim()} className="btn btn-primary self-start disabled:opacity-60">
          {pending ? "Перевіряємо…" : "Перевірити"}
        </button>
      </form>

      <GuestSearch eventId={eventId} online={online} onChecked={applyOnline} />

      <section className="flex flex-col gap-3" aria-labelledby="recent">
        <h2 id="recent" className="text-xl font-semibold">
          Останні входи
        </h2>
        {entry.recent.length === 0 ? (
          <p className="text-muted">Поки ніхто не зайшов.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line border-y border-line">
            {entry.recent.map((ticket) => (
              <li key={ticket.id} className="grid gap-3 py-3 sm:grid-cols-[1fr_auto] sm:items-center">
                <span className="flex flex-col">
                  <span className="break-all font-medium">{ticket.email ?? ticket.label}</span>
                  <span className="text-sm text-muted">
                    {ticket.tierName}
                    {ticket.checkedInAt && ` · ${formatTime(ticket.checkedInAt)}`}
                  </span>
                </span>
                <UndoCheckInButton
                  eventId={eventId}
                  ticketId={ticket.id}
                  onDone={(fresh) => fresh && setEntry(fresh)}
                />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function ConnectionLine({
  online,
  queued,
  syncing,
  listSize,
  listAt,
  onSync,
}: {
  online: boolean;
  queued: number;
  syncing: boolean;
  listSize: number;
  listAt: string | null;
  onSync: () => void;
}) {
  return (
    <div className="flex flex-col gap-1 text-sm" role="status">
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="inline-flex items-center gap-1.5 font-medium">
          <span aria-hidden className={`size-2 rounded-full ${online ? "bg-emerald-500" : "bg-amber-400"}`} />
          {online ? "Є зв’язок" : "Без зв’язку: працює за збереженим списком"}
        </span>
        {queued > 0 && (
          <span className="text-muted">
            Чекає відправки: {queued}
            {online && (
              <>
                {" · "}
                <button type="button" onClick={onSync} disabled={syncing} className="underline underline-offset-2 disabled:opacity-60">
                  {syncing ? "Відправляємо…" : "Відправити зараз"}
                </button>
              </>
            )}
          </span>
        )}
      </p>
      <p className="text-muted">
        {listAt
          ? `Список квитків на пристрої: ${listSize}, оновлено о ${formatTime(listAt)}`
          : online
            ? "Завантажуємо список квитків для роботи без зв’язку…"
            : "Список квитків не збережено: без зв’язку перевірити не вийде."}
      </p>
    </div>
  );
}

function GuestSearch({
  eventId,
  online,
  onChecked,
}: {
  eventId: number;
  online: boolean;
  onChecked: (state: ScanState) => void;
}) {
  const [query, setQuery] = useState("");
  const [guests, setGuests] = useState<Guest[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [working, setWorking] = useState(false);

  async function search(event: React.FormEvent) {
    event.preventDefault();
    if (query.trim().length < 3 || working) return;
    setWorking(true);
    setMessage(null);
    try {
      const state = await searchGuestsAction(eventId, query);
      setGuests(state.guests);
      setMessage(state.error);
    } catch (failure) {
      console.error("Guest search failed", failure);
      setMessage("Немає зв’язку з сервером.");
    } finally {
      setWorking(false);
    }
  }

  async function letIn(guest: Guest) {
    if (working) return;
    setWorking(true);
    try {
      const state = await checkInGuestAction(eventId, guest.id);
      onChecked(state);
      if (state.result === "ok" || state.result === "already_used") {
        setGuests((current) =>
          (current ?? []).map((item) =>
            item.id === guest.id ? { ...item, checkedInAt: state.ticket?.checkedInAt ?? item.checkedInAt } : item,
          ),
        );
      }
    } catch (failure) {
      console.error("Checking a guest in failed", failure);
      setMessage("Немає зв’язку з сервером.");
    } finally {
      setWorking(false);
    }
  }

  return (
    <section className="flex flex-col gap-3" aria-labelledby="guests">
      <h2 id="guests" className="text-xl font-semibold">
        Пошук гостя
      </h2>
      <p className="text-sm text-muted">Для гостя без QR-коду: частина email, від трьох символів. Працює лише зі зв’язком.</p>
      <form onSubmit={search} noValidate className="flex gap-2" aria-label="Пошук гостя за email">
        <input
          className="field min-w-0 flex-1"
          type="search"
          maxLength={100}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          placeholder="email"
          aria-label="Частина email гостя"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <button type="submit" disabled={!online || working || query.trim().length < 3} className="btn btn-quiet disabled:opacity-60">
          Знайти
        </button>
      </form>
      {message && (
        <p role="alert" className="text-sm text-muted">
          {message}
        </p>
      )}
      {guests !== null && guests.length === 0 && !message && <p className="text-muted">Нікого не знайдено.</p>}
      {guests !== null && guests.length > 0 && (
        <ul className="flex flex-col divide-y divide-line border-y border-line">
          {guests.map((guest) => (
            <li key={guest.id} className="grid gap-2 py-3 sm:grid-cols-[1fr_auto] sm:items-center">
              <span className="flex flex-col">
                <span className="break-all font-medium">{guest.email}</span>
                <span className="text-sm text-muted">
                  {guest.tierName}
                  {guest.status === "cancelled" && " · скасовано"}
                  {guest.checkedInAt && ` · зайшов о ${formatTime(guest.checkedInAt)}`}
                </span>
              </span>
              {guest.status === "valid" && !guest.checkedInAt && (
                <button type="button" disabled={working} onClick={() => void letIn(guest)} className="btn btn-primary disabled:opacity-60">
                  Впустити
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
