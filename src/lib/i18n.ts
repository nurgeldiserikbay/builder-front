// Interface language. Texts are written in Russian in the code and wrapped in t(); each dictionary in src/i18n maps the
// Russian text to its translation. A text without a translation falls back to English (Kazakh falls back to Russian),
// and then to the Russian original. The choice lives in the «bp_locale» cookie (and in the account, for e-mails), so it
// is known before the first render.
//
// Only the chosen language is sent to the browser: the root layout loads /i18n/<locale> with a beforeInteractive script
// that puts the dictionary in window.__BP_I18N before any app code runs, so even module-level t() calls are translated.

export const LOCALES = [
  { key: "ru", label: "Русский", intl: "ru-RU" },
  { key: "en", label: "English", intl: "en-GB" },
  { key: "kk", label: "Қазақша", intl: "kk-KZ" },
  { key: "zh", label: "中文", intl: "zh-CN" },
  { key: "hi", label: "हिन्दी", intl: "hi-IN" },
  { key: "es", label: "Español", intl: "es-ES" },
  { key: "fr", label: "Français", intl: "fr-FR" },
  { key: "ar", label: "العربية", intl: "ar", rtl: true },
  { key: "bn", label: "বাংলা", intl: "bn-BD" },
  { key: "pt", label: "Português", intl: "pt-BR" },
  { key: "ur", label: "اردو", intl: "ur-PK", rtl: true },
] as const satisfies ReadonlyArray<{ key: string; label: string; intl: string; rtl?: boolean }>;

export type Locale = (typeof LOCALES)[number]["key"];
export const LOCALE_COOKIE = "bp_locale";
const KEYS = LOCALES.map((locale) => locale.key) as readonly string[];

export function parseLocale(value: string | null | undefined): Locale | null {
  return value && KEYS.includes(value) ? (value as Locale) : null;
}

/** The first supported language of an Accept-Language header (or navigator.languages); Russian when nothing is known. */
export function localeFromAcceptLanguage(header: string | null | undefined): Locale {
  if (!header) return "ru";
  for (const part of header.split(",")) {
    const code = part.split(";")[0]?.trim().toLowerCase().split("-")[0];
    const locale = parseLocale(code);
    if (locale) return locale;
  }
  return "en";
}

export const isRtl = (locale: Locale): boolean => LOCALES.some((item) => item.key === locale && "rtl" in item && item.rtl);

type Dictionary = Record<string, string>;
declare global {
  // eslint-disable-next-line no-var
  var __BP_I18N: { locale: Locale; texts: Dictionary } | undefined;
  // eslint-disable-next-line no-var
  var __BP_I18N_SERVER: Partial<Record<Locale, Dictionary>> | undefined;
}

function cookieLocale(): Locale | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(new RegExp(`(?:^|; )${LOCALE_COOKIE}=([^;]+)`));
  return parseLocale(match?.[1]);
}

let current: Locale = (typeof window !== "undefined" && window.__BP_I18N?.locale)
  || cookieLocale()
  || (typeof navigator !== "undefined" && typeof document !== "undefined" ? localeFromAcceptLanguage(navigator.languages?.join(",") ?? navigator.language) : "ru");

export const getLocale = (): Locale => current;
export function setCurrentLocale(locale: Locale) { current = locale; }

function dictionary(locale: Locale): Dictionary {
  if (locale === "ru") return {};
  if (typeof window !== "undefined") return window.__BP_I18N?.locale === locale ? window.__BP_I18N.texts : {};
  return globalThis.__BP_I18N_SERVER?.[locale] ?? {};
}

/**
 * Saves the choice and reloads at once, so every text — including module-level ones — is shown in the new language.
 * The account copy (for e-mails and Telegram) is sent with keepalive and is not waited for: a sleeping API must not hold
 * the switch for a minute.
 */
export function switchLocale(locale: Locale, saveToAccount?: (locale: Locale) => void) {
  document.cookie = `${LOCALE_COOKIE}=${locale}; path=/; max-age=31536000; samesite=lax`;
  try { saveToAccount?.(locale); } catch { /* the interface still switches */ }
  window.location.reload();
}

function fill(text: string, vars?: Record<string, unknown> | unknown[]): string {
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (whole, key: string) => {
    const value = Array.isArray(vars) ? vars[Number(key)] : vars[key];
    return value === undefined ? whole : String(value);
  });
}

/** Text in the given language; {0} or {name} are filled from vars. On the server, call loadDictionary(locale) first. */
export function tl(locale: Locale, text: string, vars?: Record<string, unknown> | unknown[]): string {
  return fill(dictionary(locale)[text] ?? text, vars);
}

export function t(text: string, vars?: Record<string, unknown> | unknown[]): string {
  return tl(current, text, vars);
}

/** For toLocaleDateString and friends. */
export const dateLocale = (): string => LOCALES.find((locale) => locale.key === current)?.intl ?? "ru-RU";
