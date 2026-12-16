// Real Electron host + isolated guest. Uses only synthetic test media.
// By default the guest page and signaling stay on loopback.
const { app, BrowserWindow, dialog } = require("electron");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const useInternet = process.argv.includes("--test-public-link");
if (!process.argv.includes("--smoke-test"))
  throw Error("Run in a temporary Electron profile");
if (useInternet && process.env.ANIKAI_ROOM_RESULT) {
  const write = (...args) => {
    const line = args
      .map((a) => (typeof a === "string" ? a : JSON.stringify(a)))
      .join(" ");
    if (
      /^(FAIL |PASS |Room diagnostic|Host UI|Guest UI)/.test(line) &&
      !line.includes("://")
    )
      require("node:fs").appendFileSync(
        process.env.ANIKAI_ROOM_RESULT,
        line + "\n",
      );
  };
  console.log = console.error = write;
  console.log("Room diagnostic starting");
}
// Report connector errors without retaining connection identifiers or invitation URLs.
if (useInternet) {
  const proc = require("node:child_process"),
    original = proc.spawn;
  proc.spawn = (...args) => {
    const child = original(...args);
    if (!String(args[0]).endsWith("cloudflared.exe")) return child;
    for (const pipe of [child.stderr, child.stdout]) {
      require("node:readline")
        .createInterface({ input: pipe })
        .on("line", (line) => {
          if (
            /ERR|WARN|error|invalid|fail|flag provided|not defined|incorrect|forbidden|HTTP [45]|couldn.t|unable|unexpected|limit exceeded|not supported/i.test(
              line,
            )
          ) {
            console.log(
              "Room diagnostic",
              line
                .replace(
                  /https?:\S+|[\w.-]+\.trycloudflare\.com|\b[\da-f-]{20,}\b|\b[\d.]{7,}\b/gi,
                  "[redacted]",
                )
                .slice(0, 320),
            );
          }
        });
    }
    child.on("exit", (code) => console.log("Room diagnostic exit", code));
    return child;
  };
}
const tunnel = require("../electron/tunnel.cjs");
if (!useInternet)
  tunnel.openTunnel = async (port) => "http://127.0.0.1:" + port;
dialog.showMessageBox = async () => ({ response: 1 });
let guest;
const guests = [];
const group = !useInternet && process.argv.includes("--four-viewers");
const get = (win, expr) =>
  win.webContents.executeJavaScript(
    "(async()=>{const $=id=>document.getElementById(id), v=$('video');return (" +
      expr +
      ")})()",
    true,
  );
