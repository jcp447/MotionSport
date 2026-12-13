import { offlineOrigin } from "./offlineOrigin";
import { test, expect } from "@playwright/test";
import { readdir } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const distribution = fileURLToPath(new URL("../../dist/", import.meta.url));
test("installer caches every build asset and launches with Internet disabled", async ({
  page,
}, testInfo) => {
  const origin = await offlineOrigin();
  try {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));
    const foreign = new Set<string>();
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (
        /^https?:$/.test(url.protocol) &&
        url.origin !== new URL(origin.url).origin
      )
        foreign.add(url.origin);
    });
    await page.goto(origin.url);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    const manifest = await page.evaluate(async () =>
      (
        await fetch(
          document.querySelector<HTMLLinkElement>("link[rel=manifest]")!.href,
        )
      ).json(),
    );
    expect(manifest.display).toBe("standalone");
    expect(
      manifest.icons.some(
        (icon: { sizes: string }) => icon.sizes === "512x512",
      ),
    ).toBe(true);
    const expected = (
      await readdir(distribution, { recursive: true, withFileTypes: true })
    )
      .filter((entry) => entry.isFile())
      .map((entry) =>
        relative(distribution, join(entry.parentPath, entry.name))
          .split("\\")
          .join("/"),
      )
      .filter((name) => name !== "sw.js" && !name.startsWith("recovery-sw-") && !name.startsWith("downloads/"))
      .sort();
    const cached = await page.evaluate(async () => {
      const version = (await caches.keys()).find((key) =>
        key.startsWith("motionsport:"),
      )!;
      return (await (await caches.open(version)).keys())
        .map((request) =>
          new URL(request.url).pathname.replace("/MotionSport/", ""),
        )
        .sort();
    });
    expect(cached).toEqual(expected);
    origin.cut();
    await expect(fetch(origin.url)).rejects.toThrow();
    await page.goto(origin.url + "?offline=1");
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    // Fetch through the network-facing interface. A cold, lazy sport must also work offline.
    const totalBytes = await page.evaluate(async (files) => {
      const sizes = await Promise.all(
        files.map(async (file) => {
          const response = await fetch(new URL(file, document.baseURI));
          if (!response.ok)
            throw new Error("Offline asset unavailable: " + file);
          return (await response.arrayBuffer()).byteLength;
        }),
      );
      return sizes.reduce((sum, size) => sum + size, 0);
    }, expected);
    expect(errors).toEqual([]);
    expect([...foreign]).toEqual([]);
    await testInfo.attach("offline-build", {
      contentType: "application/json",
      body: JSON.stringify({
        files: cached.length,
        totalBytes,
        serverDisconnected: true,
        foreignRequests: [...foreign],
      }),
    });
  } finally {
    await origin.close();
  }
});

test("repairs a blank online launch from a verified same-origin package", async ({ page }) => {
  const origin = await offlineOrigin(name =>
    name === "sw.js" || /^assets\/index-[^/]+\.js$/.test(name) ||
    name.startsWith("downloads/MotionSport-recovery-"),
  );
  try {
    await page.goto(origin.url);
    await expect(page.getByRole("button", { name: "Béisbol", exact: true })).toBeVisible();
    expect(await page.evaluate(() => navigator.serviceWorker.controller?.scriptURL)).toMatch(/\/recovery-sw-[a-f0-9]+\.js$/);
    origin.cut();
    await page.goto(origin.url + "?offline=1");
    await page.getByRole("button", { name: "Béisbol", exact: true }).click();
    await page.getByRole("button", { name: "Comenzar partida" }).click();
    await expect(page.getByLabel("Marcador de béisbol")).toBeVisible();
  } finally {
    await origin.close();
  }
});
