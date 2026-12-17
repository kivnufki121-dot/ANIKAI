// Required UI and SQLite checks are distinct from optional media diagnostics.
const fs = require("node:fs");
const path = require("node:path");
function bounded(work, ms, label) {
  let timer;
  return Promise.race([
    Promise.resolve().then(work),
    new Promise((_, reject) => {
      timer = setTimeout(
        () => reject(Error(label + ": main-process deadline")),
        ms,
      );
    }),
  ]).finally(() => clearTimeout(timer));
}
const scripts = {
  ui: `(async()=>{for(let i=0;i<80;i++){if(typeof document.getElementById('offlineDemo')?.onclick==='function'&&typeof document.getElementById('offlineHls')?.onclick==='function')return true;await new Promise(r=>setTimeout(r,100))}throw Error('UI handlers not initialized')})()`,
  storage: `(async()=>{const data=await window.anikai.load();if(!data||typeof data!=='object')throw Error('invalid storage data');await window.anikai.store('settings',{smokeMarker:true});const saved=await window.anikai.load();if(saved.settings?.smokeMarker!==true)throw Error('storage round trip failed');return true})()`,
};
function mediaScript(kind) {
  return `(async()=>{const kind=${JSON.stringify(kind)},v=document.getElementById('video');if(!v)throw Error('Video element missing');const id={webm:'offlineDemo',hls:'offlineHls',dash:'offlineDash'}[kind];const wait=async(f,label)=>{for(let i=0;i<65;i++){if(v.error)throw Error(label+': media error '+v.error.code+' '+v.error.message);if(f())return;await new Promise(r=>setTimeout(r,100))}throw Error(label+': timeout')};if(kind==='hls'&&!(typeof window.Hls==='function'&&window.Hls.isSupported()))throw Error('HLS.js or MSE unavailable');try{v.muted=true;document.getElementById(id).click();await wait(()=>v.readyState>=2&&v.videoWidth>0,kind+' load');const before=v.currentTime;await v.play();await wait(()=>v.currentTime>before+0.3,kind+' playback');return {decoded:v.videoWidth>0,time:v.currentTime,levels:document.getElementById('quality').options.length-1}}finally{v.pause()}})()`;
}
const audioScript = `(async () => {
  const v = document.querySelector("#video"), a = document.querySelector("#audio");
  const ready = async (test, step) => {
    for(let i=0; i<65; i++) {
      if(v.error) throw Error("MKV " + step + " error " + v.error.code);
      if(test()) return;
      await new Promise(resolve=>setTimeout(resolve,80));
    }
    throw Error("MKV " + step + " timed out");
  };
  try {
    v.muted = true;
    document.querySelector("#offlineAudio").click();
    await ready(()=>v.readyState>=2 && v.videoWidth && v.audioTracks?.length===2 && a.options.length===2, "tracks");
    await v.play();
    await ready(()=>v.currentTime>0.15,"start");
    const t = v.currentTime;
    a.value="1";
    a.dispatchEvent(new Event("change"));
    await ready(()=>v.currentTime>t+0.25 && v.audioTracks[1].enabled && !v.audioTracks[0].enabled,"switch");
    return {count:v.audioTracks.length, switched:true};
  } finally { v.pause(); }
})()`;
async function smoke(win, app, options = {}) {
  const log =
    process.env.ANIKAI_SMOKE_REPORT ||
    path.join(app.getPath("userData"), "smoke-result.json");
  const r = {
    ok: false,
    ui: false,
    storage: false,
    decoded: false,
    time: 0,
    hls: false,
    localHlsDecoded: false,
    localHlsLevels: 0,
    dashDecoded: false,
    dashLevels: 0,
    audioTracks: 0,
    audioSwitched: false,
    complete: false,
    stage: "start",
    errors: {},
  };
  const save = () => fs.writeFileSync(log, JSON.stringify(r, null, 2));
  const phase = async (name, script, ms) => {
    r.stage = name;
    save();
    console.log("SMOKE PHASE:", name);
    return bounded(
      () => win.webContents.executeJavaScript(script, true),
      ms,
      name,
    );
  };
  const limits = { ui: 10000, storage: 5000, media: 10000, ...options.limits };
  try {
    save();
    for (const name of ["ui", "storage"]) {
      try {
        r[name] = (await phase(name, scripts[name], limits[name])) === true;
        if (!r[name]) throw Error(name + " returned false");
      } catch (e) {
        r.errors[name] = String(e);
        return;
      }
    }
    r.ok = true;
    save();
    const sample = path.join(
      options.distDir || path.resolve(__dirname, "../dist"),
      "audio-test.mkv",
    );
    const cases = ["webm", "hls", "dash"];
    if (fs.existsSync(sample)) cases.push("mkv");
    for (const kind of cases) {
      if (
        kind === "dash" &&
        !fs.existsSync(
          path.join(
            options.distDir || path.resolve(__dirname, "../dist"),
            "dash.all.min.js",
          ),
        )
      ) {
        r.errors.dash = "Skipped: optional dash.js not installed";
        save();
        continue;
      }
      try {
        if (kind === "mkv") {
          const result = await phase(kind, audioScript, limits.media);
          r.audioTracks = result?.count || 0;
          r.audioSwitched = result?.switched === true;
          if (!r.audioSwitched) throw Error("Could not switch MKV audio");
          continue;
        }
        const x = await phase(kind, mediaScript(kind), limits.media);
        if (!x?.decoded) throw Error("No decoded frame");
        if (kind === "webm") {
          r.decoded = true;
          r.time = x.time;
        } else if (kind === "hls") {
          r.hls = true;
          r.localHlsDecoded = true;
          r.localHlsLevels = x.levels;
        } else {
          r.dashDecoded = true;
          r.dashLevels = x.levels;
        }
      } catch (e) {
        r.errors[kind] = String(e);
        if (String(e).includes("main-process deadline")) {
          r.errors.media =
            "Remaining media checks skipped after unresponsive phase";
          break;
        }
      } finally {
        save();
      }
    }
  } catch (e) {
    r.ok = false;
    r.errors.internal = String(e);
  } finally {
    r.complete = true;
    r.stage = "finished";
    try {
      save();
    } catch (e) {
      console.error("SMOKE REPORT WRITE FAILED:", String(e));
      app.exit(1);
      return;
    }
    app.exit(r.ok && r.ui && r.storage ? 0 : 1);
  }
}
module.exports = { smoke, bounded };