async function wait(win, expr, label, limit = 16000) {
  const until = Date.now() + limit;
  while (Date.now() < until) {
    if (await get(win, expr)) return;
    await delay(120);
  }
  throw Error("Timeout at " + label);
}
const guestName = "Guest-" + randomUUID().slice(0, 8);
const smoke = require("../electron/smoke.cjs");
smoke.smoke = async function (host) {
  let phase = "initialization";
  const timeout = setTimeout(
    () => {
      console.error("FAIL timeout", phase);
      app.exit(1);
    },
    process.env.ANIKAI_REMOTE_TEST ? 280000 : 130000,
  );
  try {
    await wait(host, "$('offlineDemo')", "app");
    await get(host, "$('offlineDemo').click()");
    await wait(host, "v.readyState>=2", "playback");
    await get(host, "(v.loop=true,v.play())");
    await wait(host, "v.currentTime>0.15", "clock");
    await get(host, "$('watchParty').click()");
    const click = (label) =>
      get(
        host,
        '[...$("connect").querySelectorAll("button")].find(b=>b.textContent===' +
          JSON.stringify(label) +
          ").click()",
      );
    await click("Через интернет");
    await get(
      host,
      'document.querySelector("#connect input[aria-label^=Гости]").click()',
    );
    await click("Создать комнату");
    phase = "open";
    await wait(
      host,
      'document.querySelector("#connect input[readonly]").value || document.querySelector(".room-warning").textContent',
      "invite",
      70000,
    );
    const url = await get(
      host,
      'document.querySelector("#connect input[readonly]").value',
    );
    if (!url) throw Error("Room unavailable");
    assert.ok(url.startsWith(useInternet ? "https://" : "http://127.0.0.1:"));
    if (useInternet && process.env.ANIKAI_REMOTE_TEST) {
      phase = "second computer";
      const fs = require("node:fs"),
        path = require("node:path"),
        crypto = require("node:crypto");
      const dir = process.env.ANIKAI_REMOTE_TEST;
      const key = fs.readFileSync(path.join(dir, "public.pem"));
      const ciphertext = crypto.publicEncrypt(
        { key, oaepHash: "sha256" },
        Buffer.from(JSON.stringify([url, guestName])),
      );
      for (let i = 0; i < 5; i++) {
        try {
          const check = await fetch(new URL(url).origin, {
            signal: AbortSignal.timeout(6000),
            redirect: "error",
          });
          console.log("Room diagnostic host HTTP", check.status);
          if (check.ok && (await check.text()).includes('id="join"')) break;
        } catch (e) {
          console.log("Room diagnostic host result", e.cause?.code || e.name);
        }
        await delay(1200);
      }
      fs.writeFileSync(path.join(dir, "invite.bin"), ciphertext);
      await wait(
        host,
        'document.querySelector(".room-roster").innerText.includes("' +
          guestName +
          '")',
        "remote request",
        125000,
      );
      await click("Впустить");
      console.log("PASS remote request");
      phase = "remote controls";
      await wait(host, "v.paused", "remote pause", 65000);
      await wait(host, "!v.paused", "remote resume", 40000);
      await wait(
        host,
        'document.querySelector(".chat-scroll").innerText.includes("confirmed")',
        "remote chat",
        40000,
      );
      const fallback = await get(
        host,
        'document.querySelector(".chat-scroll").innerText.includes("fallback")',
      );
      await click("Отключить");
      await delay(5000);
      await click("Закрыть комнату");
      console.log("PASS remote check", fallback ? "local copies" : "WebRTC");
      return;
    }
    for (let i = 0; i < (group ? 4 : 1); i++) {
      const name = group ? "Зритель " + (i + 1) : guestName;
      guest = new BrowserWindow({
        show: false,
        width: 390,
        height: 844,
        webPreferences: {
          partition: "guest-" + randomUUID(),
          contextIsolation: true,
          sandbox: true,
          nodeIntegration: false,
          backgroundThrottling: false,
        },
      });
      guests.push(guest);
      guest.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
      phase = "guest page";
      for (let i = 0; i < 7; i++) {
        try {
          await guest.loadURL(url);
          if (await get(guest, "!!$('join')")) break;
        } catch {}
        await delay(1100);
      }
      assert.ok(await get(guest, "!!$('join')"));
      assert.ok(
        await get(
          guest,
          "document.documentElement.scrollWidth <= innerWidth+1",
        ),
      );
      console.log(
        "PASS guest page on " + (useInternet ? "public HTTPS" : "loopback"),
      );
      await get(guest, '($("name").value="' + name + '",$("join").click())');
      phase = "admission";
      await wait(
        host,
        'document.querySelector(".room-roster").innerText.includes("' +
          name +
          '")',
        "request",
      );
      assert.ok(await get(guest, '$("session").hidden && !v.srcObject'));
      await click("Впустить");
      phase = "media";
      await wait(
        guest,
        "v.readyState>=2&&v.videoWidth>0&&v.srcObject?.getAudioTracks().length===1",
        "receiving tracks",
        22000,
      );
      await get(guest, "v.play()");
      await wait(
        guest,
        "v.currentTime>.25&&v.getVideoPlaybackQuality().totalVideoFrames>1",
        "real frames",
      );
      assert.ok(
        await get(guest, "document.documentElement.scrollWidth<=innerWidth+1"),
      );
      console.log("PASS WebRTC audio and video, mobile viewport");
    }
    if (group) {
      phase = "four viewers";
      await Promise.all(
        guests.map((g) =>
          wait(g, '$("count").textContent.includes("4")', "4 viewers"),
        ),
      );
      const snapshots = await Promise.all(
        guests.map((g) =>
          get(g, "v.getVideoPlaybackQuality().totalVideoFrames"),
        ),
      );
      await delay(1200);
      for (let i = 0; i < 4; i++) {
        assert.ok(
          (await get(
            guests[i],
            "v.getVideoPlaybackQuality().totalVideoFrames",
          )) > snapshots[i],
        );
        assert.equal(
          await get(guests[i], "v.srcObject.getAudioTracks().length"),
          1,
        );
      }
      console.log("PASS four simultaneous picture and audio streams");
      await get(
        guests[2],
        '($("text").value="Четверо",$("send").requestSubmit())',
      );
      await Promise.all(
        guests.map((g) =>
          wait(
            g,
            '$("messages").textContent.includes("Четверо")',
            "group chat",
          ),
        ),
      );
    }
    guest = guests[0];
    phase = "native guest controls";
    const allPaused = (paused) =>
      Promise.all(
        guests.map((g) =>
          wait(g, "v.paused === " + paused, "room players paused = " + paused),
        ),
      );
    await get(guest, "v.pause()");
    await wait(host, "v.paused", "native pause");
    await allPaused(true);
    await delay(1300);
    assert.ok(await get(host, "v.paused"));
    await get(guest, "v.play()");
    await wait(host, "!v.paused", "native resume");
    await allPaused(false);
    console.log(
      "PASS native guest pause and resume across " + guests.length + " viewers",
    );
    phase = "background and private pause";
    await get(guest, "window.roomPlayer.suspend()");
    await delay(1300);
    assert.ok(await get(guest, "v.paused"));
    assert.ok(await get(host, "!v.paused"));
    await get(guest, "window.roomPlayer.resume()");
    await allPaused(false);
    await get(host, "$('guestControl').click()");
    await Promise.all(
      guests.map((g) =>
        wait(
          g,
          '$("controls").hidden && !$("personal").hidden',
          "restrict guests",
        ),
      ),
    );
    await get(guest, "v.pause()");
    await delay(1900);
    assert.ok(
      await get(
        guest,
        'v.paused && $("rights").textContent.includes("только у вас")',
      ),
    );
    for (const other of [host, ...guests.slice(1)])
      assert.ok(await get(other, "!v.paused"));
    await get(guest, '$("personal").click()');
    await allPaused(false);
    await get(host, "$('guestControl').click()");
    await wait(guest, '!$("controls").hidden', "enable guests");
    console.log("PASS background and private pause, live permission changes");
    phase = "controls";
    await get(guest, 'document.querySelector("[data-cmd=pause]").click()');
    await wait(host, "v.paused", "pause");
    await delay(450);
    await get(guest, 'document.querySelector("[data-cmd=play]").click()');
    await wait(host, "!v.paused", "resume");
    await delay(410);
    await get(guest, '($("text").value="Привет",$("send").requestSubmit())');
    await wait(
      host,
      'document.querySelector(".chat-scroll").innerText.includes("Привет")',
      "chat",
    );
    await click("Отключить");
    await wait(guest, '$("session").hidden && !v.srcObject', "revocation");
    console.log("PASS pause, resume, chat and revocation");
    if (group) {
      await Promise.all(
        guests
          .slice(1)
          .map((g) =>
            wait(
              g,
              '$("count").textContent.includes("3") && !!v.srcObject && !v.paused',
              "others stay connected",
            ),
          ),
      );
      console.log("PASS group chat, disconnect one and preserve other three");
    }

    await click("Закрыть комнату");
    await wait(
      host,
      'document.querySelector("#connect input[readonly]").value===""',
      "closed",
    );
    if (group) {
      await Promise.all(
        guests
          .slice(1)
          .map((g) =>
            wait(
              g,
              '$("session").hidden && !v.srcObject',
              "all stopped",
              25000,
            ),
          ),
      );
      console.log("PASS all viewers stopped");
    }
    console.log("PASS internet-room checks");
  } catch (e) {
    console.error(
      "FAIL",
      phase,
      String(e.message).split("https:")[0].slice(0, 120),
    );
    try {
      console.error(
        "Host UI",
        await get(
          host,
          '[...document.querySelectorAll(".room-warning,.room-roster,.room-status")].map(e=>e.innerText.slice(0,140))',
        ),
      );
      if (guest)
        console.error(
          "Guest UI",
          await get(
            guest,
            '[$("state")?.textContent,$("info")?.textContent,v?.readyState,v?.videoWidth,v?.currentTime]',
          ),
        );
    } catch {}
    process.exitCode = 1;
  } finally {
    clearTimeout(timeout);
    try {
      await get(host, 'window.anikai.room("end")');
    } catch {}
    for (const g of guests) if (!g.isDestroyed()) g.destroy();
    app.exit(process.exitCode || 0);
  }
};
require("../electron/main.cjs");
