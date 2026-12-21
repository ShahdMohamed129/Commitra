'use strict';

const DAY=86400000;
const MAX_GRANTS=100;
const MAX_PAGES=5;
const SCAN_KEY='monitor:scan-progress';
const numeric=value=>typeof value==='string' && /^\d{1,24}$/.test(value);
const issueKey=value=>typeof value==='string' && /^[A-Z][A-Z0-9_]{0,63}-\d{1,16}$/.test(value);
const iso=value=>Number.isFinite(Date.parse(value))?new Date(value).toISOString():null;
const dateOnly=date=>date.toISOString().slice(0,10);
const daysUntil=(due,now)=>Math.round((Date.parse(due+'T00:00:00Z')-Date.parse(dateOnly(now)+'T00:00:00Z'))/DAY);
const newer=(a,b)=>Boolean(a && (!b || Date.parse(a)>Date.parse(b)));

function evaluateRisk(grant,{now=new Date(),sourceChanged=false,evidenceLinks={},activityAt=null,followUpActivity={},previous=null}={}) {
 const alerts=[];
 const latest=grant.latestRun;
 const stale=Boolean(grant.stale||sourceChanged||(latest&&latest.revision!==grant.revision));
 const current=latest&&!stale?latest:null;
 const add=(code,severity,message,rule=null,extra={})=>{
   const id=(rule?rule.id:'grant')+':'+code+(extra.pageId?':'+extra.pageId:'');
   const prior=previous?.revision===grant.revision?previous.alerts?.find(a=>a.id===id):null;
   alerts.push({id,code,severity,ruleId:rule?.id||null,clause:rule?.clause||null,message,firstSeen:prior?.firstSeen||now.toISOString(),...extra});
 };
 if(!grant.revision) return {evaluatedAt:now.toISOString(),alerts:[],summary:{critical:0,warning:0,info:0}};
 if(sourceChanged) add('SOURCE_CHANGED','critical','The agreement changed. Review the current document before relying on previously saved findings.');
 else if(stale) add('STALE_EVIDENCE','warning','The agreement or rules changed. Rerun evidence verification.');
 else if(!latest) add('NO_EVIDENCE_CHECK','warning','No evidence verification has been recorded.');
 if(current && Date.parse(current.checkedAt)<now.getTime()-7*DAY)
   add('EVIDENCE_AGE','warning','The latest evidence check is more than seven days old. Review whether the register is still current.');
 if(newer(activityAt,latest?.checkedAt))
   add('JIRA_ACTIVITY','info','The Jira grant issue changed after the last evidence check. Review whether the change affects the evidence.');
 for(const rule of grant.rules||[]){
   const f=current?.findings?.find(x=>x.ruleId===rule.id);
   const supported=rule.confirmed&&rule.kind!=='unsupported'&&f?.state==='supported';
   if(!rule.confirmed||rule.kind==='unsupported'||f?.state==='review')
      add('MANUAL_REVIEW','warning','This obligation needs human review; automated evidence coverage is not established.',rule);
   else if(f?.state==='gap')
      add('EVIDENCE_GAP','warning','The latest evidence register has a gap of '+f.gap+'.',rule,{gap:f.gap});
   if(rule.due){
      const days=daysUntil(rule.due,now);
      if(days<0 && !supported)
        add('OVERDUE_UNVERIFIED','critical','The deadline has passed and current evidence coverage is not established.',rule,{due:rule.due,daysUntilDue:days});
      else if(days<0 && supported)
        add('TIMELINESS_REVIEW','info','Current evidence supports the target, but does not establish that it was met by the deadline.',rule,{due:rule.due,daysUntilDue:days});
      else if(days<=7 && !supported)
        add('DEADLINE_APPROACHING','warning',days===0?'This obligation is due today.':'The deadline is approaching in '+days+' days.',rule,{due:rule.due,daysUntilDue:days});
   }
   for(const ref of evidenceLinks[rule.id]||[])
      if(ref.needsReview) add('EVIDENCE_DOCUMENT_CHANGED','warning','A linked evidence document has changed and requires review.',rule,{pageId:ref.pageId});
   if(newer(followUpActivity[rule.id],latest?.checkedAt))
      add('FOLLOW_UP_CHANGED','info','A visible corrective Jira task has changed. Review its progress before closing the evidence gap.',rule);
 }
 const severityRank={critical:0,warning:1,info:2};
 alerts.sort((a,b)=>severityRank[a.severity]-severityRank[b.severity]||a.id.localeCompare(b.id));
 const summary={critical:0,warning:0,info:0};
 for(const alert of alerts) summary[alert.severity]++;
 return {evaluatedAt:now.toISOString(),alerts,summary};
}

