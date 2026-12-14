const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');const root=path.resolve(__dirname,'..');
for(const base of ['', 'direct-app/'])test(`removed API modules and controls (${base||'source'})`,()=>{
 for(const name of ['yummy-api.cjs','yummy-token.cjs','linked-yummy.cjs']) assert.equal(fs.existsSync(path.join(root,base,'electron',name)),false);
 const files=base?['electron/main.cjs','electron/preload.cjs','dist/controller.js','dist/index.html']:['electron/main.cjs','electron/preload.cjs','src/controller.js','src/layout.html'];
 for(const f of files){let s=fs.readFileSync(path.join(root,base,f),'utf8');assert.doesNotMatch(s,/api\.yani\.tv|X-Application|yummyTokenStatus|setYummyToken|clearYummyToken|yummyProbe|yummySearch|yummyDetails|linkedYummy|yummyDialog|findDubs|autoDubs/i,f)}
 const preload=fs.readFileSync(path.join(root,base,'electron/preload.cjs'),'utf8');assert.match(preload,/openYummy/);assert.match(preload,/libriaDetails/);assert.match(preload,/catalogSnapshot/);
});
