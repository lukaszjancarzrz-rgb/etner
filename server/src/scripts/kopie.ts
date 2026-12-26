import { CopyObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { and, eq, gt, isNotNull } from 'drizzle-orm';
import type { AppDeps } from '../app.js';
import type { Db } from '../core/db.js';
import { logError } from '../core/errors.js';
import type { CronDef } from '../core/registry.js';
import { settings, users } from '../core/schema-base.js';
import { attachments } from '../modules/dziennik/schema.js';
import { kopiaBazy, magazynR2 } from './kopia-bazy.js';
import { dayOf, godzinaPl } from '@etner/shared';
import { notify } from '../core/notify.js';
import * as uzytkownicy from '../modules/uzytkownicy/service.js';

type Env = Record<string, string | undefined>;

function stamp(db: Db, key: string, at = new Date().toISOString()) {
  db.insert(settings).values({ key, value: at, updatedAt: at }).onConflictDoUpdate({ target: settings.key, set: { value: at, updatedAt: at } }).run();
}
const stamped = (db: Db, key: string) => db.select().from(settings).where(eq(settings.key, key)).get()?.value ?? '';

/** Klucze (oryginał, podgląd, miniatura) załączników utworzonych po `since` (ISO) i zdjęcia osób zmienionych po `avatarSince`. */
export function keysToCopy(db: Db, since: string, avatarSince = since): string[] {
  const rows = db.select().from(attachments).where(gt(attachments.createdAt, since)).all();
  const avatars = db.select({ k: users.avatarKey }).from(users).where(and(gt(users.updatedAt, avatarSince), isNotNull(users.avatarKey))).all();
  return [...rows.flatMap((r) => [r.keyOrig, r.keyView, r.keyThumb]), ...avatars.map((a) => a.k)].filter((k): k is string => !!k);
}

/**
 * Kopiuje nowe klucze; ustawia `kopia_zdjec_at` i `kopia_avatarow_at` dopiero po sukcesie całości (błąd = ponowienie następnej nocy).
 * Zdjęcia osób mają własny kursor (pusty = wszystkie), bo doszły do kopii później niż załączniki.
 */
export async function copyPhotos(db: Db, copy: (key: string) => Promise<void>, since: string, avatarSince = stamped(db, 'kopia_avatarow_at')): Promise<number> {
  const started = new Date().toISOString();
  const keys = keysToCopy(db, since, avatarSince);
  for (const k of keys) {
    try { await copy(k); } catch (e) {
      // brak pliku źródłowego nie może blokować kopii na zawsze; inne błędy przerywają (kursor stoi)
      if ((e as { name?: string })?.name !== 'NoSuchKey') throw e;
      logError(db, 'kopia-zdjec', new Error(`Brak pliku źródłowego: ${k}`));
    }
  }
  stamp(db, 'kopia_zdjec_at', started);
  stamp(db, 'kopia_avatarow_at', started);
  return keys.length;
}

const ALARM_H = 36; // jedna nieudana noc jeszcze nie alarmuje: następnej kopia robi się sama

/** Kopie starsze niż 36 h (albo których nie ma): „baza: ostatnia 24.12 o 3:45”. Zdjęcia tylko, gdy kopia jest ustawiona albo już kiedyś działała. */
export function zalegleKopie(db: Db, now: Date, zdjeciaUstawione: boolean): string[] {
  const opis = (co: string, at: string) => (at && now.getTime() - Date.parse(at) < ALARM_H * 3_600_000 ? []
    : [at ? `${co}: ostatnia ${dayOf(at).slice(5).split('-').reverse().join('.')} o ${godzinaPl(at)}` : `${co}: jeszcze żadnej`]);
  const zdjecia = stamped(db, 'kopia_zdjec_at');
  return [...opis('Baza', stamped(db, 'kopia_bazy_at')), ...(zdjeciaUstawione || zdjecia ? opis('Zdjęcia', zdjecia) : [])];
}

/** Zadania nocne: kopia zdjęć 03:00, pełna kopia bazy 03:45 (brak konfiguracji = pominięcie z komunikatem); rano powiadomienie do adminów, gdy kopie stoją. */
export function kopieCrons(env: Env): CronDef[] {
  return [
    {
      name: 'kopia-zdjec', schedule: '0 3 * * *',
      async run(deps: AppDeps) {
        const { R2_BUCKET: from, R2_BACKUP_BUCKET: to, R2_ENDPOINT: endpoint, R2_KEY: accessKeyId, R2_SECRET: secretAccessKey } = env;
        if (!from || !to || !endpoint || !accessKeyId || !secretAccessKey) {
          console.warn('Kopia zdjęć pominięta: brak R2_BUCKET / R2_BACKUP_BUCKET / R2_ENDPOINT / R2_KEY / R2_SECRET.');
          return;
        }
        const s3 = new S3Client({ region: 'auto', endpoint, credentials: { accessKeyId, secretAccessKey } });
        await copyPhotos(deps.db, async (key) => {
          await s3.send(new CopyObjectCommand({ Bucket: to, CopySource: `${from}/${key}`, Key: `files/${key}` }));
        }, stamped(deps.db, 'kopia_zdjec_at'));
      },
    },
    {
      name: 'kopia-bazy', schedule: '45 3 * * *',
      async run(deps: AppDeps) {
        const m = magazynR2(env);
        if (!m) throw new Error('Kopia bazy pominięta: brak R2_BUCKET (albo R2_BACKUP_BUCKET), R2_ENDPOINT, R2_KEY, R2_SECRET.');
        await kopiaBazy(deps.db, m, dayOf((deps.now ?? (() => new Date()))()));
      },
    },
    {
      name: 'kopie-alarm', schedule: 'rano',
      async run(deps: AppDeps) {
        const zalegle = zalegleKopie(deps.db, (deps.now ?? (() => new Date()))(), !!env.R2_BACKUP_BUCKET);
        if (zalegle.length) await notify(deps, uzytkownicy.admins(deps.db), { title: '⚠️ Kopia zapasowa się nie robi', body: `${zalegle.join(', ')}. Szczegóły: Ustawienia → Stan kopii i Log błędów.`, url: '#ust', tag: 'kopie-alarm' });
      },
    },
  ];
}
