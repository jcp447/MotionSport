export const capturePeers = () => {
  const peers: { peer: RTCPeerConnection; fault: boolean }[] = []
  window.forcePairingFault = (active) => {
    const state = peers.at(-1)!
    state.fault = active
    state.peer.onconnectionstatechange?.call(state.peer, new Event('connectionstatechange'))
  }
  window.RTCPeerConnection = new Proxy(window.RTCPeerConnection, {
    construct(target, args) {
      const peer = Reflect.construct(target, args) as RTCPeerConnection
      const state = { peer, fault: false }
      peers.push(state)
      return new Proxy(peer, {
        get(target, prop) {
          if (state.fault && prop === 'connectionState') return 'failed'
          if (state.fault && prop === 'iceConnectionState') return 'disconnected'
          const value = Reflect.get(target, prop, target)
          return typeof value === 'function' && !String(prop).startsWith('on') ? value.bind(target) : value
        },
        set: (target, prop, value) => Reflect.set(target, prop, value, target),
      })
    },
  })
}
