// Only the live, trusted top-level application renderer can change power state.
function trustedFrame(event,win,entry){
 try{return !!win&&!win.isDestroyed()&&!win.webContents.isDestroyed()&&event.sender===win.webContents&&!!event.senderFrame&&event.senderFrame===win.webContents.mainFrame&&event.senderFrame.url===entry}catch{return false}
}
function createAwakeController({powerSaveBlocker,getWindow,entry,smokeMode=false}){
 let blocker=null,closing=false;
 function set(on){if(typeof on!=='boolean')return false;if(on&&blocker===null&&!closing&&!smokeMode)blocker=powerSaveBlocker.start('prevent-display-sleep');if(!on&&blocker!==null){const id=blocker;blocker=null;powerSaveBlocker.stop(id)}return true}
 function handle(event,on){if(closing||!trustedFrame(event,getWindow(),entry)||typeof on!=='boolean')return false;return set(on)}
 function close(){closing=true;set(false)}
 return {set,handle,close};
}
module.exports={trustedFrame,createAwakeController};
