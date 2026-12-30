const test = require("node:test");
const assert = require("node:assert/strict");

test("microphone capture is opt-in, replaceable and stopped when the room closes", async () => {
  const { liveHost } = await import("../src/invite.mjs");
  const listeners = new Map();
  const playerTrack = (kind) => ({ kind, readyState: "live", stopped: false, stop() { this.stopped = true; this.readyState = "ended"; } });
  const player = playerTrack("audio"),
    videoTrack = playerTrack("video"),
    mic = playerTrack("audio");
  const video = {
    mediaKeys: null,
    readyState: 4,
    videoWidth: 640,
    videoHeight: 360,
    addEventListener(name, fn) { listeners.set(name, fn); },
    removeEventListener(name) { listeners.delete(name); },
    captureStream() {
      return {
        getTracks: () => [videoTrack, player],
        getVideoTracks: () => [videoTrack],
        getAudioTracks: () => [player],
        onaddtrack: null,
        onremovetrack: null,
      };
    },
  };
  class Peer {
    constructor() { this.transceivers = []; }
    addTransceiver(track, init = {}) {
      const sender = { track, replaceTrack: async (next) => { sender.track = next; } };
      const tx = { sender, direction: init.direction || "sendonly", receiver: { track: { kind: typeof track === "string" ? track : track.kind } } };
      this.transceivers.push(tx);
      return tx;
    }
    getTransceivers() { return this.transceivers; }
    close() {}
  }
  const oldPeer = globalThis.RTCPeerConnection,
    oldNavigator = globalThis.navigator;
  globalThis.RTCPeerConnection = Peer;
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [mic], getAudioTracks: () => [mic] }) } },
  });
  try {
    const host = liveHost(video, () => Promise.resolve(true), () => {}, null);
    host.prepare();
    const pc = host.direct();
    assert.equal(pc.transceivers.length, 4);
    assert.equal(pc.transceivers[2].sender.track, "audio");
    assert.equal(pc.transceivers[3].direction, "recvonly");
    await host.enableMicrophone();
    assert.equal(host.microphoneEnabled(), true);
    assert.equal(pc.transceivers[2].sender.track, mic);
    host.disableMicrophone();
    assert.equal(host.microphoneEnabled(), false);
    assert.equal(pc.transceivers[2].sender.track, null);
    host.close();
    assert.equal(mic.stopped, true);
    assert.equal(videoTrack.stopped, true);
  } finally {
    if (oldPeer) globalThis.RTCPeerConnection = oldPeer;
    else delete globalThis.RTCPeerConnection;
    if (oldNavigator) Object.defineProperty(globalThis, "navigator", { configurable: true, value: oldNavigator });
    else delete globalThis.navigator;
  }
});
