"use client";

import { useState } from "react";
import { CodeLogin } from "./CodeLogin";
import { PasswordLogin } from "./PasswordLogin";

const TABS = [
  { id: "password", label: "Пароль" },
  { id: "code", label: "Код з пошти" },
] as const;

type Tab = (typeof TABS)[number]["id"];

/** With `codeLogin` off (mail is not set up) there is only the password form. */
export function AccountLogin({ codeLogin }: { codeLogin: boolean }) {
  const [tab, setTab] = useState<Tab>("password");

  return (
    <div className="flex flex-col gap-6">
      {codeLogin && (
      <div role="tablist" aria-label="Спосіб входу" className="flex gap-2">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            id={`login-tab-${item.id}`}
            aria-selected={tab === item.id}
            aria-controls="login-panel"
            onClick={() => setTab(item.id)}
            className={`btn btn-quiet ${tab === item.id ? "font-semibold underline underline-offset-8" : "text-muted"}`}
          >
            {item.label}
          </button>
        ))}
      </div>
      )}
      <div role="tabpanel" id="login-panel" aria-labelledby={`login-tab-${tab}`}>
        {tab === "password" || !codeLogin ? <PasswordLogin canReset={codeLogin} /> : <CodeLogin />}
      </div>
      <p className="border-t border-line pt-5 text-sm text-muted">
        Вперше тут?{" "}
        <a href="/account/register" className="text-fg underline underline-offset-4">
          Створити акаунт
        </a>
      </p>
    </div>
  );
}
