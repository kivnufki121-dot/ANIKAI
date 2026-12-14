// Calendar data is a broadcast estimate, not evidence that a dubbed video exists.
function normalizeCalendar(rows,now=Date.now()){
 if(!Array.isArray(rows))throw Error('INVALID_CALENDAR');
 const seen=new Set(),out=[];
 for(const row of rows.slice(0,2000)){
  const a=row?.anime,ordinal=row?.next_episode,date=row?.next_episode_at;
  if(!Number.isSafeInteger(a?.id)||a.id<1||!Number.isSafeInteger(ordinal)||ordinal<1||typeof date!=='string'||!/(?:Z|[+-]\d\d:\d\d)$/.test(date))continue;
  const ms=Date.parse(date);if(!Number.isFinite(ms)||ms<now-86400000||ms>now+90*86400000)continue;
  const key=a.id+':'+ordinal;if(seen.has(key))continue;seen.add(key);
  out.push({anime:{id:a.id,russian:typeof a.russian==='string'?a.russian.slice(0,250):'',name:typeof a.name==='string'?a.name.slice(0,250):'',image:{original:typeof a.image?.original==='string'?a.image.original:''},episodes:Number.isSafeInteger(a.episodes)?a.episodes:0,kind:typeof a.kind==='string'?a.kind:'',status:'ongoing'},ordinal,at:new Date(ms).toISOString()});
 }
 return out.sort((a,b)=>a.at.localeCompare(b.at));
}
function createCalendar(fetcher=globalThis.fetch){let cached=null,at=0,pending=null;return async()=>{if(cached&&Date.now()-at<120000)return {items:cached,updatedAt:at};if(pending)return pending;pending=(async()=>{const r=await fetcher('https://shikimori.io/api/calendar?censored=true',{headers:{Accept:'application/json','User-Agent':'ANIKAI Desktop/5.0'},signal:AbortSignal.timeout(10000),redirect:'error'});if(!r.ok)throw Error('CALENDAR_HTTP_'+r.status);cached=normalizeCalendar(await r.json());at=Date.now();return {items:cached,updatedAt:at}})();try{return await pending}finally{pending=null}}}
module.exports={normalizeCalendar,createCalendar};
