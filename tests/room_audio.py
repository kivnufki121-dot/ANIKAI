"""Loopback-only test of real HLS -> host -> WebRTC -> phone playback."""
import json
import mimetypes
import os
import subprocess
import zipfile
from pathlib import Path

root = Path(__file__).resolve().parents[1]
server = """
const {inviteRoom} = require('./electron/internet.cjs');
const events=[];
const room=inviteRoom({mobile:require("node:path").resolve('mobile'),
  ask:async()=>true, send:m=>events.push(m),
  tunnel:async port=>'http://127.0.0.1:'+port});
const input=require("node:readline").createInterface({input:process.stdin});
(async()=>{
  for await (const line of input) {
    const [cmd,data]=JSON.parse(line);
    const value=await room.invoke(cmd,data);
    console.log(JSON.stringify({value,events:events.splice(0)}));
  }
  room.stop();
})();
"""
# Only the Electron IPC boundary and public tunnel are replaced.
local_peer = """
const Peer=window.RTCPeerConnection;
window.RTCPeerConnection=class extends Peer{
  constructor(options){super({...options,iceServers:[]});window.lastPeer=this;}
};
window.diag=async()=>{
  const pc=window.lastPeer;
  if(!pc)return null;
  const stats=await pc.getStats();
  return [pc.signalingState,pc.iceGatheringState,pc.connectionState,Array.from(stats.values()).filter(x=>x.type.includes('candidate')).map(x=>[x.type,x.protocol,x.candidateType,x.state])];
};
"""
bridge = local_peer + """

window.anikai.onRoom=cb=>window.notifyRoom=cb;
window.anikai.room=async(cmd,data)=>{
  if(cmd==='addresses')return ['127.0.0.1'];
  const response=await window.ipc(cmd,data??null);
  if(cmd==='start')window.joinUrl=response.value.url;
  for(const event of response.events)window.notifyRoom(event);
  return response.value;
};
"""
class Room:
    def __init__(self):
        self.process = subprocess.Popen(["node","-e",server],cwd=root,text=True,
                                        stdin=subprocess.PIPE,stdout=subprocess.PIPE)

    def invoke(self, cmd, data):
        self.process.stdin.write(json.dumps([cmd,data])+"\n")
        self.process.stdin.flush()
        response=json.loads(self.process.stdout.readline())
        for event in response['events']:
            if event["cmd"]=="seek":
                print("Guest seek time", event["time"],flush=True)
        return response

    def close(self):
        self.process.stdin.close()
        self.process.wait(timeout=5)

def verify(browser, host, wait):
    guest = browser.new_page(viewport={"width":390,"height":844},is_mobile=True,has_touch=True)
    guest.set_default_timeout(16000)
    guest.on("pageerror", lambda e: print("Guest error", str(e),flush=True))
    if os.getenv("ANIKAI_TEST_APK"):
        apk = zipfile.ZipFile(os.environ["ANIKAI_TEST_APK"])
        def serve(route):
            suffix = route.request.url.split("/")[-1] or "guest.html"
            if suffix == "room":
                return route.continue_()
            route.fulfill(body=apk.read("assets/guest/" + suffix),
                          content_type=mimetypes.guess_type(suffix)[0])
        guest.route("**/*", serve)
    loc=host.locator
    gl=guest.locator
    loc("#watchParty").click()
    loc("#connect").get_by_text("Создать комнату", exact=True).click()
    wait("!!window.joinUrl")
    guest.add_init_script(local_peer)
    guest.goto(host.evaluate("window.joinUrl"))
    gl("#name").fill("Лена")
    gl("#join").tap()
    loc("#connect").get_by_text("Впустить",exact=True).click()
    gl("#roomAudio").wait_for()
    assert gl("#roomTracks button").all_text_contents() == ["AniDub", "AniStar", "StudioBand"]
    assert gl("#roomSeek").is_disabled() and gl("#roomTracks button").first.is_disabled()
    for _ in range(6):
        guest.wait_for_timeout(1600)
        print("peers",host.evaluate("diag()"),guest.evaluate("diag()"),flush=True)
        if gl("video").evaluate("v=>v.videoWidth>0"):break
    guest.wait_for_function("() => document.querySelector('video').videoWidth>0 && !!document.querySelector('video').srcObject?.getAudioTracks().length")
    if gl("#listen").is_visible():
        gl("#listen").tap()
    guest.evaluate("""async()=>{
      const ctx=new AudioContext(), node=ctx.createMediaStreamSource(document.querySelector('video').srcObject);
      const a=ctx.createAnalyser();
      a.fftSize=4096;
      a.smoothingTimeConstant=0;
      node.connect(a);
      await ctx.resume();
      window.tone=()=>{
        const data = new Float32Array(a.frequencyBinCount);
        a.getFloatFrequencyData(data);
        const peak=Math.max(...data);
        return peak < -70 ? 0 : data.indexOf(peak)*ctx.sampleRate/a.fftSize;
      };
    }""")
    guest.wait_for_function("() => Math.abs(window.tone()-800)<25")
    print("PASS guest received the initial 800 Hz track over WebRTC",flush=True)
    loc("#guestVoice").check()
    gl("#roomTracks button:enabled").first.wait_for()
    assert gl("#roomSeek").is_disabled()
    gl("#roomTracks").get_by_text("AniStar").tap()
    wait("document.querySelector('#audio').value==='1'")
    guest.wait_for_function("() => Math.abs(window.tone()-600)<25")
    assert host.evaluate("window.saved.settings.titlePrefs['40748'].voiceTrack") == "StudioBand"
    print("PASS guest switched the broadcast to 600 Hz without overwriting host preferences",flush=True)
    loc("#guestControl").check()
    gl("#roomSeek:enabled").wait_for()
    gl("[data-cmd=pause]").tap()
    gl("#info").filter(has_text="В комнате пауза").wait_for()
    gl("#roomSeek").press("Home")
    wait("document.querySelector('video').currentTime<.5")
    assert gl("#roomSeek").input_value() == "0"
    gl("#roomSeek").press("ArrowRight")
    wait("Math.abs(document.querySelector('video').currentTime-1)<.25")
    guest.wait_for_function("() => document.getElementById('roomPosition').textContent==='0:01'")
    guest.wait_for_function("() => document.getElementById('roomClock').textContent==='Пауза'")
    if os.getenv("ROOM_SHOT"):
        guest.screenshot(path=os.getenv("ROOM_SHOT"),full_page=True)
    for width in [320,360,390,768,1024]:
        guest.set_viewport_size({"width":width,"height":844})
        assert guest.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
    loc("#guestVoice").uncheck()
    gl("#roomTracks button:disabled").first.wait_for()
    assert gl("#roomSeek").is_enabled()
    loc("#guestControl").uncheck()
    gl("#roomSeek:disabled").wait_for()
    loc("#connect").get_by_text("Закрыть комнату",exact=True).click()
    host.keyboard.press("Escape")
    gl("#session").wait_for(state="hidden")
    guest.close()
    print("PASS separate permissions, precise seek, pause, five widths and revocation",flush=True)
