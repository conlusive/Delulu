"use client";

import { useActionState } from "react";
import { saveVenueAction, type VenueState } from "@/app/admin/actions";
import type { AdminVenue } from "@/lib/admin-types";

const INITIAL: VenueState = { error: null, saved: false };

/** One venue: the empty form adds, the filled one edits. */
export function VenueForm({ venue }: { venue: AdminVenue | null }) {
  const [state, action, pending] = useActionState(saveVenueAction.bind(null, venue?.id ?? null), INITIAL);

  return (
    <form action={action} className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Назва
          <input name="name" required maxLength={120} defaultValue={venue?.name} placeholder="Назва клубу" className="field" />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Адреса
          <input name="address" required maxLength={240} defaultValue={venue?.address} placeholder="Вулиця, номер" className="field" />
        </label>
      </div>
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        Укриття
        <textarea
          name="shelter"
          maxLength={2000}
          defaultValue={venue?.shelter}
          placeholder="Де гості переховуються під час тривоги"
          className="field"
        />
        <span className="text-xs font-normal text-muted">Необов’язково.</span>
      </label>
      {state.error && (
        <p role="alert" className="text-sm font-medium">
          {state.error}
        </p>
      )}
      <div className="flex items-center gap-4">
        <button type="submit" disabled={pending} className="btn btn-primary min-h-10 sm:min-h-9 px-5 text-sm disabled:opacity-60">
          {pending ? "Зберігаємо…" : venue ? "Зберегти" : "Додати майданчик"}
        </button>
        {state.saved && (
          <p role="status" className="text-sm text-muted">
            Збережено.
          </p>
        )}
      </div>
    </form>
  );
}
