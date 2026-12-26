import { expect, test, type Page } from '@playwright/test';
import { addDays, addMonths, dayOf, isWorkday, nextWorkday } from '@etner/shared';

/** Logowanie kontem demo z listy na ekranie logowania. */
async function login(page: Page, name: string) {
  await page.goto('/');
  await page.getByRole('button', { name: new RegExp(name) }).click();
  await expect(page.getByRole('heading', { name: 'Harmonogram', level: 1 })).toBeVisible();
}
const fmt = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;

test('leady: nowy lead, kontakt, „Zrób zlecenie” → karta zlecenia z klientem i punktem zakresu, lead Przyjęta', async ({ page }, info) => {
  const phone = info.project.name.startsWith('iPhone');
  const [who, town] = phone ? ['Janina Targosz', 'Jordanów'] : ['Krzysztof Łasak', 'Białka'];
  const tag = `E2E ${info.project.name}`;
  await login(page, 'Tomasz Wrona');
  await page.goto('/#leady');
  await expect(page.getByRole('heading', { name: 'Zaległe kontakty' })).toBeVisible(); // demo: lead z terminem sprzed 2 dni
  await expect(page.getByText('zaległe', { exact: true }).first()).toBeVisible();

  await page.getByRole('button', { name: 'Nowy lead' }).click();
  const form = page.getByRole('dialog', { name: 'Nowy lead' });
  await form.getByLabel('Klient').click();
  await page.getByPlaceholder('Nazwisko, firma, telefon').fill(who);
  await page.getByRole('option', { name: who }).click();
  await form.getByLabel('Temat').fill(`${tag} klimatyzacja`);
  await form.getByLabel('Kategoria').click();
  await page.getByRole('option', { name: 'Klimatyzacja' }).click();
  await form.getByLabel('Opis').fill(`${tag}: dwie jednostki w salonie`);
  await form.getByLabel(/^Wartość/).fill('12 500');
  await form.getByRole('button', { name: 'Zapisz' }).click();
  await expect(form).toBeHidden();
  await expect(page.getByRole('heading', { name: who, level: 2 })).toBeVisible();
  const leadHash = new URL(page.url()).hash;
  expect(leadHash).toMatch(/^#ld\//);
  await expect(page.getByText('12 500,00 zł')).toBeVisible();

  // Kontakt z następnym terminem
  const next = addDays(dayOf(new Date()), 3);
  await page.getByLabel('Notatka z kontaktu').fill(`${tag}: umówiona wizja`);
  await page.getByLabel('Następny kontakt').fill(next);
  await page.getByRole('button', { name: 'Zapisz kontakt' }).click();
  const contact = page.locator('ol > li', { hasText: `${tag}: umówiona wizja` });
  await expect(contact).toBeVisible();
  await expect(contact).not.toContainText('wysyłanie');
  await expect(contact).toContainText(`następny: ${fmt(next)}`);

  // Drugi kontakt z „+1 tydz.”, potem usunięty; kontakty w grupie statusu
  const week = addDays(dayOf(new Date()), 7);
  await page.getByLabel('Notatka z kontaktu').fill(`${tag}: drugi telefon`);
  await page.getByRole('button', { name: '+1 tydz.' }).click();
  await expect(page.getByLabel('Następny kontakt')).toHaveValue(week);
  await page.getByRole('button', { name: 'Zapisz kontakt' }).click();
  const c2 = page.locator('ol > li', { hasText: `${tag}: drugi telefon` });
  await expect(c2).toContainText(`następny: ${fmt(week)}`);
  await expect(c2).not.toContainText('wysyłanie');
  await expect(page.getByRole('list', { name: 'Kontakty: Nowy' }).locator('li')).toHaveCount(2);
  await c2.getByRole('button', { name: /^Usuń kontakt/ }).click();
  await c2.getByRole('button', { name: 'Na pewno usunąć kontakt?' }).click();
  await expect(c2).toHaveCount(0);
  await page.reload();
  await expect(contact).toBeVisible();
  await expect(c2).toHaveCount(0);

  // Zrób zlecenie: formularz zlecenia wypełniony z leada
  await page.getByRole('button', { name: 'Zrób zlecenie' }).click();
  const jf = page.getByRole('dialog', { name: 'Zlecenie z leada' });
  await expect(jf.getByText(who)).toBeVisible();
  await expect(jf.getByLabel('Zakres prac (punkt 1)')).toHaveValue(`${tag}: dwie jednostki w salonie`);
  await expect(jf.getByRole('checkbox', { name: 'Oznacz lead jako Przyjęta' })).toHaveAttribute('aria-checked', 'true');
  await expect(jf.getByLabel('Status')).toHaveText('Zaplanowane'); // „Nowe” i „Do wyceny” nie dla zlecenia z leada
  await jf.getByLabel('Status').click();
  await expect(page.getByRole('option', { name: 'W realizacji' })).toBeVisible();
  await expect(page.getByRole('option', { name: /^(Nowe|Do wyceny)$/ })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(jf).toBeVisible();
  await expect(jf.getByLabel('Kategoria')).toHaveText('Klimatyzacja');
  await jf.getByRole('button', { name: 'Zapisz' }).click();
  await expect(jf).toBeHidden();
  await expect(page).toHaveURL(/#zl\//);
  await expect(page.getByRole('heading', { name: who, level: 2 })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Zakres prac' }).getByText(`${tag}: dwie jednostki w salonie`)).toBeVisible();

  // Lead: Przyjęta i link do zlecenia zamiast „Zrób zlecenie”
  await page.goto(`/${leadHash}`);
  await expect(page.getByLabel('Status leada')).toHaveText('Przyjęta');
  await expect(page.getByRole('link', { name: `Zlecenie: ${who} – ${town}` })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Zrób zlecenie' })).toHaveCount(0);
  await page.reload();
  await expect(page.getByLabel('Status leada')).toHaveText('Przyjęta');
});

test('leady: link z powiadomienia `#ld/<lead>~<wpis>` otwiera lead i podświetla wpis', async ({ page }) => {
  await login(page, 'Tomasz Wrona');
  await page.goto('/#leady');
  await page.getByRole('link', { name: /Instalacja elektryczna w garażu/ }).click(); // demo: wpis dziennika ma ostatni lead (L0006)
  const entry = page.locator('li[id^="e-"]', { hasText: 'Zadzwonić we wtorek' });
  await expect(entry).toBeVisible();
  const [leadId, entryId] = [new URL(page.url()).hash.slice(4), (await entry.getAttribute('id'))!.slice(2)];
  await page.goto('/#harm');
  await page.goto(`/#ld/${leadId}~${entryId}`);
  await expect(entry).toHaveClass(/ring-4/);
  await expect(entry).toBeInViewport();
});

test('pracownik: bez Leady i Zadania w menu, adres #leady i #zad pokazuje „Brak dostępu”', async ({ page }) => {
  await login(page, 'Bartek Gawlik');
  await expect(page.getByRole('link', { name: 'Leady' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Zadania' })).toHaveCount(0);
  await page.goto('/#wiecej');
  await expect(page.getByRole('button', { name: 'Wyloguj' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Leady|Zadania/ })).toHaveCount(0);
  for (const h of ['#leady', '#zad', '#ld/01ABC']) {
    await page.goto(`/${h}`);
    await expect(page.getByRole('heading', { name: 'Brak dostępu', level: 1 })).toBeVisible();
  }
});

test('na jutro: pracownik dodaje i odhacza rzecz swojej ekipy; admin otwiera `#jutro~<id>` innej ekipy', async ({ page, browser }, info) => {
  const tag = `E2E ${info.project.name} wiertła`;
  await login(page, 'Bartek Gawlik');
  await page.goto('/#jutro');
  await expect(page.getByText('ekipa Bartek', { exact: true })).toBeVisible();
  // domyślny dzień jak NaJutro.tsx: do 10:00 dnia roboczego dziś, potem następny roboczy; „dziś, …”/„jutro, …” albo dokładna etykieta dnia
  const t = dayOf(new Date()), next = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Warsaw', hour: '2-digit', hourCycle: 'h23' }).format(new Date())) < 10 && isWorkday(t, []) === 1 ? t : nextWorkday(t);
  const wd = ['niedziela', 'poniedziałek', 'wtorek', 'środa', 'czwartek', 'piątek', 'sobota'][new Date(`${next}T12:00:00Z`).getUTCDay()]!;
  const mon = ['sty', 'lut', 'mar', 'kwi', 'maj', 'cze', 'lip', 'sie', 'wrz', 'paź', 'lis', 'gru'][Number(next.slice(5, 7)) - 1]!;
  const label = `${wd}, ${Number(next.slice(8, 10))} ${mon}`;
  await expect(page.getByText(next === t ? `dziś, ${label}` : next === addDays(t, 1) ? `jutro, ${label}` : label, { exact: true })).toBeVisible();
  await expect(page.getByRole('radiogroup', { name: 'Ekipa' })).toHaveCount(0); // pracownik: tylko swoja ekipa
  await page.getByPlaceholder('Co zabrać? Enter dodaje').fill(tag);
  await page.getByPlaceholder('Co zabrać? Enter dodaje').press('Enter');
  const item = page.locator('li[id^="j-"]', { hasText: tag });
  await expect(item).toContainText('dodał Bartek Gawlik');
  await item.getByRole('checkbox', { name: `Zabrane: ${tag}` }).click();
  await expect(item).toContainText('zabrał Bartek Gawlik');
  await expect(item).toContainText('dodał Bartek Gawlik'); // obie informacje naraz, z czasem
  await expect(item).toContainText(/zabrał Bartek Gawlik · dziś \d{1,2}:\d{2}/);
  await page.reload();
  await expect(page.locator('li[id^="j-"]', { hasText: tag }).getByRole('checkbox')).toHaveAttribute('aria-checked', 'true');

  const ctx = await browser.newContext({ ...info.project.use });
  const a = await ctx.newPage();
  await login(a, 'Tomasz Wrona');
  const list = (await (await a.request.get('/api/checklists')).json()) as { id: string; ekipa: string; tekst: string }[];
  const marek = list.find((r) => r.ekipa === 'ekipa Marek')!;
  await a.goto(`/#jutro~${marek.id}`);
  await expect(a.getByRole('radio', { name: 'ekipa Marek' })).toHaveAttribute('aria-checked', 'true');
  await expect(a.locator(`#j-${marek.id}`)).toHaveAttribute('data-flash', 'true');
  await ctx.close();
});

test('zadania: admin dodaje zadanie, odhacza je; cykliczne wraca z datą „ostatnio”', async ({ page }, info) => {
  const tag = `E2E ${info.project.name} zadanie`;
  await login(page, 'Tomasz Wrona');
  await page.goto('/#zad');
  await page.getByLabel('Nowe zadanie').fill(tag);
  await page.getByLabel('Nowe zadanie').press('Enter');
  const task = page.locator('li, tr', { hasText: tag });
  await expect(task).toBeVisible();
  await expect(task).not.toContainText('wysyłanie');
  await page.reload();
  await expect(task).toBeVisible();
  await task.getByRole('checkbox', { name: `Zrobione: ${tag}` }).click();
  await expect(task).toHaveCount(0); // do zwiniętej sekcji Zrobione
  await page.getByRole('button', { name: /Zrobione/ }).click();
  await expect(task.getByRole('checkbox')).toHaveAttribute('aria-checked', 'true');

  const cyc = page.locator('li, tr', { hasText: 'Kalibracja manometrów' });
  // demo: cykliczne bez cyklu (jak z arkusza) → ostrzeżenie otwiera edycję
  await cyc.getByRole('button', { name: 'Ustaw cykliczność: Kalibracja manometrów' }).click();
  const edit = page.getByRole('dialog', { name: 'Zadanie' });
  await expect(edit.getByText('Ustaw cykliczność: bez cyklu termin się nie zmienia.')).toBeVisible();
  await edit.getByRole('button', { name: 'Anuluj' }).click();
  await cyc.getByRole('checkbox').click();
  await expect(cyc).toContainText(`ostatnio ${fmt(dayOf(new Date()))}`);
  await expect(cyc.getByRole('checkbox')).toHaveAttribute('aria-checked', 'false');
});

test('zadania: cykl „co miesiąc” i klient; po Zrobione termin = dziś + miesiąc, link do klienta', async ({ page }, info) => {
  const tag = `E2E ${info.project.name} cykl`;
  const who = info.project.name.startsWith('iPhone') ? 'Janina Targosz' : 'Krzysztof Łasak';
  await login(page, 'Tomasz Wrona');
  await page.goto('/#zad');
  await page.getByLabel('Nowe zadanie').fill(tag);
  await page.getByLabel('Nowe zadanie').press('Enter');
  const task = page.locator('li, tr', { hasText: tag });
  await expect(task).not.toContainText('wysyłanie');
  await task.getByRole('button', { name: `Edytuj: ${tag}` }).click();
  const form = page.getByRole('dialog', { name: 'Zadanie' });
  await form.getByRole('checkbox', { name: 'Cykliczne' }).click();
  await expect(form.getByRole('combobox', { name: 'Cykliczność' })).toHaveText('co tydzień'); // nie „Bez cyklu”
  await form.getByRole('combobox', { name: 'Cykliczność' }).click();
  await page.getByRole('option', { name: 'co miesiąc' }).click();
  await form.getByLabel('Klient').click();
  await page.getByPlaceholder('Nazwisko, firma').fill(who);
  await page.getByRole('option', { name: who }).click();
  await form.getByRole('button', { name: 'Zapisz' }).click();
  await expect(task).toContainText('co miesiąc');
  await expect(task.getByRole('link', { name: who })).toHaveAttribute('href', /^#kl\//);
  await expect(task).not.toContainText('wysyłanie');
  const zapisane = page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().includes('/api/tasks/')); // odświeżenie w tej samej milisekundzie wyprzedzało zapis w IndexedDB
  await task.getByRole('checkbox', { name: `Zrobione: ${tag}` }).click();
  const day = dayOf(new Date());
  await expect(task).toContainText(`następny ${fmt(addMonths(day, 1))}`);
  await zapisane;
  await page.reload();
  await expect(task).toContainText(`następny ${fmt(addMonths(day, 1))}`);
  await expect(task).toContainText(`ostatnio ${fmt(day)}`);
});

test('użytkownicy: admin tworzy pracownika z wygenerowanym hasłem, ten się loguje; reset hasła wylogowuje starą sesję', async ({ page, browser }, info) => {
  const login = `e2e${info.project.name.startsWith('iPhone') ? 'i' : 'd'}${Date.now() % 100000}`;
  const name = `Testowy ${login}`;
  await page.goto('/');
  await page.getByRole('button', { name: /Tomasz Wrona/ }).click();
  await page.goto('/#uz');
  await page.getByRole('button', { name: 'Nowy użytkownik' }).click();
  const f = page.getByRole('dialog', { name: 'Nowy użytkownik' });
  await f.getByLabel('Imię i nazwisko').fill(name);
  await f.getByLabel('Login').fill(login);
  await f.getByRole('button', { name: 'Generuj' }).click();
  const haslo = await f.getByLabel('Hasło startowe').inputValue();
  expect(haslo).toMatch(/^[a-km-zA-HJ-NP-Z2-9]{12}$/);
  await expect(f.getByRole('checkbox', { name: 'Wiersz w harmonogramie' })).toHaveAttribute('aria-checked', 'true'); // pracownik: domyślnie tak
  await f.getByRole('button', { name: 'Utwórz konto' }).click();
  const shown = page.getByRole('dialog', { name: 'Konto utworzone' });
  await expect(shown.getByTestId('login')).toHaveText(login);
  await expect(shown.getByTestId('haslo')).toHaveText(haslo);
  await shown.getByRole('button', { name: 'Gotowe' }).click();
  const row = page.getByRole('button', { name: new RegExp(`^${name}`) });
  await expect(row).toContainText(`login: ${login}`);
  await expect(row).toContainText('wiersz w harmonogramie');

  // nowy pracownik loguje się w osobnym kontekście
  const ctx = await browser.newContext({ ...info.project.use });
  const w = await ctx.newPage();
  await w.goto('/');
  await w.getByLabel('Login').fill(login);
  await w.getByLabel('Hasło', { exact: true }).fill(haslo);
  await w.getByRole('button', { name: 'Zaloguj się' }).click();
  await expect(w.getByRole('heading', { name: 'Harmonogram', level: 1 })).toBeVisible();

  // admin ustawia nowe hasło: stara sesja pracownika kończy się
  await row.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Ustaw nowe hasło' }).click();
  const r = page.getByRole('dialog', { name: 'Ustaw nowe hasło' });
  await expect(r).toContainText('Wszystkie jego sesje zostaną zakończone');
  await r.getByRole('button', { name: 'Ustaw hasło i wyloguj' }).click();
  await expect(page.getByRole('dialog', { name: 'Nowe hasło ustawione' })).toContainText('Wylogowaliśmy go');
  await expect(w.getByRole('button', { name: 'Zaloguj się ponownie' })).toBeVisible();
  await ctx.close();
});

test('słowniki: admin dodaje rodzaj zlecenia, wartość jest w formularzu zlecenia', async ({ page }, info) => {
  const val = `e2e rodzaj ${info.project.name}`;
  await login(page, 'Tomasz Wrona');
  await page.goto('/#ust');
  const s = page.getByRole('region', { name: 'Słowniki' });
  await s.getByRole('combobox', { name: 'Słownik' }).click();
  await page.getByRole('option', { name: 'Rodzaje zleceń' }).click();
  await s.getByLabel('Nowa wartość').fill(val);
  await s.getByRole('button', { name: 'Dodaj' }).click();
  await s.getByRole('button', { name: 'Zapisz słownik' }).click();
  await expect(page.getByText('Słownik zapisany', { exact: true })).toBeVisible();
  await page.goto('/#zl');
  await page.getByRole('button', { name: 'Nowe zlecenie' }).click();
  await page.getByRole('dialog', { name: 'Nowe zlecenie' }).getByLabel('Rodzaj').click();
  await expect(page.getByRole('option', { name: val })).toBeVisible();
});

test('słowniki: nowy kod nieobecności wymaga wyboru, jak liczą go Płace; „Zrobione” bez zmiany nazwy', async ({ page }, info) => {
  const kod = `opieka ${info.project.name}`;
  await login(page, 'Tomasz Wrona');
  await page.goto('/#ust');
  const s = page.getByRole('region', { name: 'Słowniki' });
  const pick = async (nazwa: string) => { await s.getByRole('combobox', { name: 'Słownik' }).click(); await page.getByRole('option', { name: nazwa }).click(); };
  await pick('Kody nieobecności');
  await expect(s.getByRole('combobox', { name: 'W Płacach: urlop' })).toContainText('Urlop wypoczynkowy');
  await s.getByLabel('Nowa wartość').fill(kod);
  await s.getByRole('button', { name: 'Dodaj' }).click();
  await s.getByRole('button', { name: 'Zapisz słownik' }).click();
  await expect(s.getByRole('alert')).toContainText(`Wybierz, jak Płace mają liczyć kod „${kod}”`);
  if (process.env.SHOTS) await s.screenshot({ path: `${process.env.SHOTS}/kody-${info.project.name.startsWith('iPhone') ? 'tel' : 'pc'}.png` });
  await s.getByRole('combobox', { name: `W Płacach: ${kod}` }).click();
  await page.getByRole('option', { name: 'L4 (chorobowe)' }).click();
  await s.getByRole('button', { name: 'Zapisz słownik' }).click();
  await expect(page.getByText('Słownik zapisany', { exact: true })).toBeVisible();
  await pick('Statusy zadań');
  await expect(s.getByRole('button', { name: 'Usuń: Zrobione' })).toBeDisabled();
  await expect(s.getByRole('button', { name: 'Usuń: W toku' })).toBeEnabled();
});

test('słowniki: usunięcie grupy zadań w użyciu → „Zamień na”, zadanie dostaje nową grupę; licznik P1 w menu', async ({ page }, info) => {
  const phone = info.project.name.startsWith('iPhone');
  const grupa = `e2e grupa ${info.project.name}`;
  const tag = `E2E ${info.project.name} P1`;
  await login(page, 'Tomasz Wrona');
  await page.goto('/#ust');
  const s = page.getByRole('region', { name: 'Słowniki' });
  const pick = async () => { await s.getByRole('combobox', { name: 'Słownik' }).click(); await page.getByRole('option', { name: 'Grupy zadań' }).click(); };
  await pick();
  await s.getByLabel('Nowa wartość').fill(grupa);
  await s.getByRole('button', { name: 'Dodaj' }).click();
  await s.getByRole('button', { name: 'Zapisz słownik' }).click();
  await expect(page.getByText('Słownik zapisany', { exact: true })).toBeVisible();

  await page.goto('/#zad');
  await page.getByLabel('Nowe zadanie').fill(tag);
  await page.getByLabel('Nowe zadanie').press('Enter');
  const task = page.locator('li, tr', { hasText: tag });
  await expect(task).not.toContainText('wysyłanie');
  await task.getByRole('button', { name: `Edytuj: ${tag}` }).click();
  const form = page.getByRole('dialog', { name: 'Zadanie' });
  await form.getByRole('combobox', { name: 'Grupa' }).click();
  await page.getByRole('option', { name: grupa }).click();
  await form.getByRole('combobox', { name: 'Priorytet' }).click();
  await page.getByRole('option', { name: '1 (najważniejsze)' }).click();
  await form.getByRole('button', { name: 'Zapisz' }).click();
  await expect(task).not.toContainText('wysyłanie');
  // licznik P1: menu boczne (komputer) albo kafelek w Więcej (telefon)
  if (phone) await page.goto('/#wiecej');
  await expect(page.getByRole('link', { name: /Zadania.*z priorytetem 1/ })).toBeVisible();

  await page.goto('/#ust');
  await pick();
  await s.getByRole('button', { name: `Usuń: ${grupa}` }).click();
  await s.getByRole('button', { name: 'Zapisz słownik' }).click();
  const d = page.getByRole('dialog', { name: 'Wartość w użyciu' });
  await expect(d).toContainText(`Wartość „${grupa}” jest użyta w 1 miejscu`);
  await d.getByRole('combobox', { name: 'Zamień na' }).click();
  await page.getByRole('option', { name: 'Firma', exact: true }).click();
  await d.getByRole('button', { name: 'Zamień i usuń' }).click();
  await expect(page.getByText('Słownik zapisany', { exact: true }).last()).toBeVisible();
  await expect(s.locator(`input[value="${grupa}"]`)).toHaveCount(0);

  await page.goto('/#zad');
  await task.getByRole('button', { name: `Edytuj: ${tag}` }).click();
  await expect(form.getByRole('combobox', { name: 'Grupa' })).toHaveText('Firma');
  await page.keyboard.press('Escape');
  await task.getByRole('checkbox', { name: `Zrobione: ${tag}` }).click(); // sprzątanie: licznik P1 wraca
});

test('pracownik: bez Użytkowników, `#uz` pokazuje „Brak dostępu”; Ustawienia bez słowników', async ({ page }) => {
  await login(page, 'Bartek Gawlik');
  await page.goto('/#wiecej');
  await expect(page.getByRole('link', { name: /Użytkownicy/ })).toHaveCount(0);
  await page.goto('/#uz');
  await expect(page.getByRole('heading', { name: 'Brak dostępu', level: 1 })).toBeVisible();
  await page.goto('/#ust');
  await expect(page.getByRole('heading', { name: 'Zmień hasło' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Słowniki' })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Do przejrzenia po przeniesieniu' })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Przeniesienie z arkusza' })).toHaveCount(0);
});

test('admin: Ustawienia mają listę „do przejrzenia” po przeniesieniu (w demo pustą)', async ({ page }) => {
  await login(page, 'Tomasz Wrona');
  await page.goto('/#ust');
  await expect(page.getByRole('region', { name: 'Do przejrzenia po przeniesieniu' })).toContainText('Brak pozycji');
  // Wgranie arkusza do niepustej bazy demo: odmowa przed czytaniem pliku, komunikat na karcie (pełna próba i zapis w testach serwera).
  const card = page.getByRole('region', { name: 'Przeniesienie z arkusza' });
  await card.getByTestId('import-file').setInputFiles({ name: 'Firma.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from('PK\x03\x04 to nie arkusz', 'latin1') });
  await expect(card.getByRole('alert')).toContainText('Baza nie jest pusta');
  await expect(card.getByRole('table', { name: 'Raport przeniesienia' })).toHaveCount(0);
});

test('powiadomienia: `#zl/<id>~<wpis>` otwiera zlecenie i podświetla wpis, `#zakupy~<id>` podświetla zakup', async ({ page }, info) => {
  await login(page, 'Tomasz Wrona');
  const jobs = (await (await page.request.get('/api/jobs')).json()) as { id: string }[];
  const job = jobs.at(-1)!;
  const tekst = `E2E ${info.project.name} wpis do podświetlenia`;
  const res = await page.request.post('/api/diary', { data: { owner_type: 'job', owner_id: job.id, tekst } });
  const created = await res.json();
  const entryId = (created.id ?? created.entry?.id) as string;
  await page.goto('/#harm');
  await page.goto(`/#zl/${job.id}~${entryId}`);
  const entry = page.locator(`#e-${entryId}`);
  await expect(entry).toContainText(tekst);
  await expect(entry).toHaveClass(/ring-4/);
  await expect(entry).toBeInViewport();

  const shop = (await (await page.request.get('/api/shopping')).json()) as { id: string }[];
  await page.goto(`/#zakupy~${shop[0]!.id}`);
  await expect(page.locator(`#z-${shop[0]!.id}`)).toHaveClass(/ring-4/);
});

test('listy predefiniowane: admin dodaje pozycję w Ustawieniach, widać ją w Na jutro; odhaczenia znikają po zamknięciu', async ({ page }, info) => {
  const tag = `E2E ${info.project.name} manometry`;
  await login(page, 'Tomasz Wrona');
  await page.goto('/#ust');
  const card = page.getByRole('region', { name: 'Listy predefiniowane' });
  await card.getByLabel('Lista', { exact: true }).click();
  await page.getByRole('option', { name: 'Montaż klimy' }).click();
  await card.getByLabel('Nowa pozycja').fill(tag);
  await card.getByLabel('Nowa pozycja').press('Enter');
  await card.getByRole('button', { name: 'Zapisz listę' }).click();
  await expect(page.getByText('Lista zapisana', { exact: true })).toBeVisible();

  await page.goto('/#jutro');
  await page.getByRole('button', { name: /Montaż klimy/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Montaż klimy' });
  const box = sheet.getByRole('checkbox', { name: tag });
  await expect(box).toHaveAttribute('aria-checked', 'false');
  await box.click();
  await expect(box).toHaveAttribute('aria-checked', 'true');
  await expect(sheet).toContainText(/Odhaczone 1 z \d+/);
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await page.getByRole('button', { name: /Montaż klimy/ }).click();
  await expect(page.getByRole('dialog', { name: 'Montaż klimy' }).getByRole('checkbox', { name: tag })).toHaveAttribute('aria-checked', 'false');
});

test('zdjęcie: pracownik dodaje swoje w Ustawieniach (kadr w telefonie, serwer 256 px)', async ({ page }, info) => {
  test.skip(info.project.name !== 'Desktop 1440', 'jedno konto demo: raz wystarczy');
  await login(page, 'Kamil Zięba');
  await page.goto('/#ust');
  const card = page.getByRole('region', { name: 'Moje zdjęcie' });
  // 1×1 PNG
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  await card.getByTestId('avatar-file').setInputFiles({ name: 'ja.png', mimeType: 'image/png', buffer: png });
  await expect(card.locator('img')).toHaveAttribute('src', /\/api\/users\/.+\/avatar\?k=/);
  await expect(card.getByRole('button', { name: 'Zmień zdjęcie' })).toBeVisible();
  await expect.poll(() => card.locator('img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
});

test('komputer: gęstszy układ (czcionka 14 px), telefon 16 px', async ({ page }, info) => {
  await login(page, 'Tomasz Wrona');
  const fs = await page.evaluate(() => getComputedStyle(document.documentElement).fontSize);
  expect(fs).toBe(info.project.name === 'Desktop 1440' ? '14px' : '16px');
  if (info.project.name === 'Desktop 1440') await page.screenshot({ path: test.info().outputPath('gestosc-1440.png') });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('zlecenia (komputer): otwarte zlecenie spoza zakresu lub branży ma swój zaznaczony wiersz (link, wstecz)', async ({ page }, info) => {
  test.skip(info.project.name.startsWith('iPhone'), 'telefon: lista z sekcjami bez zmian');
  await login(page, 'Tomasz Wrona');
  await page.goto('/#zl');
  const zakres = page.getByRole('radiogroup', { name: 'Zakres' });
  const current = page.getByRole('table', { name: 'Zlecenia' }).locator('a[aria-current="page"]');
  // zlecenie „Na później”, potem inne z „Aktualne”; wstecz wraca do zakresu „Na później”
  await zakres.getByRole('radio', { name: /^Na później/ }).click();
  await page.getByRole('table', { name: 'Zlecenia' }).locator('tbody a').first().click();
  const later = new URL(page.url()).hash;
  await expect(current).toBeVisible();
  await zakres.getByRole('radio', { name: /^Aktualne/ }).click();
  const bukowski = (await page.getByRole('link', { name: /Józef Bukowski/ }).first().getAttribute('href'))!;
  await page.getByRole('link', { name: /Józef Bukowski/ }).first().click();
  await expect(current).toContainText('Józef Bukowski');
  await page.goBack();
  expect(new URL(page.url()).hash).toBe(later);
  await expect(zakres.getByRole('radio', { name: /^Na później/ })).toHaveAttribute('aria-checked', 'true');
  await expect(current).toBeInViewport();
  // filtr branży bez tego zlecenia: link prosto do zlecenia zdejmuje filtr
  await page.getByRole('radiogroup', { name: 'Branża' }).getByRole('radio', { name: 'Elektryka' }).click();
  await expect(page.getByRole('link', { name: /Józef Bukowski/ })).toHaveCount(0);
  await page.goto(`/${bukowski}`);
  await expect(page.getByRole('radiogroup', { name: 'Branża' }).getByRole('radio', { name: 'Wszystkie' })).toHaveAttribute('aria-checked', 'true');
  await expect(current).toContainText('Józef Bukowski');
  await expect(current).toBeInViewport();
});
