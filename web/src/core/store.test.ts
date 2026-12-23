import { entries } from 'idb-keyval';
import { expect, it } from 'vitest';
import { createStore } from './store.js';
import './test-setup.js';

it('kursor `last` w IndexedDB nigdy nie wyprzedza zapisanych rekordów (odświeżenie w trakcie zapisu)', async () => {
  const s = createStore();
  await s.clear();
  s.apply({ seq: 1, entity: 'job_scope_items', id: 'p1', action: 'create', data: {} });
  await Promise.resolve(); // zapis pierwszej zmiany ruszył
  s.apply({ seq: 2, entity: 'attachments', id: 'z1', action: 'create', data: {} });
  let done = false;
  void s.flush().then(() => { done = true; });
  while (!done) {
    const m = new Map(await entries()); // stan, który zobaczyłaby aplikacja po odświeżeniu w tej chwili
    if (m.get('last') === 2) expect(m.get('e:attachments')).toMatchObject([{ id: 'z1' }]);
  }
  expect(new Map(await entries()).get('last')).toBe(2);
});
