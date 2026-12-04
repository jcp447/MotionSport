import { expect, test } from "@playwright/test";

test("pairs from the console via text and delivers a phone serve", async ({
  page,
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  try {
    const phone = await context.newPage();
    await page.goto("./");
    await phone.goto(baseURL!);
    await page.getByRole("button", { name: "Vincular mando" }).click();
    await expect(
      page.getByRole("img", { name: "Código QR de vinculación" }),
    ).toBeVisible();
    await page.getByText("Compartir como texto", { exact: true }).click();
    const invitation = await page
      .getByRole("textbox", { name: "Código completo" })
      .inputValue();
    await phone.getByRole("button", { name: "Usar como mando" }).click();
    await phone.getByRole("button", { name: "Vincular mando" }).click();
    await phone.getByText("Pegar un código", { exact: true }).click();
    await phone
      .getByRole("textbox", { name: "Código recibido" })
      .fill(invitation);
    await phone.getByRole("button", { name: "Preparar respuesta" }).click();
    await expect(
      phone.getByRole("img", { name: "Código QR de vinculación" }),
    ).toBeVisible();
    await phone.getByText("Compartir como texto", { exact: true }).click();
    const response = await phone
      .getByRole("textbox", { name: "Código completo" })
      .inputValue();
    await page
      .getByRole("button", { name: "Leer respuesta del móvil" })
      .click();
    await page.getByText("Pegar un código", { exact: true }).click();
    await page.getByRole("textbox", { name: "Código recibido" }).fill(response);
    await page.getByRole("button", { name: "Conectar mando" }).click();
    await expect(
      page.getByText("Mando vinculado", { exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Volver a la consola" }).click();
    await phone.getByRole("button", { name: "Solo táctil" }).click();
    await page.getByRole("button", { name: "Tenis", exact: true }).click();
    await page.getByRole("button", { name: "Comenzar partida" }).click();
    await expect(page.locator(".game-status")).toContainText("al saque");
    await phone.getByRole("button", { name: "Sacar", exact: true }).click();
    await expect(phone.getByRole("status")).toContainText("Enviado");
    await expect(page.locator(".game-status")).toContainText("Devuelve la pelota");
  } finally {
    await context.close();
  }
});
