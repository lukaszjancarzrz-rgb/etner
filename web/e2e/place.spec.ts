import { expect, test, type Page } from '@playwright/test';
import { addDays, dayOf, isWorkday, mondayOf } from '@etner/shared';

async function login(page: Page, name: string) {
  await page.goto('/');
  await page.getByRole('button', { name: new RegExp(name) }).click();
  await expect(page.getByRole('heading', { name: 'Harmonogram', level: 1 })).toBeVisible();
}

test('płace: godziny wpisane w tabeli i zaliczka liczą „do wypłaty” w rozliczeniu miesiąca', async ({ page }, info) => {
  // osobny rok na projekt (wspólna baza demo)
  const rok = info.project.name.startsWith('iPhone') ? '2031' : '2032';
  await login(page, 'Tomasz Wrona');
  const people = (await (await page.request.get('/api/schedule-people')).json()) as { id: string; nazwa: string }[];
  const os = people[0]!;
  const ok = async (r: Promise<{ ok(): boolean; text(): Promise<string> }>) => { const x = await r; expect(x.ok(), await x.text()).toBeTruthy(); };
  await ok(page.request.put(`/api/payroll/people/${os.id}`, { data: { forma: 'brak', umowaOd: null, umowaDo: null, bruttoGr: null, kosztRecznyGr: null, kupGr: null, urlopDni: 0, etat: null, staz10: false, uwagi: '' } }));
  await ok(page.request.post('/api/payroll/rates', { data: { personId: os.id, odMiesiaca: `${rok}-01`, stawkaGr: 3000 } }));
  await ok(page.request.post('/api/payroll/entries', { data: { personId: os.id, miesiac: `${rok}-03`, dzien: null, rodzaj: 'zaliczka', kwotaGr: 100_000, opis: 'E2E' } }));

  await page.goto('/#place');
  const widok = async (nazwa: string) => {
    if (info.project.name.startsWith('iPhone')) { await page.getByLabel('Widok').click(); await page.getByRole('option', { name: nazwa }).click(); }
    else await page.getByRole('radio', { name: nazwa }).click();
  };
  const wybierz = async (label: string, opcja: string) => { await page.getByLabel(label, { exact: true }).click(); await page.getByRole('option', { name: opcja, exact: true }).click(); };
  await widok('Godziny');
  await wybierz('Rok', rok);
  if (info.project.name.startsWith('iPhone')) await wybierz('Miesiąc', 'Marzec'); // telefon: jeden miesiąc naraz
  const pole = page.getByLabel(new RegExp(`^Godziny ${os.nazwa}, Mar\\w* ${rok}$`));
  const tel = info.project.name.startsWith('iPhone');
  const klik = (name: string) => page.getByRole('button', { name, exact: true }).last().click();
  await pole.fill('100');
  await klik('Zapisz');
  // bez „Zapisz” nic się nie zmienia, „Anuluj” wraca do zapisanej wartości
  await pole.fill('7');
  await pole.press('Tab');
  await expect(page.getByText(tel ? 'Niezapisane · było: 100' : 'Niezapisane zmiany: 1')).toBeVisible();
  await klik('Anuluj');
  await expect(pole).toHaveValue('100');
  // pomyłka zapisana: „Cofnij” przywraca poprzednie godziny
  await pole.fill('10');
  await klik('Zapisz');
  await expect(page.getByText(`${os.nazwa}, marzec ${rok}: 100 → 10`, { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Zapisz', exact: true })).toHaveCount(0);
  await klik('Cofnij');
  await expect(pole).toHaveValue('100');
  if (tel) {
    // przywrócenie wcześniejszej wartości z historii
    await page.getByRole('button', { name: `Poprzednie godziny: ${os.nazwa}` }).click();
    await page.getByRole('button', { name: `Wstaw poprzednie godziny 10: ${os.nazwa}` }).click();
    await expect(pole).toHaveValue('10');
    await klik('Anuluj');
  }
  await widok('Rozliczenie miesiąca');
  await wybierz('Miesiąc', 'Marzec');
  // 100 h × 30 zł − 1000 zł zaliczki
  await expect(page.getByLabel('Płace').getByText(/2\s000,00/).first()).toBeVisible();
});

test('płace: w Urlopach widać terminy – zaplanowany urlop z harmonogramu', async ({ page }, info) => {
  // dane demo: Kamil ma urlop w poniedziałek i wtorek przyszłego tygodnia (dni wolne pominięte)
  const pon = addDays(mondayOf(dayOf(new Date())), 7);
  const dzien = [pon, addDays(pon, 1)].find((d) => isWorkday(d, []) === 1)!;
  await login(page, 'Tomasz Wrona');
  await page.goto('/#place');
  if (info.project.name.startsWith('iPhone')) { await page.getByLabel('Widok').click(); await page.getByRole('option', { name: 'Urlopy' }).click(); }
  else await page.getByRole('radio', { name: 'Urlopy' }).click();
  await expect(page).toHaveURL(/#place\/urlopy$/);
  await page.getByLabel('Rok', { exact: true }).click();
  await page.getByRole('option', { name: dzien.slice(0, 4), exact: true }).click();
  const terminy = page.getByRole('list', { name: /^Terminy urlopów: Kamil/ });
  await expect(terminy.getByRole('listitem').filter({ hasText: 'zaplanowany' }).first()).toContainText(new RegExp(`^${Number(dzien.slice(8))}[ –]`));
});
