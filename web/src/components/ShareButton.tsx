"use client";

import { useEffect, useState } from "react";

const LABEL = "Поділитися";

export function ShareButton({ title }: { title: string }) {
  const [message, setMessage] = useState(LABEL);

  useEffect(() => {
    if (message === LABEL) return;
    const timer = setTimeout(() => setMessage(LABEL), 3000);
    return () => clearTimeout(timer);
  }, [message]);

  async function share() {
    const url = window.location.href;
    try {
      if (navigator.share) {
        await navigator.share({ title, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setMessage("Посилання скопійовано");
    } catch (error) {
      // Closing the share sheet is not a failure.
      if (error instanceof Error && error.name === "AbortError") return;
      setMessage("Скопіюйте адресу з браузера");
    }
  }

  return (
    <button type="button" onClick={share} className="pill pill-ghost cursor-pointer">
      <span aria-live="polite">{message}</span>
    </button>
  );
}
