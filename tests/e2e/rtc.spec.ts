import { expect, test, type Page } from '@playwright/test';
import type { HostRoom } from '../../src/net/host';
import type { MotionPose } from '../../src/motion/types';
import type { ControllerLink } from '../../src/net/client';

declare global {
  interface Window {
    peerFixture: {
      host: HostRoom;
      client: ControllerLink;
      poses: {id: string; pose: MotionPose | null}[];
      actions: {id: string; action: {kind: string; power: number; aim: number; spin: number}}[];
    };
  }
}
const fixture = 'http://127.0.0.1:4174/MotionSport/tests/e2e/peer.html';
async function openPeer(page: Page) {
  await page.goto(fixture);
  await page.waitForFunction(() => !!window.peerFixture);
}
async function pair(host: Page, controller: Page, name: string, reconnect?: string) {
  const offer = await host.evaluate(id => window.peerFixture.host.invite(id), reconnect);
  const answer = await controller.evaluate(async ({name, offer}) => {
    const {client} = window.peerFixture;
    client.setProfile(name, '#339977');
    return client.answer(offer);
  }, {name, offer});
  await host.evaluate(answer => window.peerFixture.host.accept(answer), answer);
  await expect.poll(() => controller.evaluate(() => window.peerFixture.client.getSnapshot().state)).toBe('connected');
  await expect.poll(() => host.evaluate(name => window.peerFixture.host.getSnapshot().some(peer => peer.connected && peer.name === name), name)).toBe(true);
}

