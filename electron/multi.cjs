// Merge only high-confidence one-to-one matches. No fuzzy cross-season guessing.
const norm=v=>String(v||'').normalize('NFKC').toLowerCase().replace(/ё/g,'е').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const names=a=>[a.russian,a.name].map(norm).filter(Boolean);
const year=a=>String(a.aired_on||'').slice(0,4);
const kind=a=>a.kind==='tv_special'?'special':a.kind;
function match(a,b){const x=Number.isSafeInteger(a.id)?a.id:a.shikimoriId,y=Number.isSafeInteger(b.id)?b.id:b.shikimoriId;if(Number.isSafeInteger(x)&&x>0&&Number.isSafeInteger(y)&&y>0)return x===y;if(!/^\d{4}$/.test(year(a))||year(a)!==year(b)||!kind(a)||kind(a)!==kind(b))return false;if(a.episodes>0&&b.episodes>0&&a.episodes!==b.episodes)return false;return names(a).some(n=>names(b).includes(n));}
function uniqueMatch(a,arr){const id=x=>Number.isSafeInteger(x.id)?x.id:x.shikimoriId;let exact=Number.isSafeInteger(id(a))&&id(a)>0?arr.filter(b=>id(b)===id(a)):[];let found=exact.length?exact:arr.filter(b=>match(a,b));return found.length===1?found[0]:null}
function merge(shiki,libria){let used=new Set();let list=shiki.map(a=>{let b=uniqueMatch(a,libria);if(!b||uniqueMatch(b,shiki)!==a)return a;used.add(b.id);return {...a,linkedLibria:b.providerId,providers:['Shikimori','AniLiberty']}});return list.concat(libria.filter(b=>!used.has(b.id)));}
function createMulti(shiki,libria){return {async editions(id){
  const original=await libria.details(id);
  const key=original?.anime?.shikimoriId;
  if(!Number.isSafeInteger(key)||key<=0||original.anime.providerId!==id||original.anime.playbackRestricted)return original;
  const candidates=new Map();let partial=false;
  for(const search of [...new Set([original.anime.russian,original.anime.name].filter(Boolean))].slice(0,2)){
    for(let page=1;page<=2;page++){
      try{const r=await libria.catalog({search,limit:30,page});for(const a of r.list)if(a.shikimoriId===key&&Number.isSafeInteger(a.providerId)&&a.providerId>0&&a.providerId!==id&&!a.playbackRestricted)candidates.set(a.providerId,a);if(!r.hasMore)break;if(page===2)partial=true;}catch{partial=true;break;}
    }
  }
  const ids=[...candidates.keys()].slice(0,3);
  const results=await Promise.allSettled(ids.map(i=>libria.details(i)));
  const extra=results.flatMap((r,i)=>r.status==='fulfilled'&&r.value?.anime?.shikimoriId===key&&r.value.anime.providerId===ids[i]&&!r.value.anime.playbackRestricted&&Array.isArray(r.value.episodes)&&r.value.episodes.some(e=>e.sources?.length)?[r.value]:[]);
  return extra.length?combineExactReleases([original,...extra],partial||candidates.size>ids.length||extra.length!==ids.length):{...original,partial:partial||candidates.size>0};
},async catalog(q={}){let [a,b]=await Promise.allSettled([shiki.catalog(q),q.status==='anons'?Promise.resolve({list:[],hasMore:false}):libria.catalog(q)]);let errors=[];if(a.status==='rejected')errors.push('Shikimori недоступен');if(b.status==='rejected')errors.push('AniLiberty недоступен');if(errors.length===2)throw Error(errors.join('; '));let x=a.status==='fulfilled'?a.value:[],y=b.status==='fulfilled'?b.value:{list:[],hasMore:false};return {list:merge(x,y.list),hasMore:x.length>=Number(q.limit||18)||y.hasMore,errors};},async linked(a){if(!a||!Number.isSafeInteger(a.id)||a.id<1)throw Error('Неверный ID Shikimori');let original=await shiki.details(a.id);let queries=[...new Set([original.russian,original.name].filter(Boolean))].slice(0,2);let candidates=new Map(),incomplete=false,answered=false;for(let search of queries){for(let page=1;page<=2;page++){try{let r=await libria.catalog({search,limit:30,page});answered=true;for(let item of r.list)candidates.set(item.id,item);if(!r.hasMore)break;if(page===2)incomplete=true;}catch{incomplete=true;break;}}}if(!answered&&queries.length)throw Error('AniLiberty недоступен');
let exact=[...candidates.values()].filter(x=>x.shikimoriId===a.id&&!x.playbackRestricted);
if(exact.length>1){let selected=exact.slice(0,4);let results=await Promise.allSettled(selected.map(x=>libria.details(x.providerId)));let verified=results.flatMap((r,i)=>r.status==='fulfilled'&&r.value?.anime?.shikimoriId===a.id&&r.value.anime.providerId===selected[i].providerId&&!r.value.anime.playbackRestricted&&Array.isArray(r.value.episodes)?[r.value]:[]);if(!verified.length)return null;return combineExactReleases(verified,incomplete||exact.length>selected.length||verified.length!==selected.length);}
if(!exact.length&&incomplete){candidates.clear();for(let search of queries){let r=await libria.catalog({search,limit:30,page:1,season:year(original),kind:kind(original)});for(let item of r.list)candidates.set(item.id,item);if(r.hasMore)return null;}}
let target=uniqueMatch(original,[...candidates.values()]);if(!target||target.playbackRestricted)return null;let result=await libria.details(target.providerId);if(result?.anime?.playbackRestricted||result?.anime?.shikimoriId&&result.anime.shikimoriId!==a.id||result?.anime?.providerId&&result.anime.providerId!==target.providerId)return null;return result;}}}
// Alternate editions are joined only when each detail response repeats the same exact season ID.
function combineExactReleases(releases,partial=false){let episodes=new Map(),seen=new Set();for(const release of releases){const id=release.anime.providerId,label=String(release.anime.russian||release.anime.name||'Релиз').slice(0,120)+' (#'+id+')';for(const ep of release.episodes){if(!Number.isFinite(ep.ordinal)||ep.ordinal<=0)continue;let row=episodes.get(ep.ordinal)||{ordinal:ep.ordinal,name:ep.name||'',sources:[]};for(const source of ep.sources||[]){if(!source?.id||seen.has(source.id))continue;seen.add(source.id);row.sources.push({...source,name:'AniLiberty · '+label,edition:label});}episodes.set(ep.ordinal,row)}}return {anime:releases[0].anime,matchedReleases:releases.map(x=>x.anime.providerId),partial,episodes:[...episodes.values()].sort((a,b)=>a.ordinal-b.ordinal)}}
module.exports={norm,match,uniqueMatch,merge,createMulti};
