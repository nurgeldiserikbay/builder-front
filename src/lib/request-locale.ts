import { cookies, headers } from 'next/headers';
import { LOCALE_COOKIE, localeFromAcceptLanguage, parseLocale, type Locale } from './i18n';

type Dictionary = Record<string, string>;

/** A language's merged dictionary: its own texts over the English fallback (Kazakh falls back to Russian). Server only;
 *  kept for the life of the process, shared by server components and the server render of client components. */
export async function loadDictionary(locale: Locale): Promise<Dictionary> {
  const store = (globalThis.__BP_I18N_SERVER ??= {});
  const cached = store[locale];
  if (cached) return cached;
  const own = async (key: Locale): Promise<Dictionary> => {
    if (key === 'ru') return {};
    try { return (await import(`../i18n/${key}.json`)).default as Dictionary; } catch { return {}; }
  };
  const fallback = locale === 'ru' || locale === 'kk' || locale === 'en' ? {} : await own('en');
  const merged = { ...fallback, ...(await own(locale)) };
  store[locale] = merged;
  return merged;
}

/** The chosen language, or the browser's for a first visit, with its dictionary loaded for tl(). Server only. */
export async function requestLocale(): Promise<Locale> {
  const saved = parseLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  const locale = saved ?? localeFromAcceptLanguage((await headers()).get('accept-language'));
  await loadDictionary(locale);
  return locale;
}

const versions = new Map<Locale, string>();
/** A short content hash of a language's dictionary, so its script can be cached forever and still change on deploy. */
export async function dictionaryVersion(locale: Locale): Promise<string> {
  const known = versions.get(locale);
  if (known) return known;
  const text = JSON.stringify(await loadDictionary(locale));
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
  const version = (hash >>> 0).toString(36);
  versions.set(locale, version);
  return version;
}
