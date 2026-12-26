import { expect, test, type Page } from '@playwright/test';

async function login(page: Page, name: string, heading: string) {
  await page.goto('/');
  await page.getByRole('button', { name: new RegExp(name) }).click();
  await expect(page.getByRole('heading', { name: heading })).toBeVisible();
}

test('czasomierz: pracownik Start/Stop, wpis w „Moje godziny”, admin widzi go w Wpisach', async ({ page, browser }, info) => {
  await login(page, 'Bartek Gawlik', 'Gdzie jedziesz');
  await page.goto('/#czas');
  await expect(page.getByRole('heading', { name: 'Czasomierz', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: /START/ }).click();
  // wybór godziny startu: przyszła godzina zablokowana; „Start od teraz” zaczyna od razu
  await page.getByRole('button', { name: 'Wybierz godzinę startu' }).click();
  await page.getByLabel('Godzina startu (dziś)').fill('23:59');
  await expect(page.getByText('Godzina startu nie może być w przyszłości')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Start od 23:59/ })).toBeDisabled();
  await page.getByRole('button', { name: 'Start od teraz' }).click();
  await expect(page.getByText(/Pracujesz od/)).toBeVisible();
  await page.getByRole('button', { name: /STOP/ }).click();
  await expect(page.getByRole('heading', { name: 'Zakończyć pracę?' })).toBeVisible();
  await page.getByRole('button', { name: 'Zapisz i zakończ' }).click();
  await expect(page.getByText(/Zakończono pracę o \d+:\d\d/).first()).toBeVisible(); // potwierdzenie z serwera
  await expect(page.getByRole('button', { name: /START/ })).toBeVisible();
  // Stop bez zasięgu: licznik staje od razu, informacja „zapisany w telefonie”, po powrocie zasięgu idzie na serwer
  await page.getByRole('button', { name: /START/ }).click();
  await page.getByRole('button', { name: 'Start od teraz' }).click();
  await expect(page.getByText(/Pracujesz od/)).toBeVisible();
  await page.context().setOffline(true);
  await page.getByRole('button', { name: /STOP/ }).click();
  await page.getByRole('button', { name: 'Zapisz i zakończ' }).click();
  await expect(page.getByText(/zapisany w telefonie/)).toBeVisible();
  await expect(page.getByRole('button', { name: /START/ })).toBeVisible();
  await page.context().setOffline(false);
  await expect(page.getByText(/zapisany w telefonie/)).toBeHidden({ timeout: 15_000 });
  await expect(page.getByRole('button', { name: /START/ })).toBeVisible();
  const moje = page.getByLabel('Moje godziny');
  await expect(moje.getByText(/\d+ min|\d+ h/).first()).toBeVisible();
  await expect(moje.getByRole('button').filter({ hasText: /\d+:\d\d – \d+:\d\d/ }).first()).toBeVisible();

  // admin (osobny kontekst): Czasomierz → Wpisy
  const ctx = await browser.newContext({ ...(info.project.use as object), baseURL: info.project.use.baseURL });
  const a = await ctx.newPage();
  await login(a, 'Tomasz Wrona', 'Harmonogram');
  await a.goto('/#czas');
  const phone = info.project.name.startsWith('iPhone');
  await expect(a.getByText(/zakończył dziś/).first()).toBeVisible(); // Teraz: kto dziś skończył, też widać
  if (phone) { await a.getByLabel('Widok').click(); await a.getByRole('option', { name: 'Wpisy' }).click(); }
  else await a.getByRole('radio', { name: 'Wpisy' }).click();
  await expect(a.getByText('Bartek').first()).toBeVisible();
  // ołówek otwiera edycję wpisu
  await a.getByRole('button', { name: /^Edytuj wpis/ }).first().click();
  await expect(a.getByRole('dialog')).toBeVisible();
  await a.keyboard.press('Escape');
  // zakładka zostaje po wyjściu z ekranu i powrocie (np. karta zlecenia → Wróć)
  await a.goto('/#zl');
  await a.goto('/#czas');
  await expect(a.getByRole('button', { name: /^Edytuj wpis/ }).first()).toBeVisible();
  // Sumy: pierwszy wiersz nie jest zasłonięty przyklejonym nagłówkiem (telefon: tabela przewijana w bok)
  if (phone) { await a.getByLabel('Widok').click(); await a.getByRole('option', { name: 'Sumy' }).click(); }
  else await a.getByRole('radio', { name: 'Sumy' }).click();
  const cell = a.getByRole('table', { name: 'Sumy tygodnia' }).locator('tbody tr').first().locator('td').first();
  const box = (await cell.boundingBox())!;
  expect(await a.evaluate(([x, y]) => document.elementFromPoint(x!, y!)?.closest('td,th')?.tagName, [box.x + 5, box.y + box.height / 2])).toBe('TD');
  await ctx.close();
});

test('wpis ręczny: nakładające się godziny widać w formularzu przed zapisem', async ({ page }, info) => {
  await login(page, 'Bartek Gawlik', 'Gdzie jedziesz');
  await page.goto('/#czas');
  const d = new Date(Date.now() - (info.project.name.startsWith('iPhone') ? 1 : 2) * 86_400_000).toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' });
  const okno = page.getByRole('dialog', { name: 'Dodaj wpis ręcznie' });
  const wpisz = async (od: string, doo: string) => {
    await page.getByRole('button', { name: 'Dodaj wpis ręcznie' }).click();
    await okno.getByLabel('Dzień').fill(d);
    await okno.getByLabel('Start').fill(od);
    await okno.getByLabel('Stop').fill(doo);
  };
  await wpisz('04:00', '05:00');
  await okno.getByRole('button', { name: 'Zapisz' }).click();
  await expect(okno).toBeHidden();
  await wpisz('04:30', '05:30');
  await expect(okno.getByRole('alert')).toHaveText('Te godziny nakładają się na wpis 04:00–05:00.');
  await expect(okno.getByRole('button', { name: 'Zapisz' })).toBeDisabled();
  await okno.getByLabel('Start').fill('05:00');
  await expect(okno.getByRole('button', { name: 'Zapisz' })).toBeEnabled();
});
