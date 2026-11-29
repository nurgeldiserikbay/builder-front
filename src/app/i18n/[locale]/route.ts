// The chosen language's dictionary as a tiny script: window.__BP_I18N = { locale, texts }. The root layout loads it before
// any app code (beforeInteractive), so only one language reaches the browser and t() works from the first line of code.
import { parseLocale } from '@/lib/i18n';
import { dictionaryVersion, loadDictionary } from '@/lib/request-locale';

export async function GET(request: Request, { params }: { params: Promise<{ locale: string }> }): Promise<Response> {
  const locale = parseLocale((await params).locale);
  if (!locale) return new Response('Not found', { status: 404 });
  const texts = await loadDictionary(locale);
  // «<» is escaped so no text can close the script; the payload is JSON, which is valid JavaScript.
  const body = `window.__BP_I18N=${JSON.stringify({ locale, texts }).replace(/</g, '\\u003c')};`;
  const versioned = new URL(request.url).searchParams.get('v') === (await dictionaryVersion(locale));
  return new Response(body, {
    headers: {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': versioned ? 'public, max-age=31536000, immutable' : 'no-cache',
    },
  });
}
