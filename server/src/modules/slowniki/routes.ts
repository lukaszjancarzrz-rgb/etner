import { dictPutSchema, dictRodzajSchema, RODZAJE_KODU, STALE_WARTOSCI, type RodzajKodu } from '@etner/shared';
import type { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { AppDeps } from '../../app.js';
import { requireAdmin, requireUser } from '../../core/auth.js';
import { runOp } from '../../core/ops.js';
import { dictRefs as harmonogram } from '../harmonogram/service.js';
import { dictRefs as leady } from '../leady/service.js';
import { dictRefs as naJutro, templateDictRefs as listy } from '../na-jutro/service.js';
import { dictRefs as samochody } from '../samochody/service.js';
import { dictRefs as zadania } from '../zadania/service.js';
import { dictRefs as zakupy } from '../zakupy/service.js';
import { dictRefs as zlecenia } from '../zlecenia/service.js';
import { dictRefs as uzytkownicy } from '../uzytkownicy/service.js';
import { dictRefs as paszport } from '../paszport/service.js';
import { dictRefs as finanse } from '../finanse/service.js';
import { czynnosciRefs, dictKey, listAll, replace, ValueInUseError } from './service.js';

// Moduły, których rekordy przechowują wartości słowników (zmiana nazwy idzie do nich, usunięcie używanej jest blokowane).
const refs = [zlecenia, leady, uzytkownicy, naJutro, listy, harmonogram, zadania, zakupy, samochody, paszport, finanse, czynnosciRefs];
const STATUSY = new Set(['status_zlecenia', 'status_leada', 'status_zadania', 'status_zakupu']);

export function routes(app: Hono, { db }: AppDeps): void {
  app.get('/api/dict', requireUser(db), (c) => c.json(listAll(db)));

  app.put('/api/dict/:rodzaj', requireAdmin(db), async (c) => {
    const rodzaj = dictRodzajSchema.safeParse(c.req.param('rodzaj'));
    const body = dictPutSchema.safeParse(await c.req.json().catch(() => null));
    if (!rodzaj.success) throw new HTTPException(400, { message: 'Nieznany rodzaj słownika' });
    // właściciel 2026-11-11: statusy zleceń stałe (automat harmonogramu rozpoznaje je po nazwie)
    if (rodzaj.data === 'status_zlecenia') throw new HTTPException(403, { message: 'Statusów zleceń nie można zmieniać' });
    if (!body.success) throw new HTTPException(400, { message: body.error.issues[0]?.message ?? 'Błędne dane' });
    const values = body.data.items.map((i) => i.wartosc);
    if (new Set(body.data.items.map(dictKey(rodzaj.data))).size !== values.length) {
      throw new HTTPException(400, { message: rodzaj.data === 'czynnosc_serwisowa' ? 'Czynności w jednej kategorii muszą być różne' : 'Wartości w słowniku muszą być różne' });
    }
    if (STATUSY.has(rodzaj.data) && !values.length) throw new HTTPException(400, { message: 'Słownik statusów nie może być pusty' });
    // pierwszy = do kupienia, ostatni = kupione
    if (rodzaj.data === 'status_zakupu' && values.length !== 2) throw new HTTPException(400, { message: 'Statusy zakupów: dokładnie dwie wartości (do kupienia, kupione)' });
    // „Zrobione” i „Kupione” aplikacja rozpoznaje po nazwie; pierwsza wartość to status nowego zadania / zakupu
    const stala = STALE_WARTOSCI[rodzaj.data];
    if (stala && values.lastIndexOf(stala) < 1) throw new HTTPException(400, { message: `Wartości „${stala}” nie można zmienić, usunąć ani dać na początek listy` });
    if (rodzaj.data === 'kod_nieobecnosci' && body.data.items.some((i) => i.kategoria && !RODZAJE_KODU.includes(i.kategoria as RodzajKodu))) throw new HTTPException(400, { message: 'Nieznany rodzaj kodu' });
    if (rodzaj.data === 'czynnosc_serwisowa') {
      const kat = new Set(listAll(db).filter((d) => d.rodzaj === 'kategoria').map((d) => d.wartosc));
      if (body.data.items.some((i) => i.kategoria && !kat.has(i.kategoria))) throw new HTTPException(400, { message: 'Nieznana kategoria czynności' });
    }
    const user = c.get('user');
    try {
      return c.json(runOp(db, body.data.opId, user.id, () => replace(db, user.id, rodzaj.data, body.data.items, refs, body.data.zamien)).result);
    } catch (e) {
      if (e instanceof ValueInUseError) return c.json({ error: 'WARTOSC_W_UZYCIU', value: e.value, count: e.count }, 409);
      throw e;
    }
  });
}
