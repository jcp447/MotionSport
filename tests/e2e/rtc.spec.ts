import { characterCatalog } from '../../src/characters/catalog';
import type { Appearance } from '../../src/characters/profile';
import type { Action } from '../../src/core/types';
import { expect, test, type Page } from '@playwright/test';
import type { HostRoom } from '../../src/net/host';
import type { MotionPose } from '../../src/motion/types';
import type { ControllerLink } from '../../src/net/client';

declare global {
  interface Window {
    forcePairingFault?: (active: boolean) => void;
    peerFixture: {
      host: HostRoom;
      client: ControllerLink;
      contacts: number[];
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
async function pair(host: Page, controller: Page, name: string, reconnect?: string, character?: Appearance) {
  const offer = await host.evaluate(id => window.peerFixture.host.invite(id), reconnect);
  const answer = await controller.evaluate(async ({name, offer, character}) => {
    const {client} = window.peerFixture;
    client.setProfile(name, '#339977', undefined, character);
    return client.answer(offer);
  }, {name, offer, character});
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
    for (const [i, controller] of controllers.entries()) await pair(page, controller, 'Player ' + (i + 1), undefined, characterCatalog[i].character);
    const peers = await page.evaluate(() => window.peerFixture.host.getSnapshot());
    expect(new Set(peers.map(peer => peer.id)).size).toBe(4);
    expect(peers.map(peer=>peer.character)).toEqual(characterCatalog.slice(0,4).map(p=>p.character));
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
    // The same four calibrated phones can drive volleyball without changing transport.
    const volleyStart = await page.evaluate(() => {
      const fixture=window.peerFixture;
      fixture.host.setGame('volleyball','playing');
      return fixture.poses.length;
    });
    for (const [i,controller] of controllers.entries()) {
      await expect.poll(() => controller.evaluate(() => window.peerFixture.client.getSnapshot().sport)).toBe('volleyball');
      await expect.poll(() => sendPose(controller,i+10)).toBe(true);
    }
    await expect.poll(() => page.evaluate(start => new Set(window.peerFixture.poses.slice(start).flatMap(sample=>
      sample.pose ? [sample.id] : [])).size,volleyStart)).toBe(4);
    const first = peers.find(peer => peer.name === 'Player 1')!;
    await controllers[0].close();
    await expect.poll(() => page.evaluate(id => window.peerFixture.host.getSnapshot().find(peer => peer.id === id)?.connected, first.id), {timeout: 25000}).toBe(false);
    expect(await page.evaluate(id => window.peerFixture.poses.filter(p => p.id === id).at(-1)?.pose, first.id)).toBeNull();
    const replacement = await contexts[0].newPage();
    await openPeer(replacement);
    await pair(page, replacement, 'Player 1', first.id, characterCatalog[0].character);
    expect(await page.evaluate(id=>window.peerFixture.host.getSnapshot().find(peer=>peer.id===id)?.character,first.id)).toEqual(characterCatalog[0].character);
    await expect.poll(() => page.evaluate(id => window.peerFixture.host.getSnapshot().find(peer => peer.id === id)?.connected, first.id)).toBe(true);
    await page.evaluate(id => window.peerFixture.host.kick(id), first.id);
    await expect.poll(() => page.evaluate(() => window.peerFixture.host.getSnapshot().length)).toBe(3);
    await expect.poll(() => replacement.evaluate(() => window.peerFixture.client.getSnapshot().state)).not.toBe('connected');
  } finally { await Promise.all(contexts.map(context => context.close())); }
});

test('assigns the baseball pitcher and batter roles exclusively to their paired phones', async ({ browser, page }) => {
  const contexts = await Promise.all([browser.newContext(), browser.newContext()]);
  const [batter, pitcher] = await Promise.all(contexts.map(context => context.newPage()));
  const sendRawAction = (controller: Page, action: Action) => controller.evaluate((action: Action) => {
    const {client} = window.peerFixture;
    const raw = client as unknown as {wire?: {send: (packet: {t: 'action'; action: Action; seq: number}) => boolean}};
    return raw.wire?.send({t: 'action', action, seq: 100}) ?? false;
  }, action);
  try {
    await Promise.all([page, batter, pitcher].map(openPeer));
    await pair(page, batter, 'Batter');
    await pair(page, pitcher, 'Pitcher');
    const [batterPeer, pitcherPeer] = await page.evaluate(() => window.peerFixture.host.getSnapshot());
    const pose = {q:{x:0,y:0,z:0,w:1}, acceleration:{x:0,y:0,z:0},
      omega:{x:0,y:0,z:0}, hand:'right' as const, epoch:0, time:performance.now()};
    await page.evaluate(({batterId, pitcherId}) => {
      const {host} = window.peerFixture;
      host.setGame('baseball', 'playing', [batterId, pitcherId]);
      host.setBaseballRoles(batterId, pitcherId);
    }, {batterId: batterPeer.id, pitcherId: pitcherPeer.id});
    await expect.poll(() => batter.evaluate(() =>
      window.peerFixture.client.getSnapshot().baseballRole)).toBe('batter');
    await expect.poll(() => pitcher.evaluate(() =>
      window.peerFixture.client.getSnapshot().baseballRole)).toBe('pitcher');
    for (const controller of [batter, pitcher]) {
      expect(await controller.evaluate(() => window.peerFixture.client.getSnapshot()))
        .toMatchObject({poseSupported: true, poseTracking: false});
      expect(await controller.evaluate(p => window.peerFixture.client.sendPose(p), pose)).toBe(false);
      await controller.evaluate(() => window.peerFixture.client.setCalibrated(true));
      await expect.poll(() => controller.evaluate(() => window.peerFixture.client.getSnapshot().poseTracking)).toBe(true);
    }
    expect(await batter.evaluate(() => window.peerFixture.client.sendAction({
      kind: 'swing', power: .6, aim: 0, spin: 0,
    }))).toBe(true);
    expect(await pitcher.evaluate(() => window.peerFixture.client.sendAction({
      kind: 'curve', power: .6, aim: 0, spin: 0,
    }))).toBe(true);
    await expect.poll(() => page.evaluate(() => window.peerFixture.actions.length)).toBe(2);
    expect(await batter.evaluate(() => window.peerFixture.client.sendAction({
      kind: 'pitch', power: .6, aim: 0, spin: 0,
    }))).toBe(false);
    expect(await pitcher.evaluate(() => window.peerFixture.client.sendAction({
      kind: 'swing', power: .6, aim: 0, spin: 0,
    }))).toBe(false);
    expect(await sendRawAction(batter, {kind: 'pitch', power: .6, aim: 0, spin: 0})).toBe(true);
    expect(await sendRawAction(pitcher, {kind: 'swing', power: .6, aim: 0, spin: 0})).toBe(true);
    await new Promise(resolve => setTimeout(resolve, 120));
    expect(await page.evaluate(() => window.peerFixture.actions.length)).toBe(2);
    expect(await batter.evaluate(p => window.peerFixture.client.sendPose(p), pose)).toBe(true);
    expect(await pitcher.evaluate(p => window.peerFixture.client.sendPose(p), pose)).toBe(true);
    await expect.poll(() => page.evaluate(() => window.peerFixture.poses.filter(sample => sample.pose).length)).toBe(2);
    await page.evaluate(id => window.peerFixture.host.sendBaseballContact(id, 24), batterPeer.id);
    await expect.poll(() => batter.evaluate(() => window.peerFixture.contacts)).toEqual([24]);
    expect(await pitcher.evaluate(() => window.peerFixture.contacts)).toEqual([]);
    await page.evaluate(({batterId, pitcherId}) =>
      window.peerFixture.host.setBaseballRoles(pitcherId, batterId),
    {batterId: batterPeer.id, pitcherId: pitcherPeer.id});
    await expect.poll(() => batter.evaluate(() =>
      window.peerFixture.client.getSnapshot().baseballRole)).toBe('pitcher');
    await expect.poll(() => pitcher.evaluate(() =>
      window.peerFixture.client.getSnapshot().baseballRole)).toBe('batter');
    expect(await page.evaluate(() => window.peerFixture.poses.filter(sample => sample.pose === null).length)).toBe(2);
    expect(await batter.evaluate(p => window.peerFixture.client.sendPose(p), pose)).toBe(true);
    expect(await pitcher.evaluate(p => window.peerFixture.client.sendPose(p), pose)).toBe(true);
    expect(await pitcher.evaluate(() => window.peerFixture.client.sendAction({
      kind: 'swing', power: .6, aim: 0, spin: 0,
    }))).toBe(true);
    expect(await batter.evaluate(() => window.peerFixture.client.sendAction({
      kind: 'curve', power: .6, aim: 0, spin: 0,
    }))).toBe(true);
    await expect.poll(() => page.evaluate(() => window.peerFixture.actions.length)).toBe(4);
    expect(await sendRawAction(batter, {kind: 'swing', power: .6, aim: 0, spin: 0})).toBe(true);
    expect(await sendRawAction(pitcher, {kind: 'pitch', power: .6, aim: 0, spin: 0})).toBe(true);
    await new Promise(resolve => setTimeout(resolve, 120));
    expect(await page.evaluate(() => window.peerFixture.actions.length)).toBe(4);
    await page.evaluate(() => window.peerFixture.host.setBaseballRoles());
    await expect.poll(() => batter.evaluate(() =>
      window.peerFixture.client.getSnapshot().poseTracking)).toBe(false);
    await expect.poll(() => pitcher.evaluate(() =>
      window.peerFixture.client.getSnapshot().poseTracking)).toBe(false);
    expect(await batter.evaluate(() => window.peerFixture.client.getSnapshot().poseSupported)).toBe(true);
    expect(await batter.evaluate(p => window.peerFixture.client.sendPose(p), pose)).toBe(false);
    expect(await pitcher.evaluate(p => window.peerFixture.client.sendPose(p), pose)).toBe(false);
  } finally { await Promise.all(contexts.map(context => context.close())); }
});

test('repeats pairing in both roles and resumes the same channels after transient ICE failure', async ({ browser, page }, info) => {
  test.setTimeout(100_000);
  const remote = await browser.newContext();
  const controller = await remote.newPage();
  const capturePeers = () => {
    const peers: { peer: RTCPeerConnection; fault: boolean }[] = [];
    window.forcePairingFault = active => {
      const state = peers.at(-1)!;
      state.fault = active;
      state.peer.onconnectionstatechange?.call(state.peer, new Event('connectionstatechange'));
    };
    window.RTCPeerConnection = new Proxy(window.RTCPeerConnection, {
      construct(target, args) {
        const peer = Reflect.construct(target, args) as RTCPeerConnection;
        const state = {peer,fault:false};
        peers.push(state);
        return new Proxy(peer, {
          get(target, prop) {
            if (state.fault && prop === 'connectionState') return 'failed';
            if (state.fault && prop === 'iceConnectionState') return 'disconnected';
            const value = Reflect.get(target, prop, target);
            return typeof value === 'function' && !String(prop).startsWith('on') ? value.bind(target) : value;
          },
          set: (target, prop, value) => Reflect.set(target, prop, value, target),
        });
      },
    });
  };
  async function fault(p: Page, active: boolean) {
    await p.evaluate(active => window.forcePairingFault!(active), active);
  }
  try {
    await Promise.all([page,controller].map(async p => { await p.addInitScript(capturePeers); await openPeer(p); }));
    const timings: { trial: number; host: string; milliseconds: number }[] = [];
    for (let trial=0; trial<6; trial++) {
      const [host,mando] = trial%2 ? [controller,page] : [page,controller];
      const offer = await host.evaluate(() => window.peerFixture.host.invite());
      const started = Date.now();
      const answer = await mando.evaluate(async offer => {
        const {client} = window.peerFixture;
        const [first, duplicate] = await Promise.all([client.answer(offer),client.answer(offer)]);
        if (first !== duplicate) throw new Error('Duplicate offer created another answer');
        return first;
      }, offer);
      if (trial===0) {
        await fault(host,true);
        await fault(mando,true);
      }
      if (trial===2) {
        await host.evaluate(() => window.peerFixture.host.cancelInvite());
        const code = await host.evaluate(code => {
          try { void window.peerFixture.host.accept(code); return ''; }
          catch (error) { return (error as Error).message; }
        }, answer);
        expect(code).toBe('expired');
        await mando.evaluate(() => window.peerFixture.client.close());
        // A fresh invitation after a failed transfer uses the same room and pages.
        await pair(host,mando,'Recovered');
      } else {
        const connecting = host.evaluate(async answer => {
          const {host} = window.peerFixture;
          return Promise.all([host.accept(answer),host.accept(answer)]);
        }, answer);
        if (trial===0) {
          await expect.poll(() => host.evaluate(() => window.peerFixture.host.diagnostics.getSnapshot()
            .some(entry => entry.step === 'checking'))).toBe(true);
          await fault(host,false);
          await fault(mando,false);
        }
        const [first, duplicate] = await connecting;
        expect(first).toBe(duplicate);
      }
      await expect.poll(() => mando.evaluate(() => window.peerFixture.client.getSnapshot().state)).toBe('connected');
      const [joined] = await host.evaluate(() => window.peerFixture.host.getSnapshot());
      expect(joined.connected).toBe(true);
      expect(await host.evaluate(() => window.peerFixture.host.getSnapshot().length)).toBe(1);
      timings.push({trial,host:trial%2 ? 'B' : 'A',milliseconds:Date.now()-started});
      if (trial===0) {
        const report = await host.evaluate(() => window.peerFixture.host.diagnostics.getSnapshot());
        expect(report.some(entry => entry.detail === 'ICE disconnected · RTC failed')).toBe(true);
        expect(report.some(entry => entry.step === 'connected')).toBe(true);
        expect(JSON.stringify(report)).not.toContain('a=candidate:');
        expect(JSON.stringify(report)).not.toContain(joined.id);
        await fault(host,true);
        await fault(mando,true);
        await expect.poll(() => mando.evaluate(() => window.peerFixture.client.getSnapshot().state)).toBe('recovering');
        await expect.poll(() => host.evaluate(() => window.peerFixture.host.getSnapshot()[0].recovering)).toBe(true);
        await fault(host,false);
        await fault(mando,false);
        await expect.poll(() => mando.evaluate(() => window.peerFixture.client.sendAction({kind:'serve',power:.6,aim:0,spin:0}))).toBe(true);
        await expect.poll(() => host.evaluate(() => window.peerFixture.actions.at(-1)?.id)).toBe(joined.id);
      }
      await mando.evaluate(() => window.peerFixture.client.close());
      await host.evaluate(() => window.peerFixture.host.close());
    }
    await info.attach('repeat-pairing', {body:JSON.stringify(timings),contentType:'application/json'});
  } finally { await remote.close(); }
});
