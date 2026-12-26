import { getConnInfo } from '@hono/node-server/conninfo';
import type { Context } from 'hono';

/**
 * Adres klienta: nagłówek Cloudflare przed Render (nadpisywany przez Cloudflare), inaczej ostatni wpis X-Forwarded-For
 * (dopisany przez proxy; wcześniejsze podaje sam klient), inaczej gniazdo. Bez Cloudflare podrobiony nagłówek
 * pozwala tylko obejść limit na adres (tokeny i tak nie do zgadnięcia, logowanie ma też limit na login), nie zablokować innych.
 */
export function clientIp(c: Context): string {
  const fwd = c.req.header('cf-connecting-ip')?.trim() || c.req.header('x-forwarded-for')?.split(',').pop()?.trim();
  if (fwd) return fwd;
  try { return getConnInfo(c).remote.address ?? '?'; } catch { return '?'; }
}
