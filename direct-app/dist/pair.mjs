// The direct invitation is exchanged privately, without a signaling service.
// Only the two session descriptions are shared, never TURN credentials or media URLs.
export function pairTools() {
  const maxBytes = 48000,
    lifetime = 10 * 60000;
  const bad = () =>
    Error("Код неполный или не подходит. Скопируйте его целиком.");
  function id() {
    return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("");
  }
  async function transform(bytes, encode) {
    const Type = encode
      ? globalThis.CompressionStream
      : globalThis.DecompressionStream;
    if (!Type)
      throw Error(
        "Обновите браузер или Android System WebView для работы с кодами.",
      );
    const reader = new Blob([bytes])
      .stream()
      .pipeThrough(new Type("gzip"))
      .getReader();
    const parts = [];
    let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > maxBytes) throw bad();
        parts.push(value);
      }
    } catch {
      await reader.cancel().catch(() => {});
      throw bad();
    }
    return new Uint8Array(await new Blob(parts).arrayBuffer());
  }
  function validSDP(sdp) {
    if (
      typeof sdp !== "string" ||
      !sdp.startsWith("v=0\r\n") ||
      sdp.length > maxBytes ||
      sdp.includes("\0")
    )
      return false;
    const kinds = sdp.match(/^m=\w+/gm) || [];
    return (
      kinds.length === 3 &&
      ["m=audio", "m=video", "m=application"].every((k) => kinds.includes(k)) &&
      /^a=fingerprint:sha-256 /im.test(sdp) &&
      /^a=ice-ufrag:/m.test(sdp) &&
      /^a=candidate:/m.test(sdp) &&
      (sdp.match(/^a=candidate:/gm) || []).length <= 96
    );
  }
  async function encode(desc, key, until) {
    if (!validSDP(desc.sdp))
      throw Error(
        "Нет сетевого адреса для прямой связи. Попробуйте другую сеть или настройте TURN у ведущего.",
      );
    const bytes = await transform(
      new TextEncoder().encode(JSON.stringify([key, until, desc.sdp])),
      true,
    );
    return (
      (desc.type === "offer" ? "ANI1." : "ANS1.") +
      btoa(String.fromCharCode(...bytes))
        .replaceAll("+", "-")
        .replaceAll("/", "_")
        .replace(/=+$/, "")
    );
  }
  async function decode(input, type) {
    if (typeof input !== "string" || input.length > 65536) throw bad();
    const code = input.replace(/\s+/g, "");
    if (
      !code.startsWith(type === "offer" ? "ANI1." : "ANS1.") ||
      !/^[\w-]+$/.test(code.slice(5))
    )
      throw bad();
    let data;
    try {
      const raw = atob(code.slice(5).replaceAll("-", "+").replaceAll("_", "/"));
      data = JSON.parse(
        new TextDecoder("utf-8", { fatal: true }).decode(
          await transform(
            Uint8Array.from(raw, (c) => c.charCodeAt(0)),
            false,
          ),
        ),
      );
    } catch {
      throw bad();
    }
    if (!Array.isArray(data) || data.length !== 3) throw bad();
    const [key, until, sdp] = data;
    if (
      typeof key !== "string" ||
      !/^[a-f0-9]{32}$/.test(key) ||
      !Number.isSafeInteger(until) ||
      !validSDP(sdp)
    )
      throw bad();
    if (until < Date.now() || until > Date.now() + lifetime + 120000)
      throw Error(
        "Срок действия кода истёк. Проверьте часы и запросите новый код.",
      );
    return { key, until, description: { type, sdp } };
  }
  async function local(pc, desc, signal) {
    signal.throwIfAborted();
    await pc.setLocalDescription(desc);
    signal.throwIfAborted();
    if (pc.iceGatheringState !== "complete")
      await new Promise((resolve, reject) => {
        const timer = setTimeout(done, 7500);
        function check() {
          if (pc.iceGatheringState === "complete") done();
        }
        function done() {
          clearTimeout(timer);
          pc.removeEventListener("icegatheringstatechange", check);
          signal.removeEventListener("abort", done);
          if (signal.aborted) reject(signal.reason);
          else resolve();
        }
        pc.addEventListener("icegatheringstatechange", check);
        signal.addEventListener("abort", done, { once: true });
        check();
      });
    signal.throwIfAborted();
    return pc.localDescription;
  }
  function send(channel, value) {
    if (channel?.readyState !== "open" || channel.bufferedAmount > 64000)
      return false;
    try {
      channel.send(JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  }
  function parse(value, max = 2048) {
    if (typeof value !== "string" || value.length > max) return null;
    try {
      const item = JSON.parse(value);
      return item && typeof item === "object" && !Array.isArray(item)
        ? item
        : null;
    } catch {
      return null;
    }
  }
  const clean = (v, n) =>
    typeof v === "string"
      ? v
          .replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, " ")
          .trim()
          .slice(0, n)
      : "";
  async function copy(input) {
    input.focus();
    input.select();
    try {
      await navigator.clipboard.writeText(input.value);
      return true;
    } catch {
      try {
        return document.execCommand("copy");
      } catch {
        return false;
      }
    }
  }
  return { id, lifetime, encode, decode, local, parse, send, clean, copy };
}