test('four real peers, bounded rooms, gameplay, measured RTT, disconnect, re-pair and kick', async ({ browser, page }, testInfo) => {
  test.setTimeout(120_000);
  const contexts = await Promise.all(Array.from({ length: 4 }, () => browser.newContext()));
  try {
    const controllers = await Promise.all(contexts.map(context => context.newPage()));
    await Promise.all([page, ...controllers].map(openPeer));
    for (const [i, controller] of controllers.entries()) await pair(page, controller, 'Player ' + (i + 1));
    const peers = await page.evaluate(() => window.peerFixture.host.getSnapshot());
    expect(new Set(peers.map(peer => peer.id)).size).toBe(4);
    // A fifth invitation cannot displace an active controller.
    const rejected = await page.evaluate(async () => {
      try { await window.peerFixture.host.invite(); return false; } catch { return true; }
    });
    expect(rejected).toBe(true);
    await page.evaluate(() => window.peerFixture.host.setGame('tennis', 'playing'));
    for (const controller of controllers) {
      await expect.poll(() => controller.evaluate(() => window.peerFixture.client.getSnapshot().sport)).toBe('tennis');
      await controller.evaluate(() => window.peerFixture.client.sendAction({kind: 'swing', power: 0.6, aim: -0.3, spin: 0.1}));
    }
    await expect.poll(() => page.evaluate(() => new Set(window.peerFixture.actions.map(action => action.id)).size)).toBe(4);
    await expect.poll(() => page.evaluate(() => window.peerFixture.host.getSnapshot().every(peer => peer.rtt !== null)), {timeout: 20000}).toBe(true);
    const quality = await page.evaluate(() => window.peerFixture.host.getSnapshot().map(({name, rtt, loss}) => ({name, rtt, loss})));
    await testInfo.attach('local-rtc-measurements', {body: JSON.stringify({environment:'four isolated browser contexts on one cloud machine', quality}, null, 2), contentType: 'application/json'});
    // Each independent RTC connection carries its own arm and calibration epoch.
    async function sendPose(controller: Page, index: number) {
      return controller.evaluate(i => window.peerFixture.client.sendPose({
        q: {x: 0, y: 0, z: 0, w: 1}, acceleration: {x: i, y: 0, z: 0}, omega: {x: 0, y: i, z: 0},
        hand: i % 2 ? 'right' : 'left', epoch: i, time: performance.now(),
      }), index);
    }
    for (const [i, controller] of controllers.entries()) {
      expect(await sendPose(controller, i)).toBe(false);
      await controller.evaluate(() => window.peerFixture.client.setCalibrated(true));
      await expect.poll(() => sendPose(controller, i)).toBe(true);
    }
    await expect.poll(() => page.evaluate(() => new Set(window.peerFixture.poses.filter(p => p.pose).map(p => p.id)).size)).toBe(4);
    for (const [i, peer] of peers.entries()) {
      expect(await page.evaluate(id => window.peerFixture.poses.find(p => p.id === id)?.pose, peer.id))
        .toMatchObject({epoch: i, hand: i % 2 ? 'right' : 'left', omega: {x: 0, y: i, z: 0}});
    }
    await controllers[1].evaluate(() => window.peerFixture.client.endPose());
    await expect.poll(() => page.evaluate(id => window.peerFixture.poses.filter(p => p.id === id).at(-1)?.pose, peers[1].id)).toBeNull();
    await page.evaluate(() => window.peerFixture.host.setGame('tennis', 'paused'));
    await expect.poll(() => page.evaluate(() => new Set(window.peerFixture.poses.filter(p => p.pose === null).map(p => p.id)).size)).toBe(4);
    await expect.poll(() => controllers[0].evaluate(() => window.peerFixture.client.getSnapshot().status)).toBe('paused');
    expect(await sendPose(controllers[0], 0)).toBe(false);
    await page.evaluate(id => window.peerFixture.host.setGame('tennis', 'playing', [id]), peers[0].id);
    await expect.poll(() => controllers[1].evaluate(() => window.peerFixture.client.getSnapshot().status)).toBe('playing');
    expect(await sendPose(controllers[1], 1)).toBe(false);
    await expect.poll(() => sendPose(controllers[0], 0)).toBe(true);
    await expect.poll(() => page.evaluate(id => window.peerFixture.poses.filter(p => p.id === id).at(-1)?.pose?.epoch, peers[0].id)).toBe(0);
    const countBefore = await page.evaluate(() => window.peerFixture.poses.length);
    const stream = await controllers[0].evaluate(async () => {
      const start = performance.now();
      let sent = 0;
      do {
        const pose: MotionPose = {q: {x: 0, y: 0, z: 0, w: 1}, acceleration: {x: 0, y: 0, z: 0},
          omega: {x: 0, y: 0, z: 0}, hand: 'left', epoch: 0, time: performance.now()};
        if (window.peerFixture.client.sendPose(pose)) sent++;
        await new Promise(resolve => setTimeout(resolve, 5));
      } while (performance.now() - start < 600);
      return {sent, duration: performance.now() - start};
    });
    expect(stream.sent).toBeGreaterThan(1);
    expect(stream.sent).toBeLessThanOrEqual(Math.ceil(stream.duration * .060) + 1);
    await expect.poll(() => page.evaluate(() => window.peerFixture.poses.length)).toBeGreaterThan(countBefore + 1);
    await testInfo.attach('local-pose-stream', {body: JSON.stringify(stream), contentType: 'application/json'});
    const first = peers.find(peer => peer.name === 'Player 1')!;
    await controllers[0].close();
    await expect.poll(() => page.evaluate(id => window.peerFixture.host.getSnapshot().find(peer => peer.id === id)?.connected, first.id), {timeout: 25000}).toBe(false);
    expect(await page.evaluate(id => window.peerFixture.poses.filter(p => p.id === id).at(-1)?.pose, first.id)).toBeNull();
    const replacement = await contexts[0].newPage();
    await openPeer(replacement);
    await pair(page, replacement, 'Player 1', first.id);
    await expect.poll(() => page.evaluate(id => window.peerFixture.host.getSnapshot().find(peer => peer.id === id)?.connected, first.id)).toBe(true);
    await page.evaluate(id => window.peerFixture.host.kick(id), first.id);
    await expect.poll(() => page.evaluate(() => window.peerFixture.host.getSnapshot().length)).toBe(3);
    await expect.poll(() => replacement.evaluate(() => window.peerFixture.client.getSnapshot().state)).not.toBe('connected');
  } finally { await Promise.all(contexts.map(context => context.close())); }
});
