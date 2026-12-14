const net = require("node:net"),
  { randomUUID } = require("node:crypto");
function packet(type, data) {
  const b = Buffer.from(JSON.stringify(data)),
    header = Buffer.alloc(8);
  header.writeUInt32LE(type);
  header.writeUInt32LE(b.length, 4);
  return Buffer.concat([header, b]);
}
function discord() {
  let socket,
    client = "",
    ready = false,
    last = null;
  function stop() {
    socket?.destroy();
    socket = null;
    client = "";
    ready = false;
    last = null;
  }
  function send() {
    if (ready)
      socket.write(
        packet(1, {
          cmd: "SET_ACTIVITY",
          args: { pid: process.pid, activity: last },
          nonce: randomUUID(),
        }),
      );
  }
  function update(id, title, ep) {
    if (!id) {
      stop();
      return;
    }
    if (!/^\d{15,23}$/.test(id) || process.platform !== "win32")
      throw Error("Проверьте Discord Application ID в Windows");
    if (client !== id) stop();
    last = title
      ? {
          details: String(title).slice(0, 100),
          state: "Серия " + Number(ep),
          instance: false,
        }
      : null;
    if (socket) {
      send();
      return;
    }
    if (!last) return;
    client = id;
    ready = false;
    const s = (socket = net.createConnection("\\\\.\\pipe\\discord-ipc-0"));
    s.on("connect", () => s.write(packet(0, { v: 1, client_id: id })));
    let buf = Buffer.alloc(0);
    s.on("data", (chunk) => {
      if (socket !== s) return;
      buf = Buffer.concat([buf, chunk]);
      while (buf.length >= 8) {
        const op = buf.readUInt32LE(),
          n = buf.readUInt32LE(4);
        if (n > 65536) return stop();
        if (buf.length < n + 8) break;
        try {
          const msg = JSON.parse(buf.subarray(8, 8 + n).toString());
          if (op === 3) s.write(packet(4, msg));
          if (op === 2) return stop();
          if (msg.evt === "READY") {
            ready = true;
            send();
          }
        } catch {
          return stop();
        }
        buf = buf.subarray(n + 8);
      }
    });
    s.on("error", () => s.destroy());
    s.on("close", () => {
      if (socket === s) stop();
    });
  }
  return { update, stop };
}
module.exports = { packet, discord };
