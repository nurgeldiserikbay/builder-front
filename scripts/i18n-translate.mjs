// Fills the interface dictionaries (src/i18n/<locale>.json) with AI translations of every text that has none yet.
// The source is the Russian original with its English translation beside it, so the model sees both.
//
//   GEMINI_API_KEY=… npm run i18n:translate            — every language
//   GEMINI_API_KEY=… npm run i18n:translate -- kk es   — only these
//
// Safe to stop and run again: the file is saved after every batch and only missing texts are sent. A translation that
// loses a {placeholder} is dropped, so that text keeps falling back to English (Kazakh: Russian) and is asked again next run.
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const dir = path.join(root, 'src/i18n');
const LANGUAGES = {
  kk: 'Kazakh (Cyrillic script, as used in Kazakhstan)',
  zh: 'Simplified Chinese',
  hi: 'Hindi',
  es: 'Spanish',
  fr: 'French',
  ar: 'Modern Standard Arabic',
  bn: 'Bengali',
  pt: 'Portuguese (Brazil)',
  ur: 'Urdu',
};
const key = process.env.GEMINI_API_KEY;
const model = process.env.GEMINI_MODEL || 'gemini-3.6-flash';
const BATCH = Number(process.env.I18N_BATCH || 120);
if (!key) { console.error('Set GEMINI_API_KEY.'); process.exit(1); }

const en = JSON.parse(fs.readFileSync(path.join(dir, 'en.json'), 'utf8'));
const wanted = process.argv.slice(2).filter((code) => code in LANGUAGES);
/** The quota ran out (per day, or retries did not help): stop calmly, everything translated so far is already saved. */
class QuotaExhausted extends Error {}
const placeholders = (text) => [...text.matchAll(/\{\w+\}/g)].map((match) => match[0]).sort().join(' ');

async function translate(language, items) {
  const prompt = [
    `Translate the user-interface texts of BuildPath, a web app that guides non-technical people from a business idea to a finished website or app, into ${language}.`,
    'Each item has an id, the Russian original (ru) and its English translation (en). Translate the meaning for the interface: short, clear, natural, polite, the way a well-localized product would say it.',
    'Keep every {placeholder} exactly as written, keep markdown, line breaks, emoji, numbers, URLs and product names (BuildPath, Telegram, GitHub, Render…) unchanged.',
    'Answer with a JSON object only: { "<id>": "<translation>", … } with one entry per item.',
    JSON.stringify(items.map(([source], index) => ({ id: String(index), ru: source, en: en[source] }))),
  ].join('\n\n');
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0.2 } }),
    });
    if (response.ok) {
      const payload = await response.json();
      const text = payload.candidates?.[0]?.content?.parts?.map((part) => part.text ?? '').join('') ?? '';
      try { return JSON.parse(text); } catch { if (attempt >= 4) return {}; }
    } else {
      const body = await response.text();
      if (response.status === 429) {
        // Gemini says how long to wait (RetryInfo) and which limit was hit (QuotaFailure). A per-day limit will not clear by waiting.
        let details = [];
        try { details = JSON.parse(body).error?.details ?? []; } catch { /* plain text */ }
        const violations = details.flatMap((detail) => detail.violations ?? []);
        const perDay = violations.some((violation) => /PerDay/i.test(violation.quotaId ?? ''));
        const delay = Number.parseFloat(details.find((detail) => detail.retryDelay)?.retryDelay ?? '') || 0;
        if (perDay || attempt >= 6) {
          const limits = violations.map((violation) => `${violation.quotaId} (${violation.quotaMetric}, limit ${violation.quotaValue ?? '?'})`).join('; ');
          throw new QuotaExhausted(`Gemini quota exhausted for ${model}: ${limits || body.slice(0, 1500)}`);
        }
        await new Promise((resolve) => setTimeout(resolve, Math.max(delay * 1000, 2000 * 2 ** attempt)));
        continue;
      }
      if (attempt >= 6 || ![500, 502, 503, 504].includes(response.status)) throw new Error(`Gemini ${response.status}: ${body.slice(0, 1500)}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 2000 * 2 ** attempt));
  }
}

async function run() {
for (const [code, language] of Object.entries(LANGUAGES)) {
  if (wanted.length && !wanted.includes(code)) continue;
  const file = path.join(dir, `${code}.json`);
  const texts = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  const missing = Object.entries(en).filter(([source]) => !(source in texts));
  console.log(`${code}: ${missing.length} to translate`);
  for (let start = 0; start < missing.length; start += BATCH) {
    const batch = missing.slice(start, start + BATCH);
    const answer = await translate(language, batch);
    batch.forEach(([source], index) => {
      const value = answer[String(index)];
      if (typeof value === 'string' && value.trim() && placeholders(value) === placeholders(source)) texts[source] = value;
    });
    // Keys in the order of the English dictionary, so diffs stay readable.
    const ordered = Object.fromEntries(Object.keys(en).filter((source) => source in texts).map((source) => [source, texts[source]]));
    fs.writeFileSync(file, `${JSON.stringify(ordered, null, 2)}\n`);
    console.log(`  ${code}: ${Math.min(start + BATCH, missing.length)}/${missing.length}`);
  }
}
}

try {
  await run();
} catch (error) {
  if (!(error instanceof QuotaExhausted)) throw error;
  console.log(`\n${error.message}`);
  console.log('Stopped: what is translated is saved. Run again when the quota resets, or choose another model (GEMINI_MODEL), or enable billing for the key.');
}
