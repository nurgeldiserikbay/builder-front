"use client";

import { LOCALES, getLocale, switchLocale, type Locale } from "@/lib/i18n";
import { API_BASE_URL } from "@/lib/api";

/**
 * Sends the choice to the account (e-mails and Telegram messages) without waiting: keepalive lets the request finish
 * after the reload, and a signed-out visitor's 401 or a sleeping API simply does not matter for the interface.
 */
function saveToAccount(locale: Locale) {
  void fetch(`${API_BASE_URL}/me/locale`, {
    method: "PUT",
    credentials: "include",
    keepalive: true,
    headers: { "Content-Type": "application/json", "Accept-Language": locale },
    body: JSON.stringify({ locale }),
  }).catch(() => undefined);
}

/** The interface language: every language under its own name. The page reloads at once in the chosen language. */
export default function LanguageSwitch({ style }: { style?: React.CSSProperties }) {
  const current = getLocale();
  return (
    <label className="lang-switch" style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 14, ...style }}>
      <span className="lang-icon" aria-hidden="true" style={{ fontSize: 16 }}>🌐</span>
      <span style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>Language / Язык / Тіл</span>
      <select value={current} suppressHydrationWarning
        onChange={(event) => { const next = event.target.value as Locale; if (next !== current) switchLocale(next, saveToAccount); }}
        style={{ border: "1px solid var(--line-strong)", borderRadius: 8, padding: "7px 10px", background: "transparent", color: "inherit", font: "inherit", fontWeight: 700, cursor: "pointer" }}>
        {LOCALES.map((locale) => (
          <option key={locale.key} value={locale.key} lang={locale.key}>{locale.label}</option>
        ))}
      </select>
    </label>
  );
}
