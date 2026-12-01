"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { scanAction } from "@/app/admin/actions";
import type { EntryState, ScannedTicket, ScanResultKind } from "@/lib/admin-types";
import { formatTime } from "@/lib/event-logic";
import { shouldHandleRead, verdict, type LastRead } from "@/lib/scan-logic";
import { UndoCheckInButton } from "./UndoCheckInButton";

type Shown = { result: ScanResultKind; ticket: ScannedTicket | null };

// The Shape Detection API is not in the TypeScript DOM lib; only what is used here is declared.
type Detector = { detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]> };
type DetectorConstructor = new (options: { formats: string[] }) => Detector;

const READ_INTERVAL_MS = 200;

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

export function ScanConsole({ eventId, initial }: { eventId: number; initial: EntryState }) {
  const [entry, setEntry] = useState(initial);
  const [shown, setShown] = useState<Shown | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [manual, setManual] = useState("");
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const videoRef = useRef<HTMLVideoElement>(null);

  const submit = useCallback(
    async (code: string) => {
      // One request at a time: a second read of a frame must not race the first.
      if (busy.current) return;
      busy.current = true;
      setPending(true);
      // A verdict from the previous guest must never stay on screen while the next one is checked.
      setShown(null);
      setError(null);
      try {
        const state = await scanAction(eventId, code);
        setError(state.error);
        if (state.result) {
          setShown({ result: state.result, ticket: state.ticket });
          navigator.vibrate?.(state.result === "ok" ? 80 : [200, 80, 200]);
        }
        if (state.entry) setEntry(state.entry);
      } catch (failure) {
        console.error("Scan request failed", failure);
        setError("Немає зв’язку з сервером. Спробуйте ще раз.");
      } finally {
        busy.current = false;
        setPending(false);
      }
    },
    [eventId],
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

  return (
    <div className="flex flex-col gap-8">
      <p className="text-5xl font-semibold tabular-nums" aria-label={`Зайшло ${entry.checkedIn} з ${entry.total}`}>
        {entry.checkedIn} <span className="text-muted">/ {entry.total}</span>
      </p>

      <div aria-live="assertive" className="min-h-40">
        {error ? (
          <p role="alert" className={`rounded-2xl p-6 text-xl font-semibold ${TONE_CLASS.stop}`}>
            {error}
          </p>
        ) : current && shown ? (
          <div className={`flex flex-col gap-1 rounded-2xl p-6 ${TONE_CLASS[current.tone]}`}>
            <p className="text-3xl font-semibold">{current.title}</p>
            {shown.ticket && (
              <p className="break-all text-lg">
                {shown.ticket.tierName} · {shown.ticket.email}
                {shown.result === "already_used" && shown.ticket.checkedInAt && (
                  <> · зайшов о {formatTime(shown.ticket.checkedInAt)}</>
                )}
              </p>
            )}
          </div>
        ) : (
          <p className="rounded-2xl border border-line p-6 text-muted">Наведіть камеру на QR-код або введіть код.</p>
        )}
      </div>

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
          className="btn btn-quiet min-h-11 self-start"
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
                  <span className="break-all font-medium">{ticket.email}</span>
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
