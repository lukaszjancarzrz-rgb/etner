import { keys } from 'idb-keyval';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { ApiError, bus } from './api.js';
import { createOutbox } from './outbox.js';
import { createStore } from './store.js';
import { B, server, until } from './test-setup.js';

const fast = { backoff: () => 5 };
const stored = async () => (await keys()).filter((k) => String(k).startsWith('ob:')).length;

describe('outbox', () => {
  it('dwa zapisy offline, restart, sieć wraca: serwer dostaje oba po kolei, każdy raz', async () => {
    let online = false;
    const got: string[] = [];
    server.use(http.post(`${B}/api/x`, async ({ request }) => {
      if (!online) return HttpResponse.error();
      const b = (await request.json()) as { opId: string; n: number };
      got.push(`${b.n}:${b.opId}`);
      return HttpResponse.json({ ok: b.n });
    }));
    const o1 = createOutbox({ store: createStore(), ...fast });
    o1.start();
    o1.enqueue({ kind: 't', url: '/api/x', method: 'POST', body: { n: 1 } }).catch(() => {});
    o1.enqueue({ kind: 't', url: '/api/x', method: 'POST', body: { n: 2 } }).catch(() => {});
    await new Promise((r) => setTimeout(r, 40)); // kilka nieudanych prób
    await o1.stop(); // „zamknięcie aplikacji”
    expect(await stored()).toBe(2);

    online = true;
    const o2 = createOutbox({ store: createStore(), ...fast });
    await o2.start();
    await until(() => o2.pending() === 0);
    await new Promise((r) => setTimeout(r, 30));
    expect(got.map((g) => g.split(':')[0])).toEqual(['1', '2']);
    expect(new Set(got.map((g) => g.split(':')[1])).size).toBe(2);
    expect(await stored()).toBe(0);
    await o2.stop();
  });

  it('pliki wysłane przed restartem nie idą drugi raz; zapis dostaje uploads', async () => {
    let online = false;
    let uploads = 0;
    const bodies: any[] = [];
    server.use(
      http.post(`${B}/api/uploads`, () => HttpResponse.json({ uploadId: `u${++uploads}` })),
      http.post(`${B}/api/diary`, async ({ request }) => {
        if (!online) return HttpResponse.error();
        bodies.push(await request.json());
        return HttpResponse.json({ id: 'd1' });
      }),
    );
    const o1 = createOutbox({ store: createStore(), ...fast });
    o1.start();
    o1.enqueue({ kind: 'wpis', url: '/api/diary', method: 'POST', body: { tekst: 'a' }, files: [new Blob(['x'], { type: 'image/jpeg' })] }).catch(() => {});
    await until(() => uploads === 1);
    await new Promise((r) => setTimeout(r, 30));
    await o1.stop();
    online = true;
    const o2 = createOutbox({ store: createStore(), ...fast });
    await o2.start();
    await until(() => o2.pending() === 0);
    expect(uploads).toBe(1);
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toMatchObject({ tekst: 'a', uploads: ['u1'] });
    await o2.stop();
  });

  it('uploadsAs: id plików w polu zapisu (uploadIds – lista, uploadId – pierwszy plik)', async () => {
    let uploads = 0;
    const bodies: any[] = [];
    server.use(
      http.post(`${B}/api/uploads`, () => HttpResponse.json({ uploadId: `u${++uploads}` })),
      http.post(`${B}/api/y`, async ({ request }) => { bodies.push(await request.json()); return HttpResponse.json({ ok: true }); }),
    );
    const o = createOutbox({ store: createStore(), ...fast });
    await o.start();
    const f = () => new Blob(['x'], { type: 'image/jpeg' });
    await o.enqueue({ kind: 't', url: '/api/y', method: 'POST', body: { n: 1 }, files: [f(), f()], uploadsAs: 'uploadIds' });
    await o.enqueue({ kind: 't', url: '/api/y', method: 'POST', body: { n: 2 }, files: [f()], uploadsAs: 'uploadId' });
    expect(bodies[0]).toMatchObject({ n: 1, uploadIds: ['u1', 'u2'] });
    expect(bodies[0].uploads).toBeUndefined();
    expect(bodies[1]).toMatchObject({ n: 2, uploadId: 'u3' });
    await o.stop();
  });

  it('next: POST i PUT na id z odpowiedzi w jednym elemencie; zamknięcie aplikacji po POST nie gubi PUT', async () => {
    let online = true;
    let posts = 0;
    const got: string[] = [];
    server.use(
      http.post(`${B}/api/folders`, async ({ request }) => { posts++; got.push(`POST ${((await request.json()) as { opId: string }).opId}`); return HttpResponse.json({ id: 'f1' }); }),
      http.put(`${B}/api/folders/:id`, async ({ params, request }) => {
        if (!online) return HttpResponse.error();
        const b = (await request.json()) as { opId: string; cyklMies: number };
        got.push(`PUT ${params.id} ${b.cyklMies} ${b.opId}`);
        return HttpResponse.json({ id: params.id, cyklMies: b.cyklMies });
      }),
    );
    online = false; // POST przechodzi, PUT nie: „zamknięcie aplikacji” między nimi
    const o1 = createOutbox({ store: createStore(), ...fast });
    o1.start();
    o1.enqueue({ kind: 't', url: '/api/folders', method: 'POST', body: { siteId: 's', kategoria: 'K' }, next: { url: '/api/folders/:id', method: 'PUT', body: { cyklMies: 6 } } }).catch(() => {});
    await until(() => posts === 1);
    await new Promise((r) => setTimeout(r, 30));
    await o1.stop();
    expect(await stored()).toBe(1);
    online = true;
    const o2 = createOutbox({ store: createStore(), ...fast });
    await o2.start();
    await until(() => o2.pending() === 0);
    expect(posts).toBe(1);
    const op = got[0]!.split(' ')[1]!;
    expect(got[1]).toBe(`PUT f1 6 ${op}-2`);
    // w jednej sesji obietnica kończy się odpowiedzią PUT
    await expect(o2.enqueue({ kind: 't', url: '/api/folders', method: 'POST', body: {}, next: { url: '/api/folders/:id', method: 'PUT', body: { cyklMies: 12 } } })).resolves.toEqual({ id: 'f1', cyklMies: 12 });
    await o2.stop();
  });

  it('401: kolejka wstrzymana, nie skasowana, zdarzenie session-expired; po zalogowaniu wysyła', async () => {
    let ok = false;
    server.use(http.post(`${B}/api/x`, () => (ok ? HttpResponse.json({ done: 1 }) : HttpResponse.json({ error: 'SESJA' }, { status: 401 }))));
    let expired = 0;
    const onExp = () => expired++;
    bus.addEventListener('session-expired', onExp);
    const o = createOutbox({ store: createStore(), ...fast });
    o.start();
    const p = o.enqueue({ kind: 't', url: '/api/x', method: 'POST', body: {} });
    await until(() => expired === 1);
    await new Promise((r) => setTimeout(r, 30));
    expect(o.paused).toBe(true);
    expect(o.pending()).toBe(1);
    expect(await stored()).toBe(1);
    expect(expired).toBe(1); // bez ponawiania w pauzie
    ok = true;
    o.resume();
    await expect(p).resolves.toEqual({ done: 1 });
    expect(o.pending()).toBe(0);
    bus.removeEventListener('session-expired', onExp);
    await o.stop();
  });

  it('422: zapis zdjęty z kolejki, błąd do wywołującego, optimistic cofnięte', async () => {
    server.use(http.patch(`${B}/api/jobs/a`, () => HttpResponse.json({ error: 'Zła nazwa' }, { status: 422 })));
    const store = createStore();
    store.put('jobs', { id: 'a', nazwa: 'Stara' });
    const o = createOutbox({ store, ...fast });
    o.start();
    const p = o.enqueue({
      kind: 'zlecenie', url: '/api/jobs/a', method: 'PATCH', body: { nazwa: 'Nowa' },
      optimistic: (s) => { s.put('jobs', { id: 'a', nazwa: 'Nowa' }); s.put('jobs', { id: 'b', nazwa: 'Dodane' }); },
    });
    expect(store.get('jobs', 'a')?.nazwa).toBe('Nowa');
    const err = await p.catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 422, message: 'Zła nazwa' });
    expect(store.get('jobs', 'a')?.nazwa).toBe('Stara');
    expect(store.get('jobs', 'b')).toBeUndefined();
    expect(o.pending()).toBe(0);
    expect(await stored()).toBe(0);
    await o.stop();
  });

  it('dwie karty offline: żadna nie kasuje zapisu drugiej; potem oba idą po kolei, każdy raz', async () => {
    let online = false;
    const got: number[] = [];
    server.use(http.post(`${B}/api/x`, async ({ request }) => {
      if (!online) return HttpResponse.error();
      got.push(((await request.json()) as { n: number }).n);
      return HttpResponse.json({});
    }));
    const a = createOutbox({ store: createStore(), ...fast });
    const b = createOutbox({ store: createStore(), ...fast });
    await a.start();
    await b.start(); // b wczytał pustą kolejkę, zanim a cokolwiek dodał
    a.enqueue({ kind: 't', url: '/api/x', method: 'POST', body: { n: 1 } }).catch(() => {});
    await new Promise((r) => setTimeout(r, 10));
    b.enqueue({ kind: 't', url: '/api/x', method: 'POST', body: { n: 2 } }).catch(() => {});
    await new Promise((r) => setTimeout(r, 30));
    await a.stop();
    await b.stop();
    expect(await stored()).toBe(2);
    online = true;
    const c = createOutbox({ store: createStore(), ...fast });
    await c.start();
    await until(() => got.length === 2);
    await new Promise((r) => setTimeout(r, 30));
    expect(got).toEqual([1, 2]);
    expect(await stored()).toBe(0);
    await c.stop();
  });

  it('utracona odpowiedź: ponowienie z tym samym opId', async () => {
    const ops: string[] = [];
    server.use(http.post(`${B}/api/x`, async ({ request }) => {
      ops.push(((await request.json()) as { opId: string }).opId);
      return ops.length === 1 ? HttpResponse.error() : HttpResponse.json({ ok: 1 });
    }));
    const o = createOutbox({ store: createStore(), ...fast });
    await o.start();
    await expect(o.enqueue({ kind: 't', url: '/api/x', method: 'POST', body: {} })).resolves.toEqual({ ok: 1 });
    expect(ops).toHaveLength(2);
    expect(ops[1]).toBe(ops[0]);
    await o.stop();
  });

  it('429 i 408 ponawiane, nie odrzucane', async () => {
    let n = 0;
    server.use(http.post(`${B}/api/x`, () => (++n === 1 ? HttpResponse.json({}, { status: 429 }) : n === 2 ? HttpResponse.json({}, { status: 408 }) : HttpResponse.json({ ok: 1 }))));
    const o = createOutbox({ store: createStore(), ...fast });
    await o.start();
    await expect(o.enqueue({ kind: 't', url: '/api/x', method: 'POST', body: {} })).resolves.toEqual({ ok: 1 });
    expect(n).toBe(3);
    await o.stop();
  });

  it('cofnięcie po 4xx nie nadpisuje nowszych danych z serwera', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    server.use(http.patch(`${B}/api/jobs/a`, async () => { await gate; return HttpResponse.json({ error: 'Nie' }, { status: 422 }); }));
    const store = createStore();
    store.put('jobs', { id: 'a', nazwa: 'Stara' });
    store.put('jobs', { id: 'b', nazwa: 'B stara' });
    const o = createOutbox({ store, ...fast });
    await o.start();
    const p = o.enqueue({
      kind: 'zlecenie', url: '/api/jobs/a', method: 'PATCH', body: {},
      optimistic: (s) => { s.put('jobs', { id: 'a', nazwa: 'Moja' }); s.put('jobs', { id: 'b', nazwa: 'B moja' }); },
    }).catch((e) => e);
    // w międzyczasie SSE przynosi nowszą wersję `a` od kogoś innego
    store.apply({ seq: 10, entity: 'jobs', id: 'a', action: 'update', data: { id: 'a', nazwa: 'Z serwera' } });
    release();
    expect(await p).toMatchObject({ status: 422 });
    expect(store.get('jobs', 'a')?.nazwa).toBe('Z serwera');
    expect(store.get('jobs', 'b')?.nazwa).toBe('B stara');
    await o.stop();
  });

  it('wiele plików: najwyżej 3 naraz, postęp done/total, kolejność id w zapisie, po zapisie bez śladu postępu', async () => {
    let active = 0, maxActive = 0, n = 0;
    const bodies: any[] = [];
    const seen: unknown[] = [];
    const onProg = (e: Event) => seen.push((e as CustomEvent).detail);
    bus.addEventListener('outbox-upload', onProg);
    server.use(
      http.post(`${B}/api/uploads`, async ({ request }) => {
        const name = ((await request.formData()).get('file') as File).name;
        active++; maxActive = Math.max(maxActive, active); n++;
        await new Promise((r) => setTimeout(r, 15));
        active--;
        return HttpResponse.json({ uploadId: `u-${name}` });
      }),
      http.post(`${B}/api/diary`, async ({ request }) => { bodies.push(await request.json()); return HttpResponse.json({ id: 'd1' }); }),
    );
    const o = createOutbox({ store: createStore(), ...fast });
    o.start();
    const files = Array.from({ length: 7 }, (_, i) => new File(['x'], `z${i}.jpg`, { type: 'image/jpeg' }));
    await o.enqueue({ kind: 'wpis', url: '/api/diary', method: 'POST', body: { tekst: 'dużo' }, files });
    bus.removeEventListener('outbox-upload', onProg);
    expect(n).toBe(7);
    expect(maxActive).toBe(3);
    expect(bodies[0].uploads).toEqual(files.map((_, i) => `u-plik-${i + 1}.jpg`)); // kolejność jak pliki (nazwa po zapisie w IndexedDB testów: plik-N)
    expect(seen.at(-1)).toBeNull();
    expect(seen).toContainEqual({ done: 7, total: 7 });
    expect((await keys()).filter((k) => String(k).startsWith('obu:'))).toHaveLength(0);
    await o.stop();
  });

  it('jedno złe zdjęcie: wpis idzie z tekstem i resztą zdjęć, złe zostaje na liście „Nie wysłano”', async () => {
    const bodies: any[] = [], msgs: any[] = [];
    server.use(
      http.post(`${B}/api/uploads`, async ({ request }) => {
        const f = (await request.formData()).get('file') as File;
        const t = await f.text(); // sztuczna baza w teście gubi nazwy plików
        return t === 'zle' ? HttpResponse.json({ error: 'Nie udało się odczytać zdjęcia.' }, { status: 415 }) : HttpResponse.json({ uploadId: t });
      }),
      http.post(`${B}/api/diary`, async ({ request }) => { bodies.push(await request.json()); return HttpResponse.json({ id: 'd1' }); }),
    );
    const onFail = (e: Event) => msgs.push((e as CustomEvent).detail);
    bus.addEventListener('outbox-failed', onFail);
    const o = createOutbox({ store: createStore(), ...fast });
    await o.start();
    const plik = (t: string) => new Blob([t], { type: 'image/jpeg' });
    await o.enqueue({ kind: 'dziennik', url: '/api/diary', method: 'POST', body: { tekst: 'a' }, files: [plik('1'), plik('zle'), plik('2')] });
    bus.removeEventListener('outbox-failed', onFail);
    expect(bodies).toEqual([{ tekst: 'a', opId: expect.any(String), uploads: ['1', '2'] }]);
    expect(msgs).toMatchObject([{ title: 'Zapisano bez jednego pliku', message: 'plik-2.jpg: Nie udało się odczytać zdjęcia.' }]);
    expect(o.odrzucone()).toMatchObject([{ kind: 'dziennik', url: '', body: {}, error: 'plik-2.jpg: Nie udało się odczytać zdjęcia.' }]);
    expect(o.odrzucone()[0]!.files).toHaveLength(1);
    await o.stop();
  });

  it('odrzucony po ponownym otwarciu aplikacji zostaje na liście; ponów wysyła całość jeszcze raz, usuń kasuje', async () => {
    let ok = false;
    const bodies: any[] = [];
    let up = 0;
    server.use(
      http.post(`${B}/api/uploads`, () => HttpResponse.json({ uploadId: `u${++up}` })),
      http.post(`${B}/api/diary`, async ({ request }) => { bodies.push(await request.json()); return ok ? HttpResponse.json({ id: 'd1' }) : HttpResponse.json({ error: 'Nie znaleziono zlecenia' }, { status: 404 }); }),
    );
    const o1 = createOutbox({ store: createStore(), ...fast }); // zamknięta aplikacja: zapis tylko w telefonie
    o1.enqueue({ kind: 'dziennik', url: '/api/diary', method: 'POST', body: { tekst: 'ważne' }, files: [new Blob(['x'], { type: 'image/jpeg' })] }).catch(() => {});
    await o1.refresh();
    const o2 = createOutbox({ store: createStore(), ...fast });
    await o2.start();
    await until(() => o2.odrzucone().length === 1 && o2.pending() === 0);
    const [it] = o2.odrzucone();
    expect(it).toMatchObject({ body: { tekst: 'ważne' }, error: 'Nie znaleziono zlecenia' });
    await expect(o2.ponow(it!.opId)).rejects.toThrow('Nie znaleziono zlecenia'); // nadal odrzucony = nadal na liście
    expect(o2.odrzucone()).toHaveLength(1);
    ok = true;
    await o2.ponow(it!.opId);
    expect(o2.odrzucone()).toHaveLength(0);
    expect(bodies.at(-1)).toMatchObject({ tekst: 'ważne', opId: it!.opId, uploads: ['u3'] });
    expect(await stored()).toBe(0);
    await o2.stop();
  });

  it('formularz, który sam oddaje treść (zachowaj = false), i usuwanie nie trafiają na listę; tekst z zachowaj = true trafia', async () => {
    server.use(http.all(`${B}/api/x`, () => HttpResponse.json({ error: 'nie' }, { status: 400 })), http.post(`${B}/api/uploads`, () => HttpResponse.json({ uploadId: 'u' })));
    const o = createOutbox({ store: createStore(), ...fast });
    await o.start();
    const w = { kind: 't', url: '/api/x', body: { tekst: 'a' } };
    await expect(o.enqueue({ ...w, method: 'POST', files: [new Blob(['x'])], zachowaj: () => false })).rejects.toThrow('nie');
    await expect(o.enqueue({ ...w, method: 'POST' })).rejects.toThrow('nie');
    await expect(o.enqueue({ ...w, method: 'DELETE', zachowaj: () => true })).rejects.toThrow('nie');
    expect(o.odrzucone()).toHaveLength(0);
    await expect(o.enqueue({ ...w, method: 'POST', zachowaj: () => true })).rejects.toThrow('nie');
    expect(o.odrzucone()).toHaveLength(1);
    await o.odrzuc(o.odrzucone()[0]!.opId);
    expect(o.odrzucone()).toHaveLength(0);
    await o.stop();
  });
});
