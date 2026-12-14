const HOME='https://ru.yummy-ani.me/';
const CATALOG=new URL('catalog',HOME).href;
const hosts=new Set(['ru.yummy-ani.me','ru.yummyani.me']);
function isYummy(url){try{const u=new URL(url);return u.protocol==='https:'&&hosts.has(u.hostname)&&!u.username&&!u.password&&!u.port}catch{return false}}
function createYummy({BrowserWindow,dialog,parent,initial}){
 const window=new BrowserWindow({width:1320,height:850,minWidth:750,minHeight:550,title:'ANIKAI — YummyAnime',backgroundColor:'#101018',parent,autoHideMenuBar:true,webPreferences:{partition:'persist:anikai-yummy',sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true}});
 const wc=window.webContents;
 require('./fullscreen.cjs').configureFullscreen(window,isYummy);
 wc.setWindowOpenHandler(({url})=>{if(isYummy(url))void window.loadURL(url).catch(()=>{});return {action:'deny'}});
 wc.on('will-navigate',(e,url)=>{if(!isYummy(url))e.preventDefault()});
 wc.on('will-redirect',(e,url,_inPlace,isMainFrame)=>{if(isMainFrame!==false&&!isYummy(url))e.preventDefault()});
 const session=wc.session;const denyDownload=e=>e.preventDefault();session.on('will-download',denyDownload);window.once('closed',()=>session.removeListener('will-download',denyDownload));
 wc.on('before-input-event',(e,input)=>{if(input.type!=='keyDown')return;if(input.key==='F5'||(input.control&&input.key.toLowerCase()==='r')){e.preventDefault();wc.reload()}else if(input.alt&&input.key==='ArrowLeft'&&wc.navigationHistory.canGoBack()){e.preventDefault();wc.navigationHistory.goBack()}});
 void window.loadURL(isYummy(initial)?initial:CATALOG).catch(()=>{if(!window.isDestroyed()){dialog.showErrorBox('YummyAnime','Не удалось открыть каталог. Проверьте доступность сайта и подключение к интернету.');window.close()}});
 return window;
}
module.exports={HOME,CATALOG,isYummy,createYummy};