export function directHost(pc, emit, report) {
  const tools = pairTools(),
    key = tools.id(),
    until = Date.now() + tools.lifetime,
    abort = new AbortController(),
    channel = pc.createDataChannel("anikai-1");
  let closed = false,
    accepted = false,
    busy = false,
    state = null,
    online = false,
    control = false,
    voiceControl = false,
    lastCommand = 0,
    lastChat = 0,
    wait = 0,
    duration = 0;
  const chat = [];
  const reactions = [];
  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(wait);
    clearTimeout(duration);
    abort.abort();
    channel.close();
    pc.close();
  }
  function stop(reason) {
    if (!closed) {
      close();
      emit({ cmd: "ended", reason });
    }
  }
  function push() {
    if (!state || !online || closed) return;
    tools.send(channel, { view: { ...state, voiceControl }, control, chat, reactions });
  }
  function say(name, text) {
    text = tools.clean(text, 240);
    if (!text) return;
    chat.push({ name, text });
    if (chat.length > 25) chat.shift();
    emit({ cmd: "chat", chat });
    push();
  }
  function react(name, emoji) {
    if (!new Set(["👍", "❤️", "😂", "👏", "😮"]).has(emoji)) return false;
    const item = { name: tools.clean(name, 24) || "Гость", emoji, id: Date.now() + Math.random() };
    reactions.push(item);
    if (reactions.length > 24) reactions.shift();
    emit({ cmd: "reaction", reaction: item });
    push();
    return true;
  }
  channel.onopen = () => {
    if (closed || !accepted) return;
    online = true;
    clearTimeout(wait);
    report("connected");
    push();
  };
  channel.onclose = () =>
    stop("Прямая связь завершена. Для нового подключения создайте новый код.");
  pc.onconnectionstatechange = () => {
    if (closed) return;
    if (pc.connectionState === "failed")
      stop(
        "Не удалось установить прямую связь. Проверьте сеть или настройте TURN.",
      );
    if (online && pc.connectionState === "disconnected") report("disconnected");
    if (online && pc.connectionState === "connected") report("connected");
  };
  channel.onmessage = ({ data }) => {
    if (!online || closed) return;
    const m = tools.parse(data),
      now = Date.now();
    if (!m) return;
    if (m.cmd === "leave") return stop("Гость вышел из комнаты.");
    if (m.cmd === "chat") {
      if (now - lastChat >= 250) {
        lastChat = now;
        say("Гость", m.text);
      }
      return;
    }
    if (m.cmd === "reaction") {
      if (now - lastChat >= 250) {
        lastChat = now;
        react("Гость", m.emoji);
      }
      return;
    }
    if (!state || now - lastCommand < 150) return;
    let event;
    if (
      m.cmd === "voice" &&
      voiceControl &&
      m.media === state.media &&
      Number.isInteger(m.track) &&
      m.track >= 0 &&
      m.track < state.tracks.length
    )
      event = { cmd: "voice", track: m.track, media: m.media };
    else if (
      control &&
      m.cmd === "seek" &&
      m.media === state.media &&
      Number.isFinite(m.time) &&
      m.time >= 0 &&
      m.time <= state.duration &&
      state.duration > 0
    )
      event = { cmd: "seek", time: m.time, media: m.media };
    else if (control && ["play", "pause", "forward", "back"].includes(m.cmd))
      event = { cmd: m.cmd };
    if (event) {
      lastCommand = now;
      emit(event);
    }
  };
  return {
    close,
    async offer(enabled) {
      control = !!enabled;
      const description = await tools.local(
        pc,
        await pc.createOffer(),
        abort.signal,
      );
      const code = await tools.encode(description, key, until);
      abort.signal.throwIfAborted();
      wait = setTimeout(
        () => stop("Код истёк. Создайте новый код."),
        until - Date.now(),
      );
      const expires = Date.now() + 14400000;
      duration = setTimeout(() => stop("Время комнаты истекло."), 14400000);
      return {
        internet: true,
        live: true,
        direct: true,
        control,
        voiceControl: false,
        until: expires,
        url: code,
      };
    },
    async accept(code) {
      if (closed || busy || accepted)
        throw Error("Создайте новый код подключения.");
      busy = true;
      try {
        const reply = await tools.decode(code, "answer");
        if (reply.key !== key || reply.until !== until)
          throw Error("Ответ относится к другой комнате.");
        abort.signal.throwIfAborted();
        accepted = true;
        try {
          await pc.setRemoteDescription(reply.description);
        } catch {
          accepted = false;
          throw Error("Не удалось прочитать ответ гостя. Проверьте код.");
        }
        if (!closed && !online) {
          clearTimeout(wait);
          report("connecting");
          wait = setTimeout(
            () =>
              stop(
                "Нет прямого соединения. Попробуйте другую сеть или настройте TURN.",
              ),
            40000,
          );
        }
      } finally {
        busy = false;
      }
    },
    async invoke(cmd, data) {
      if (closed) return false;
      if (cmd === "control") control = data === true;
      else if (cmd === "voiceControl") voiceControl = data === true;
      else if (cmd === "say") {
        say("Ведущий", data);
        return true;
      } else if (cmd === "reaction") {
        return react("Ведущий", data);
      } else if (cmd === "state") {
        // Explicit projection prevents unintended sharing of source/playlist fields.
        const {
          title,
          episode,
          media,
          track,
          tracks,
          time,
          duration,
          paused,
          speed,
        } = data;
        state = {
          title: tools.clean(title, 160),
          episode,
          media,
          track,
          time,
          duration,
          paused,
          speed,
          tracks: tracks
            .slice(0, 32)
            .map((v, i) => tools.clean(v, 40) || "Дорожка " + (i + 1)),
        };
      } else return false;
      push();
      return true;
    },
  };
}
