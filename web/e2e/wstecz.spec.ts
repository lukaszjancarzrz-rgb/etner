import { expect, test, type Page } from '@playwright/test';

async function login(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: /Tomasz Wrona/ }).click();
  await expect(page.getByRole('heading', { name: 'Harmonogram', level: 1 })).toBeVisible();
}
const menu = (page: Page, name: string) => page.getByRole('navigation', { name: 'Menu' }).getByRole('link', { name: new RegExp(`^${name}`) }).click();
const lists = (page: Page) => page.getByRole('listbox');

test('wstecz: najpierw zamyka listę, potem wraca do poprzedniego widoku, na końcu do poprzedniego ekranu', async ({ page }, info) => {
  const tel = info.project.name.startsWith('iPhone');
  await login(page);
  await menu(page, 'Płace');
  await expect(page).toHaveURL(/#place\/rozliczenie$/);
  if (tel) {
    await page.getByLabel('Widok').click();
    await page.goBack(); // rezygnacja z wyboru widoku
    await expect(lists(page)).toHaveCount(0);
    await expect(page).toHaveURL(/#place\/rozliczenie$/);
    await page.getByLabel('Widok').click();
    await page.getByRole('option', { name: 'Godziny' }).click();
  } else await page.getByRole('radio', { name: 'Godziny' }).click();
  await expect(page).toHaveURL(/#place\/godziny$/);
  await page.getByLabel('Rok').click();
  await expect(lists(page)).toBeVisible();
  await page.goBack();
  await expect(lists(page)).toHaveCount(0);
  await expect(page).toHaveURL(/#place\/godziny$/);
  // ta sama pozycja menu nie dokłada kroku
  await menu(page, 'Płace');
  await expect(page).toHaveURL(/#place\/godziny$/);
  await page.goBack();
  await expect(page).toHaveURL(/#place\/rozliczenie$/);
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Harmonogram', level: 1 })).toBeVisible();
  // powrót z menu: ostatnio używany widok
  await menu(page, 'Płace');
  await expect(page).toHaveURL(/#place\/rozliczenie$/);
});

test('wstecz: zamyka okno i listę w oknie; okno zamknięte przyciskiem nie zostawia pustego kroku', async ({ page }) => {
  await login(page);
  await menu(page, 'Finanse');
  await expect(page).toHaveURL(/#fin\/przychody$/);
  const okno = page.getByRole('dialog', { name: 'Nowy przychód' });
  await page.getByRole('button', { name: 'Przychód', exact: true }).click();
  await okno.getByRole('combobox').first().click();
  await expect(lists(page)).toBeVisible();
  await page.goBack();
  await expect(lists(page)).toHaveCount(0);
  await expect(okno).toBeVisible();
  await page.goBack();
  await expect(okno).toHaveCount(0);
  await expect(page).toHaveURL(/#fin\/przychody$/);
  await page.getByRole('button', { name: 'Przychód', exact: true }).click();
  await okno.getByRole('combobox').first().click();
  await expect(lists(page)).toBeVisible(); // Escape ma zamknąć listę, nie okno
  await page.keyboard.press('Escape');
  await expect(lists(page)).toHaveCount(0);
  await okno.getByRole('button', { name: 'Zamknij' }).click();
  // przejście na inny ekran tuż po zamknięciu okna nie jest cofane; „wstecz” wraca na ekran, nie na puste kroki po oknie
  await expect(okno).toHaveCount(0);
  await page.getByRole('navigation', { name: 'Menu' }).getByRole('link', { name: /^Zlecenia/ }).click();
  await expect(page.getByRole('heading', { name: 'Zlecenia', level: 1 })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/#fin\/przychody$/);
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Harmonogram', level: 1 })).toBeVisible();
});

test('wstecz: przejście tuż po zamknięciu okna (zapis → karta) zostaje', async ({ page }) => {
  await login(page);
  for (const ms of [0, 2, 5, 9]) {
    await menu(page, 'Finanse');
    await page.getByRole('button', { name: 'Przychód', exact: true }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.evaluate(async (t) => {
      document.querySelector<HTMLElement>('[role=dialog] [aria-label=Zamknij]')!.click();
      await new Promise((r) => setTimeout(r, t));
      location.hash = '#zl';
    }, ms);
    await page.waitForTimeout(200);
    await expect(page).toHaveURL(/#zl$/);
    // od razu „wstecz” bez okna: jeden krok = poprzedni ekran
    await page.goBack();
    await expect(page).toHaveURL(/#fin\/przychody$/);
  }
});

test('telefon: drugie stuknięcie w czasie wczytywania ekranu nie rozwija listy', async ({ page }, info) => {
  test.skip(!info.project.name.startsWith('iPhone'), 'lista „Widok” jest tylko na telefonie');
  await page.route(/assets\/Czas-.*\.js/, async (r) => { await new Promise((x) => setTimeout(x, 400)); await r.continue(); });
  await login(page);
  await menu(page, 'Więcej');
  const box = (await page.getByRole('main').getByRole('link', { name: /^Czasomierz/ }).boundingBox())!;
  const [x, y] = [box.x + 100, box.y + box.height / 2];
  await page.touchscreen.tap(x, y);
  const widok = page.getByRole('combobox', { name: 'Widok' });
  await expect(widok).toBeVisible();
  const w = (await widok.boundingBox())!;
  expect(y > w.y && y < w.y + w.height).toBe(true); // lista jest dokładnie pod palcem
  await page.touchscreen.tap(x, y);
  await page.waitForTimeout(300);
  await expect(lists(page)).toHaveCount(0);
  await page.waitForTimeout(800);
  await page.touchscreen.tap(x, y); // zwykłe dotknięcie działa
  await expect(lists(page)).toBeVisible();
});

test('ekran, którego nie da się wczytać: komunikat z „Spróbuj ponownie”, nie biała strona', async ({ page }) => {
  await login(page);
  await page.evaluate(() => sessionStorage.setItem('odswiezone', String(Date.now()))); // samo odświeżenie już było
  await page.route(/assets\/Finanse-.*\.js/, (r) => r.fulfill({ status: 404, body: '' }));
  await menu(page, 'Finanse');
  await expect(page.getByText('Nie udało się wczytać ekranu')).toBeVisible();
  await menu(page, 'Zlecenia'); // reszta aplikacji działa
  await expect(page.getByRole('heading', { name: 'Zlecenia', level: 1 })).toBeVisible();
  await page.unroute(/assets\/Finanse-.*\.js/);
  await menu(page, 'Finanse');
  await page.getByRole('button', { name: 'Spróbuj ponownie' }).click();
  await expect(page.getByRole('region', { name: 'Finanse' })).toBeVisible();
});

test('lista wraca po zamknięciu karty w to samo miejsce, z wpisanym szukaniem', async ({ page }, info) => {
  await page.setViewportSize({ width: info.project.name.startsWith('iPhone') ? 390 : 1440, height: 420 }); // niski ekran: lista z demo na pewno się przewija
  await login(page);
  for (const [hash, karta] of [['#zl', '#zl/'], ['#leady', '#ld/'], ['#kl', '#kl/']] as const) {
    await page.goto(`/${hash}`);
    const wiersz = page.locator(`main a[href^="${karta}"]`).nth(3);
    await wiersz.click({ trial: true }); // dosuwa wiersz zza dolnego menu, zanim zapamiętamy pozycję
    const y = (await wiersz.boundingBox())!.y;
    await wiersz.click();
    await expect(page).toHaveURL(new RegExp(`${karta}[0-9A-Z]{26}$`));
    await page.waitForTimeout(200);
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`${hash}$`));
    await expect.poll(async () => Math.abs((await wiersz.boundingBox())!.y - y), hash).toBeLessThan(3);
  }
  await page.goto('/#leady');
  const szukaj = page.getByRole('searchbox', { name: 'Szukaj leada' });
  const wszystkie = await page.locator('main a[href^="#ld/"]').count();
  await szukaj.fill('klima');
  await expect.poll(() => page.locator('main a[href^="#ld/"]').count()).toBeLessThan(wszystkie);
  await page.locator('main a[href^="#ld/"]').first().click();
  await expect(page).toHaveURL(/#ld\//);
  await page.goBack();
  await expect(szukaj).toHaveValue('klima');
});

test('dwa szybkie przejścia między ekranami na wolnym urządzeniu: zostaje ostatni ekran', async ({ page }) => {
  await login(page);
  await page.goto('/#place/godziny');
  await expect(page.getByLabel('Widok')).toBeVisible(); // ekran wczytany, nie sam nagłówek
  // oba przejścia, zanim przeglądarka zdąży powiadomić o pierwszym
  await page.evaluate(() => { location.hash = '#zl'; location.hash = '#place'; });
  await expect(page).toHaveURL(/#place\/godziny$/);
  await page.waitForTimeout(300);
  await expect(page).toHaveURL(/#place\/godziny$/);
});
