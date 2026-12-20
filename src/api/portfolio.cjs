'use strict';

const states=['stale','pending','gaps','review','supported'];
const sources=['manual','pdf','confluence'];
const risks=['critical','warning','info','none'];
const stateRank = Object.fromEntries(states.map((v,i)=>[v,i]));
const riskRank = Object.fromEntries(risks.map((v,i)=>[v,i]));
const lower=value=>String(value??'').toLowerCase();

function summarizeGrant({issue,grant,sourceRef,monitoring,now=new Date()}) {
 const stale=Boolean(grant.stale||sourceRef?.needsReview||(grant.latestRun&&grant.latestRun.revision!==grant.revision));
 const current=grant.latestRun&&!stale?grant.latestRun:null;
 const findings=new Map((current?.findings||[]).map(f=>[f.ruleId,f]));
 const coverage={total:0,supported:0,gap:0,review:0,unchecked:0};
 const openDates=[];
 const today=now.toISOString().slice(0,10);
 let overdue=0,approaching=0;
 for(const rule of grant.rules||[]){
   coverage.total++;
   const finding=findings.get(rule.id);
   const state=!rule.confirmed||rule.kind==='unsupported'||finding?.state==='review'?'review':
     finding?.state==='supported'?'supported':finding?.state==='gap'?'gap':'unchecked';
   coverage[state]++;
   if(rule.due&&state!=='supported'){
      openDates.push(rule.due);
      if(rule.due<today)overdue++;
      else if(Date.parse(rule.due+'T00:00:00Z')-Date.parse(today+'T00:00:00Z')<=7*86400000)approaching++;
   }
 }
 const state=stale?'stale':!current?'pending':coverage.gap?'gaps':coverage.review||coverage.unchecked?'review':'supported';
 const alerts=monitoring?.summary||{critical:0,warning:0,info:0};
 const highestRisk=risks.find(r=>r!=='none'&&alerts[r]>0)||'none';
 return {
   issue:{key:issue.key,summary:issue.summary,status:issue.status,assignee:issue.assignee??null,url:issue.url,projectKey:issue.projectKey??null},
   source:{type:sourceRef?'confluence':grant.pdfRef?'pdf':'manual',label:sourceRef?.title||grant.pdfRef?.fileName||null,needsReview:Boolean(sourceRef?.needsReview)},
   state,stale,coverage,highestRisk,alerts:{...alerts},
   deadlines:{earliestOpenDue:openDates.sort()[0]||null,overdueUnverified:overdue,approaching},
   checkedAt:grant.latestRun?.checkedAt||null,
   lastScheduledAt:monitoring?.lastScheduledAt||null,
   scheduleCurrent:Boolean(monitoring?.scheduleCurrent),
 };
}

function matches(item,filters) {
 if(filters.source!=='all'&&item.source.type!==filters.source)return false;
 if(filters.state!=='all'&&item.state!==filters.state)return false;
 if(filters.risk!=='all'&&item.highestRisk!==filters.risk)return false;
 const fields=[item.issue.key,item.issue.summary,item.issue.projectKey,item.issue.assignee,item.issue.status,item.source.label];
 return !filters.search||fields.some(field=>lower(field).includes(filters.search));
}

function summarizePortfolio(items) {
 const aggregate={grants:items.length,grantsAtRisk:0,coverage:{total:0,supported:0,gap:0,review:0,unchecked:0},
  alerts:{critical:0,warning:0,info:0},overdueUnverified:0,approaching:0,
  bySource:Object.fromEntries(sources.map(v=>[v,0])),byState:Object.fromEntries(states.map(v=>[v,0]))};
 for(const item of items){
    if(['critical','warning'].includes(item.highestRisk))aggregate.grantsAtRisk++;
    aggregate.bySource[item.source.type]++;
    aggregate.byState[item.state]++;
    for(const key of Object.keys(aggregate.coverage))aggregate.coverage[key]+=item.coverage[key];
    for(const key of Object.keys(aggregate.alerts))aggregate.alerts[key]+=item.alerts[key];
    aggregate.overdueUnverified+=item.deadlines.overdueUnverified;
    aggregate.approaching+=item.deadlines.approaching;
 }
 return aggregate;
}

function sortGrants(a,b){
 const dueA=a.deadlines.earliestOpenDue||'9999-12-31';
 const dueB=b.deadlines.earliestOpenDue||'9999-12-31';
 return riskRank[a.highestRisk]-riskRank[b.highestRisk]||dueA.localeCompare(dueB)||stateRank[a.state]-stateRank[b.state]||a.issue.key.localeCompare(b.issue.key,undefined,{numeric:true});
}

module.exports={summarizeGrant,matches,summarizePortfolio,sortGrants,states,sources,risks};
