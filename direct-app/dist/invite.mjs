// The player is the default media input. Microphone capture is opt-in only.
export function liveHost(video, call, status, config) {
  const links = new Map();
  let serial = Date.now(),
    stream = null,
    microphone = null,
    remoteVoice = new Map(),
    closed = false,
    watched = null;
  function release() {
    if (stream) {
      stream.onaddtrack = stream.onremovetrack = null;
      for (const t of stream.getTracks()) t.stop();
      stream = null;
    }
    if (microphone) for (const t of microphone.getTracks()) t.stop();
    microphone = null;
  }
  function disconnect(id) {
    const peer = links.get(id);
    if (!peer) return;
    links.delete(id);
    const audio = remoteVoice.get(id);
    if (audio) {
      audio.srcObject = null;
      audio.remove();
      remoteVoice.delete(id);
    }
    peer.pc.close();
  }
  function replace() {
    for (const [id, p] of links) {
      const tracks = [
        stream?.getVideoTracks().find((t) => t.readyState === "live") || null,
        stream?.getAudioTracks().find((t) => t.readyState === "live") || null,
        microphone?.getAudioTracks().find((t) => t.readyState === "live") || null,
      ];
      p.transceivers?.slice(0, 3).forEach((tx, i) => {
        const track = tracks[i] || null;
        if (tx.sender.track !== track)
          tx.sender.replaceTrack(track).catch(() => {
            if (links.get(id) === p) status(id, "Переподключите плеер");
          });
      });
    }
  }
  function detach() {
    release();
    replace();
  }
  function capture() {
    if (closed) return;
    if (video.mediaKeys) throw Error("Этот источник запрещает передачу видео.");
    if (video.readyState < 1 || !video.videoWidth)
      throw Error("Запустите серию и дождитесь появления изображения.");
    if (stream?.getVideoTracks().some((t) => t.readyState === "live")) return;
    release();
    try {
      stream = video.captureStream();
    } catch {
      throw Error(
        "Источник не разрешил трансляцию. Выберите синхронизацию своих копий.",
      );
    }
    stream.onaddtrack = stream.onremovetrack = replace;
    if (!stream.getVideoTracks().length) {
      release();
      throw Error("Нет доступной видеодорожки. Проверьте воспроизведение.");
    }
    replace();
  }
  function refresh() {
    if (watched !== null)
      try {
        capture();
      } catch (e) {
        status("", e.message);
      }
  }
  function receiveVoice(id, track) {
    if (track.kind !== "audio" || !globalThis.document?.createElement || !globalThis.MediaStream)
      return;
    const old = remoteVoice.get(id);
    if (old) old.srcObject = null;
    const audio = document.createElement("audio");
    audio.autoplay = true;
    audio.playsInline = true;
    audio.srcObject = new MediaStream([track]);
    remoteVoice.set(id, audio);
    audio.play().catch(() => {});
    track.onended = () => {
      if (remoteVoice.get(id) === audio) {
        audio.srcObject = null;
        audio.remove();
        remoteVoice.delete(id);
      }
    };
  }
  video.addEventListener("loadeddata", refresh);
  video.addEventListener("playing", refresh);
  video.addEventListener("emptied", detach);
  function attach(pc) {
    const transceivers = [];
    for (const [kind, track] of [
      ["video", stream?.getVideoTracks()[0]],
      ["audio", stream?.getAudioTracks()[0]],
      ["audio", microphone?.getAudioTracks()[0]],
    ]) {
      const init = { direction: "sendonly" };
      if (kind === "video")
        init.sendEncodings = [
          {
            maxBitrate: 2400000,
            maxFramerate: 30,
            scaleResolutionDownBy: Math.max(
              1,
              (video.videoHeight || 720) / 720,
            ),
          },
        ];
      transceivers.push(pc.addTransceiver(track || kind, init));
    }
    transceivers.push(pc.addTransceiver("audio", { direction: "recvonly" }));
    return transceivers;
  }
  function connection() {
    const servers = [
      {
        urls: ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"],
      },
    ];
    if (config?.urls) servers.push(config);
    const pc = new RTCPeerConnection({
      iceServers: servers,
      bundlePolicy: "max-bundle",
    });
    return pc;
  }
  async function connect(id) {
    if (closed) return;
    disconnect(id);
    const pc = connection();
    const rev = ++serial,
      p = { pc, rev, remote: [], transceivers: [] };
    links.set(id, p);
    const valid = () => links.get(id) === p && !closed;
    status(id, "Соединяемся…");
    let sent = false;
    const pending = [];
    const emit = (ice) => {
      if (valid()) call("ice", { id, rev, value: ice }).catch(() => {});
    };
    pc.onicecandidate = ({ candidate: c }) => {
      if (c && valid()) {
        if (sent) emit(c.toJSON());
        else pending.push(c.toJSON());
      }
    };
    pc.ontrack = ({ track }) => {
      if (valid()) receiveVoice(id, track);
    };
    pc.onconnectionstatechange = () => {
      if (!valid()) return;
      status(
        id,
        {
          connected: "В эфире",
          failed: "Не удалось соединиться",
          disconnected: "Связь потеряна",
        }[pc.connectionState] || "Соединяемся…",
      );
    };
    try {
      p.transceivers = attach(pc);
      await pc.setLocalDescription(await pc.createOffer());
      if (!valid()) return;
      if (
        !(await call("offer", { id, rev, value: pc.localDescription.toJSON() }))
      ) {
        disconnect(id);
        return;
      }
      sent = true;
      pending.forEach(emit);
    } catch {
      if (valid()) {
        disconnect(id);
        status(id, "Ошибка трансляции");
      }
    }
  }
  async function signal(m) {
    if (m.cmd === "reconnect") {
      if (links.has(m.id)) await connect(m.id);
      return;
    }
    const p = links.get(m.id);
    if (!p || p.rev !== m.rev) return;
    try {
      if (m.cmd === "answer") {
        await p.pc.setRemoteDescription(m.value);
        for (const ice of p.remote.splice(0)) await p.pc.addIceCandidate(ice);
      } else if (m.cmd === "ice") {
        if (p.pc.remoteDescription) await p.pc.addIceCandidate(m.value);
        else p.remote.push(m.value);
      }
    } catch {
      if (links.get(m.id) === p && m.cmd === "answer")
        status(m.id, "Ошибка подключения");
    }
  }
  return {
    prepare() {
      capture();
      watched = true;
    },
    direct() {
      if (closed || links.size) throw Error("Закройте предыдущую комнату.");
      const pc = connection();
      const p = { pc, transceivers: [] };
      links.set("direct", p);
      pc.ontrack = ({ track }) => receiveVoice("direct", track);
      p.transceivers = attach(pc);
      return pc;
    },
    update(people) {
      const ids = new Set(people.filter((p) => p.approved).map((p) => p.id));
      for (const id of links.keys()) if (!ids.has(id)) disconnect(id);
      for (const id of ids) if (!links.has(id)) void connect(id);
    },
    signal,
    async enableMicrophone() {
      if (closed) throw Error("Комната уже закрыта.");
      if (!globalThis.navigator?.mediaDevices?.getUserMedia)
        throw Error("Браузер не поддерживает микрофон.");
      if (microphone) return true;
      microphone = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (closed) {
        for (const t of microphone.getTracks()) t.stop();
        microphone = null;
        return false;
      }
      replace();
      return true;
    },
    disableMicrophone() {
      if (microphone) for (const t of microphone.getTracks()) t.stop();
      microphone = null;
      replace();
      return true;
    },
    microphoneEnabled() {
      return !!microphone?.getAudioTracks().some((t) => t.readyState === "live");
    },
    detach,
    close() {
      closed = true;
      watched = null;
      video.removeEventListener("loadeddata", refresh);
      video.removeEventListener("playing", refresh);
      video.removeEventListener("emptied", detach);
      for (const id of links.keys()) disconnect(id);
      release();
    },
  };
}
