// Native tray lifecycle; the default close behavior remains unchanged.
function createSystemTray({app,win,Tray,Menu,icon,enabled,requestPause}) {
 let tray=null,quitting=false,hidden=false;
 function show(){if(win.isDestroyed())return;hidden=false;if(win.isMinimized())win.restore();win.show();win.focus()}
 function destroy(){if(tray){tray.destroy();tray=null}}
 function sync(){if(quitting)return;if(enabled()){
  if(tray)return;
  try{const t=new Tray(icon);tray=t;t.setToolTip('ANIKAI Desktop');t.setContextMenu(Menu.buildFromTemplate([{label:'Открыть ANIKAI',click:show},{type:'separator'},{label:'Выйти из ANIKAI',click:()=>{quitting=true;app.quit()}}]));t.on('click',show)}catch{destroy()}
 }else{if(hidden)show();destroy()}}
 function close(event){if(quitting||!enabled()||!tray)return;event.preventDefault();requestPause();hidden=true;win.hide()}
 win.on('close',close);app.on('before-quit',()=>{quitting=true;destroy()});win.on('closed',destroy);
 sync();return {sync,show,quit(){quitting=true;app.quit()}};
}
module.exports={createSystemTray};