function createMonitor({store,now=()=>new Date()}){
 const get=key=>store.get(key);
 const set=(key,value)=>store.set(key,value);
 async function watch(key){if(!await get(key))await set(key,true);}
 async function watchGrant(grant){
   if(numeric(grant.sourceRef?.pageId)) await watch('watch:page:'+grant.sourceRef.pageId);
   for(const refs of Object.values(grant.evidenceLinks||{}))
    for(const ref of refs) if(numeric(ref.pageId)) await watch('watch:page:'+ref.pageId);
   for(const ref of Object.values(grant.followUps||{}))
      if(issueKey(ref.issueKey)) await watch('watch:issue:'+ref.issueKey);
 }
 async function recordEvent(event){
   if(event?.selfGenerated===true)return false;
   const when=iso(event.eventCreatedDate||event.timestamp)||now().toISOString();
   if(event.eventType==='avi:jira:updated:issue'){
     const id=String(event.issue?.id||'');
     const key=event.issue?.key;
     let tracked=false;
     if(numeric(id)&&await get('grant:'+id)){
       const old=await get('activity:grant:'+id);
       if(newer(when,old?.at))await set('activity:grant:'+id,{at:when});
       tracked=true;
     }
     if(issueKey(key)&&await get('watch:issue:'+key)){
       const old=await get('activity:issue:'+key);
       if(newer(when,old?.at))await set('activity:issue:'+key,{at:when});
       tracked=true;
     }
     return tracked;
   }
   if(event.eventType==='avi:confluence:updated:page'){
     const id=String(event.content?.id||'');
     const version=event.content?.version?.number;
     if(!numeric(id)||!Number.isSafeInteger(version)||version<1||!await get('watch:page:'+id))return false;
     const old=await get('activity:page:'+id);
     if(!old||version>old.version)await set('activity:page:'+id,{version,at:when});
     return true;
   }
   return false;
 }
 async function scheduled(){
   let processed=0,failed=0,pages=0;
   const checkpoint=await get(SCAN_KEY);
   // Persist numeric key prefixes, not KVS pagination cursors. Cursors stay
   // within one invocation. A dense prefix is subdivided if the bounded scan
   // cannot finish it, so grants past the first 100 are eventually visited.
   const validPrefix=p=>typeof p==='string'&&/^(?:\d{0,24}|=\d{1,24})$/.test(p);
   const pending=Array.isArray(checkpoint?.pending)&&checkpoint.pending.length>0&&
     checkpoint.pending.length<=250&&checkpoint.pending.every(validPrefix)?[...checkpoint.pending]:[''];
   async function scanGrant(id,grant){
       if(!numeric(id)||!grant?.revision)return;
       try{
         await watchGrant(grant);
         const prior=await get('monitor:'+id);
         const activity=await get('activity:grant:'+id);
         const pageEvent=grant.sourceRef?await get('activity:page:'+grant.sourceRef.pageId):null;
         const sourceChanged=Boolean(pageEvent&&pageEvent.version>grant.sourceRef.version);
         const result=evaluateRisk(grant,{now:now(),sourceChanged,activityAt:activity?.at,previous:prior});
         await set('monitor:'+id,{...result,revision:grant.revision,runId:grant.latestRun?.runId||null,lastScheduledAt:result.evaluatedAt,sourceChanged});
         processed++;
       }catch{failed++;}
   }
   while(pending.length&&processed+failed<MAX_GRANTS&&pages<MAX_PAGES){
     const prefix=pending.shift();
     // A prefix may itself be a valid Jira ID. Visit its exact key separately
     // when subdividing, so splitting never drops the parent record.
     if(prefix.startsWith('=')||prefix.length===24){
       const id=prefix.startsWith('=')?prefix.slice(1):prefix;
       pages++;
       await scanGrant(id,await get('grant:'+id));
       continue;
     }
     let cursor,unfinished=false;
     do{
       const page=await store.listGrants(cursor,prefix);
       pages++;
       for(const item of page.results){
         if(processed+failed>=MAX_GRANTS){unfinished=true;break;}
         const match=typeof item.key==='string'?item.key.match(/^grant:(\d{1,24})$/):null;
         if(match&&match[1].startsWith(prefix))await scanGrant(match[1],item.value);
       }
       cursor=page.nextCursor;
     }while(cursor&&processed+failed<MAX_GRANTS&&pages<MAX_PAGES);
     if(cursor||unfinished){
       // Restart on narrower prefixes on the next invocation. Some snapshots
       // may be revisited; writes are idempotent and preserve firstSeen.
       const children=Array.from({length:10},(_,i)=>prefix+i);
       pending.unshift(...(prefix?['='+prefix]:[]),...children);
     }
   }
   await set(SCAN_KEY,{pending});
   return {processed,failed,truncated:pending.length>0};
 }
 async function current(id,grant,{sourceChanged=false,evidenceLinks={},followUps={}}={}){
   const prior=await get('monitor:'+id);
   const activity=await get('activity:grant:'+id);
   const followUpActivity={};
   await Promise.all(Object.entries(followUps).map(async([ruleId,ref])=>{
      const a=await get('activity:issue:'+ref.issueKey);
      if(a?.at)followUpActivity[ruleId]=a.at;
   }));
   const risks=evaluateRisk(grant,{now:now(),sourceChanged,evidenceLinks,activityAt:activity?.at,followUpActivity,previous:prior});
   return {...risks,lastScheduledAt:prior?.lastScheduledAt||null,scheduledSummary:prior?.summary||null,scheduleCurrent:Boolean(prior&&prior.revision===grant.revision&&prior.runId===(grant.latestRun?.runId||null)&&prior.sourceChanged===sourceChanged),lastJiraActivityAt:activity?.at||null};
 }
 return {scheduled,recordEvent,current,watchGrant};
}
module.exports={evaluateRisk,createMonitor,daysUntil};
