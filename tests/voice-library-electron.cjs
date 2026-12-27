"use strict";
// Exercise the installed APIs with synthetic files in an isolated Electron
// profile. Only the two native OS file pickers are substituted.
const { app, dialog } = require("electron");
const fs = require("node:fs/promises");
const path = require("node:path");
const assert = require("node:assert/strict");
if (!process.argv.includes("--smoke-test"))
  throw Error("Isolated profile required");
const guard = setTimeout(() => app.exit(1), 60000);
require("../electron/smoke.cjs").smoke = async function (host) {
  let exit = 1;
  try {
    const dir = path.join(app.getPath("userData"), "Тестовый сезон");
    const guest = path.join(dir, "ANIKAI-Guest.html");
    for (const name of ["AniDub", "AnimeVost"]) {
      await fs.mkdir(path.join(dir, name), { recursive: true });
      await fs.copyFile(
        path.resolve(__dirname, "../public/audio-test.mkv"),
        path.join(dir, name, "01.mkv"),
      );
    }
    dialog.showOpenDialog = async (_owner, opts) => {
      if (opts.properties.includes("openFile"))
        return { canceled: false, filePaths: [path.join(dir, "AniDub", "01.mkv")] };
      assert.deepEqual(opts.properties, ["openDirectory"]);
      return { canceled: false, filePaths: [dir] };
    };
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: guest });
    const result = await host.webContents.executeJavaScript(
      `(async()=>{
      const single=await window.anikai.pickVideo();
      const first=await window.anikai.pickVoiceFolder({total:2});
      const second=await window.anikai.pickVoiceFolder({total:2});
      const [multi]=await window.anikai.pickVideos();
      const repeat=await window.anikai.pickVideo();
      const v=document.createElement("video");
      v.muted=true;
      v.src=first.files[0].url;
      document.body.append(v);
      await v.play();
      const wait=async fn=>{for(let i=0;i<100;i++){if(fn())return;await new Promise(r=>setTimeout(r,60))}throw Error("Playback timeout")};
      await wait(()=>v.currentTime>0 && v.audioTracks?.length===2);
      v.audioTracks[1].enabled=true;v.audioTracks[0].enabled=false;
      await wait(()=>v.currentTime>0.4 && v.audioTracks[1].enabled);
      const width=v.videoWidth;
      v.pause();v.remove();
      const saved=await window.anikai.room("saveGuest");
      return {first,single,multi,repeat,stable:JSON.stringify(first)===JSON.stringify(second),width,saved};
    })()`,
      true,
    );
    assert.deepEqual(result.first.files.map((f) => f.studio).sort(), [
      "AniDub",
      "AnimeVost",
    ]);
    assert.ok(
      result.first.files.every(
        (f) => f.number === 1 && f.url.startsWith("anikai-media://"),
      ),
    );
    assert.ok(result.stable && result.saved && result.width === 320);
    const dub = result.first.files.find((f) => f.studio === "AniDub");
    assert.deepEqual(result.single, { name: "01.mkv", url: dub.url });
    assert.deepEqual(result.repeat, result.single);
    assert.equal(result.multi.url, dub.url);
    assert.notEqual(result.first.files[0].url, result.first.files[1].url);
    assert.ok(!JSON.stringify(result).includes(dir));
    assert.deepEqual(
      await fs.readFile(guest),
      await fs.readFile(path.join(__dirname, "../dist/ANIKAI-Guest.html")),
    );
    console.log(
      "PASS Electron folder picker, stable IDs, actual MKV local playback, track selection and exported guest",
    );
    exit = 0;
  } catch (e) {
    console.error("FAIL Electron folder integration:", e);
  } finally {
    clearTimeout(guard);
    app.exit(exit);
  }
};
require("../electron/main.cjs");
