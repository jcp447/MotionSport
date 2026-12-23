import jsQR from "jsqr";
import { connectionMs, FrameReader } from "../../src/net/signal";
import { expect, test, type Page } from "@playwright/test";

async function readRenderedCode(page: Page) {
  const img = page.getByRole("img", { name: "Código QR de vinculación" });
  await expect(img).toBeVisible();
  const reader = new FrameReader();
  const next = page.getByRole("button",{name:"QR siguiente"});
  let first = "";
  for (let i=0; i<10; i++) {
    const {pixels,width,height} = await img.evaluate(async (element:HTMLImageElement)=>{
      await element.decode();
      const canvas = document.createElement('canvas');
      canvas.width = element.width; canvas.height = element.height;
      const ctx = canvas.getContext("2d")!;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(element,0,0,canvas.width,canvas.height);
      // Avoid serializing hundreds of thousands of individual numbers over
      // the browser automation channel while the WebRTC offer is live.
      const rgba = ctx.getImageData(0,0,canvas.width,canvas.height).data;
      let binary = "";
      for (let start=0; start<rgba.length; start+=8192)
        binary += String.fromCharCode(...rgba.subarray(start,start+8192));
      return {pixels:btoa(binary),width:canvas.width,height:canvas.height};
    });
    const text = jsQR(new Uint8ClampedArray(Buffer.from(pixels,"base64")),width,height,{inversionAttempts:'dontInvert'})?.data;
    if (!text) throw Error("The displayed QR could not be decoded at its displayed size.");
    if (!i) first = text;
    const complete = reader.add(text);
    if (complete) return {complete, link:i===0 ? first : ""};
    const previous = await img.getAttribute("src");
    await next.click();
    await expect(img).not.toHaveAttribute("src",previous!);
  }
  throw Error("QR fragments did not complete the pairing code.");
}

test("reads the rendered offer and answer and delivers a phone serve", async ({
  page,
  browser,
  baseURL,
}) => {
  test.setTimeout(65_000 + connectionMs);
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  try {
    const phone = await context.newPage();
    await page.goto("./");
    await phone.goto(baseURL!);
    await page.getByRole("button", { name: "Usar como consola" }).click();
    await expect(
      page.getByRole("img", { name: "Código QR de vinculación" }),
    ).toBeVisible();
    const offerQr = await readRenderedCode(page);
    await page.getByText("Compartir como texto", { exact: true }).click();
    const invitation = await page
      .getByRole("textbox", { name: "Código completo" })
      .inputValue();
    expect(offerQr.complete).toBe(invitation);
    if (offerQr.link) await phone.goto(offerQr.link);
    else {
      await phone.getByRole("button", { name: "Usar como mando" }).click();
      await phone.getByRole("button", { name: "Vincular mando" }).click();
      await phone.getByText("Pegar un código", { exact: true }).click();
      await phone.getByRole("textbox", { name: "Código recibido" }).fill(offerQr.complete);
      await phone.getByRole("button", { name: "Preparar respuesta" }).click();
    }
    await expect(
      phone.getByRole("img", { name: "Código QR de vinculación" }),
    ).toBeVisible();
    const answerQr = await readRenderedCode(phone);
    await phone.getByText("Compartir como texto", { exact: true }).click();
    const response = await phone
      .getByRole("textbox", { name: "Código completo" })
      .inputValue();
    expect(answerQr.complete).toBe(response);
    await page
      .getByRole("button", { name: "Leer respuesta del móvil" })
      .click();
    await page.getByText("Pegar un código", { exact: true }).click();
    const received = page.getByRole("textbox", { name: "Código recibido" });
    await received.fill("MS1.incompleto");
    await page.getByRole("button", { name: "Conectar mando" }).click();
    await expect(page.getByRole('alert')).toContainText('Código incompleto o incorrecto');
    await page.getByText('Diagnóstico de conexión', { exact: true }).click();
    await expect(page.getByText(/Error · invalid$/)).toBeVisible();
    await received.fill(answerQr.complete);
    await page.getByRole("button", { name: "Conectar mando" }).click();
    await expect(
      page.getByText("Mando vinculado", { exact: true }),
    ).toBeVisible({ timeout: connectionMs });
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
