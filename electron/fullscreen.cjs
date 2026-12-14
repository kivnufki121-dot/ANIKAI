// Grant only gesture-based HTML fullscreen in the expected top-level window.
function configureFullscreen(win, trusted) {
 const wc=win.webContents;
 const allow=(sender,permission)=>permission==='fullscreen' && sender===wc && trusted(wc.getURL());
 wc.session.setPermissionRequestHandler((sender,permission,callback)=>callback(allow(sender,permission)));
 wc.session.setPermissionCheckHandler((sender,permission)=>allow(sender,permission));
 let htmlFullscreen=false;
 win.on('enter-html-full-screen',()=>{htmlFullscreen=true});
 win.on('leave-html-full-screen',()=>{htmlFullscreen=false});
 wc.on('before-input-event',(event,input)=>{
  if(input.type!=='keyDown'||input.isAutoRepeat||input.key!=='F11'||input.control||input.alt||input.meta)return;
  if(!trusted(wc.getURL())||htmlFullscreen)return;
  event.preventDefault();win.setFullScreen(!win.isFullScreen());
 });
}
module.exports={configureFullscreen};
