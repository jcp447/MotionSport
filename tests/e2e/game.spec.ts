import { offlineOrigin } from "./offlineOrigin";
import { expect, test } from "@playwright/test";

test("responsive catalog, controls, real bowling physics and pause", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("./");
  await expect(page.getByRole("heading", { name: /Elige tu deporte/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
  await page.getByRole("button", { name: "Precisión", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Tenis", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Bolos", exact: true }).click();
  await page.getByRole("button", { name: "Entrenamiento" }).click();
  await page.getByRole("button", { name: "Comenzar partida" }).click();
  await expect(page.getByRole("heading", { name: "Bolos" })).toBeVisible();
  const roll = page.getByRole("button", { name: "Lanzar", exact: true });
  await expect(roll).toBeVisible();
  await page.getByRole("button", { name: "Diagnóstico" }).click();
  await expect(page.locator(".game-diagnostics")).toContainText(/[1-9]\d* FPS/);
  await info.attach("frame-rate-cloud", {
    body: await page.locator(".game-diagnostics").innerText(),
    contentType: "text/plain",
  });
  const card = page.getByTestId("bowling-scoreboard");
  const recorded = card.locator("tbody tr").first().locator(".bowl-balls").first();
  await expect(card).toBeVisible();
  await expect(recorded).toHaveText("");
  await roll.click();
  await expect(card).toHaveAttribute("data-hidden", "true");
  await expect(card).toHaveAttribute("data-hidden", "false", { timeout: 20_000 });
  await expect(recorded).toHaveText(/[0-9X–]/);
  await page.getByRole("button", { name: "Pausar" }).click();
  await page.getByRole("button", { name: "Reanudar" }).click();
  expect(errors).toEqual([]);
});

test("language and offline cold-load of a sport", async ({ page }) => {
  const origin = await offlineOrigin();
  try {
    await page.goto(origin.url);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await page.getByRole("button", { name: "Cambiar idioma a inglés" }).click();
    origin.cut();
    await page.goto(origin.url + "?offline=1");
    await page.getByRole("button", { name: "Tennis", exact: true }).click();
    await page.getByRole("button", { name: "Start match" }).click();
    await page.getByRole("button", { name: "Serve", exact: true }).click();
    await expect(page.locator(".game-status")).toBeVisible();
  } finally {
    await origin.close();
  }
});

test('catalog availability and immersive fallback',async({page})=>{
  await page.goto('./')
  await expect(page.locator('.sport-card:enabled h3')).toHaveText(['Baile','Tenis','Bolos','Béisbol','Voleibol','Boxeo','Espadas','Golf','Ping-pong'])
  await expect(page.locator('.sport-card:disabled .coming')).toHaveCount(1)
  await expect(page.getByRole('button',{name:'Vincular mando'})).toHaveCount(0)
  await expect(page.locator('.device-choice button')).toHaveCount(2)
  await page.getByRole('button',{name:'Tenis',exact:true}).click()
  await page.getByRole('button',{name:'Comenzar partida'}).click()
  for (const fallback of [false,true]){
    if(fallback) await page.evaluate(()=>Object.defineProperty(document,'fullscreenEnabled',{value:false}))
    await page.getByRole('button',{name:'Pantalla completa',exact:true}).click()
    await expect.poll(()=>page.getByTestId('match-arena').evaluate(element=>{
      const {x,y,width,height}=element.getBoundingClientRect()
      return x===0&&y===0&&width===window.innerWidth&&height===window.innerHeight
    })).toBe(true)
    await page.getByRole('button',{name:'Salir de pantalla completa'}).click()
    await expect(page.locator('.game-shell')).toHaveAttribute('data-immersive','false')
  }
})
