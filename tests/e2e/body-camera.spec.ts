import { expect, test } from '@playwright/test'

declare global {
  interface Window {
    cameraProbe: {
      denied: boolean
      frozen: boolean
      requests: number
      streams: MediaStream[]
    }
  }
}

test('body camera reports denied permission, retries, tracks local video and recovers a frozen stream', async ({
  page,
}) => {
  test.setTimeout(150_000)
  await page.addInitScript(() => {
    // Keep software rendering of the arena from starving the real MediaPipe backend in CI.
    const original = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      type: string,
      ...args: unknown[]
    ) {
      if (this.getAttribute('aria-label') === 'Escenario deportivo' && type.startsWith('webgl')) return null
      return Reflect.apply(original, this, [type, ...args])
    } as typeof original
    const probe = (window.cameraProbe = {
      denied: true,
      frozen: false,
      requests: 0,
      streams: [] as MediaStream[],
    })
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: async () => {
          probe.requests++
          if (probe.denied) throw new DOMException('Synthetic permission denial', 'NotAllowedError')
          const canvas = document.createElement('canvas')
          canvas.width = 640
          canvas.height = 480
          const context = canvas.getContext('2d')!
          let frame = 0
          const paint = () => {
            if (stream?.getTracks().every((track) => track.readyState === 'ended')) {
              clearInterval(timer)
              return
            }
            if (probe.frozen) return
            context.fillStyle = `hsl(${frame++ % 360} 70% 40%)`
            context.fillRect(0, 0, canvas.width, canvas.height)
          }
          const stream = canvas.captureStream(30)
          const timer = window.setInterval(paint, 33)
          paint()
          stream
            .getTracks()
            .forEach((track) => track.addEventListener('ended', () => clearInterval(timer), { once: true }))
          probe.streams.push(stream)
          return stream
        },
      },
    })
  })

  await page.goto('./')
  await expect(page.getByRole('button', { name: 'Cámara ON' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Tenis', exact: true }).click()
  await page.getByRole('button', { name: 'Comenzar partida' }).click()
  const cameraAlert = page.locator('.racket-status').filter({ hasText: 'La cámara no está conectada.' })
  await expect(cameraAlert).toContainText('permission-denied')
  await expect(page.getByRole('button', { name: 'Reintentar cámara' })).toBeVisible()

  await page.evaluate(() => {
    window.cameraProbe.denied = false
  })
  await page.getByRole('button', { name: 'Reintentar cámara' }).click()
  await expect.poll(() => page.evaluate(() => window.cameraProbe.requests)).toBeGreaterThan(1)
  await page.getByRole('button', { name: 'Diagnóstico' }).click()
  const diagnostics = page.getByTestId('body-camera-diagnostics')
  await expect(diagnostics).toContainText('Pose Landmarker Lite', { timeout: 90_000 })
  await expect(diagnostics).toHaveAttribute('data-camera-status', 'live')
  await expect
    .poll(() => diagnostics.getAttribute('data-pose-status'), { timeout: 90_000 })
    .toMatch(/^(active|no-body|slow)$/)
  await expect(diagnostics).toContainText(/CPU|GPU/)

  await page.evaluate(() => {
    window.cameraProbe.frozen = true
  })
  await expect
    .poll(() => page.evaluate(() => window.cameraProbe.requests), { timeout: 15_000 })
    .toBeGreaterThan(2)
  await page.evaluate(() => {
    window.cameraProbe.frozen = false
  })
  await expect(diagnostics).toHaveAttribute('data-camera-status', 'live')
  await expect(diagnostics).toHaveAttribute('data-pose-status', /^(active|no-body|slow)$/, {
    timeout: 60_000,
  })
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          window.cameraProbe.streams.filter((stream) =>
            stream.getTracks().some((track) => track.readyState === 'live'),
          ).length,
      ),
    )
    .toBe(1)

  await page.getByRole('button', { name: 'Pausar' }).click()
  const cameraToggle = page.getByRole('checkbox', { name: 'Seguimiento corporal con cámara' })
  await cameraToggle.uncheck()
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          window.cameraProbe.streams.filter((stream) =>
            stream.getTracks().some((track) => track.readyState === 'live'),
          ).length,
      ),
    )
    .toBe(0)
  await cameraToggle.check()
  await expect.poll(() => page.evaluate(() => window.cameraProbe.requests)).toBeGreaterThan(3)
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          window.cameraProbe.streams.filter((stream) =>
            stream.getTracks().some((track) => track.readyState === 'live'),
          ).length,
      ),
    )
    .toBe(1)
})
