const nm=process.env.COMMITRA_FRONTEND_MODULES || require('path').resolve(__dirname,'../static/commitra/node_modules');
const fs=require('fs'),path=require('path'),assert=require('assert/strict'),Module=require('module');
process.env.NODE_PATH=[nm,process.env.COMMITRA_BACKEND_MODULES||path.resolve(__dirname,'../node_modules')].join(path.delimiter); Module._initPaths();
const {JSDOM}=require('jsdom');
const dom=new JSDOM('<!doctype html><div id="root"></div>',{url:'https://commitra.example/',pretendToBeVisual:true});
global.window=dom.window;global.document=dom.window.document;global.navigator=dom.window.navigator;
window.confirm=()=>true;window.scrollTo=()=>{};global.FileReader=window.FileReader;
const React=require('react'),ReactDOM=require('react-dom'),{act}=require('react-dom/test-utils');
const babel=require('@babel/core');const original=Module._extensions['.js'];const root=path.resolve(__dirname,'../static/commitra/src');
Module._extensions['.js']=(mod,file)=>{if(!file.startsWith(root))return original(mod,file);mod._compile(babel.transformSync(fs.readFileSync(file,'utf8'),{filename:file,babelrc:false,configFile:false,presets:[[require.resolve('@babel/preset-react'),{runtime:'classic'}]],plugins:[require.resolve('@babel/plugin-transform-modules-commonjs')]}).code,file)};
Module._extensions['.css']=()=>{};
const oldLoad=Module._load;Module._load=function(id,...args){if(id==='@forge/bridge')return {};return oldLoad.call(this,id,...args)};
const {createGrantService,envelope}=require('../src/api/grant-service.cjs');
const {createStorageAdapter}=require('../src/api/storage.cjs');
const {createMonitor}=require('../src/api/monitor.cjs');
const map=new Map();const store=createStorageAdapter({get:async k=>map.get(k),set:async(k,v,o)=>{if(o?.keyPolicy==='FAIL_IF_EXISTS'&&map.has(k))throw Error('Conflict');map.set(k,structuredClone(v))},delete:async k=>map.delete(k)});
store.listGrants=async()=>({results:[...map].filter(([key])=>key.startsWith('grant:')).map(([key,value])=>({key,value}))});
const issue={id:'101',key:'TEST-1',summary:'Research Support Grant',status:'To Do',assignee:'Demo Owner',projectId:'1000',projectKey:'TEST',url:'https://demo.atlassian.net/browse/TEST-1'};
const follow={...issue,id:'102',key:'TEST-2',summary:'Review evidence gap',url:'https://demo.atlassian.net/browse/TEST-2'};
const jiraIssues=[issue,follow,{...issue,id:'103',key:'TEST-3',summary:'Confluence grant'},{...issue,id:'104',key:'TEST-4',summary:'PDF grant'}]; const jira={getIssue:async k=>jiraIssues.find(i=>i.key===k||i.id===k),getFollowUpType:async()=> '1',createFollowUp:async()=>follow,findFollowUp:async()=>null,getIssueLinks:async()=>[{key:'TEST-2',issueId:'102',label:'is blocked by'}]};
const now=()=>new Date('2026-12-20T18:00:00Z');
let version=1, target=500;
const confluence={getPage:async (id)=>({pageId:id,title:id==='111'?'Grant agreement':'Workshop report',url:'https://demo.atlassian.net/wiki/pages/'+id,version:id==='111'?version:1,text:id==='111'?'The grantee must document at least '+target+' distinct participants.':'Supporting report.'})};
const {createPdfImporter}=require('../src/api/pdf.cjs');
const pdfImporter=createPdfImporter({readPages:async()=>['The grantee must document at least 300 distinct participants.','The laboratory must submit a final narrative report.']});
const service=createGrantService({jira,store,confluence,pdfImporter,monitor:createMonitor({store,now}),now});const calls=[];
const {createDraftBroker}=require('../src/api/draft-session.cjs');
const {createOnboarding}=require('../src/api/onboarding.cjs');
const broker=createDraftBroker({service,store});
Object.assign(jira,{
 listProjects:async()=>({projects:[{id:'1000',name:'Demo project',key:'TEST'}],nextStart:null}),
 searchProjectIssues:async()=>({items:jiraIssues,partial:false}),
 createGrantIssue:async()=>issue
});
const onboarding=createOnboarding({jira,store});
let deferExtraction=false, pendingExtraction=null, extractionPrompt='';
const client={call:async(name,p)=>{calls.push([name,p]);
 if(name==='listGrantProjects')return onboarding.projects(p);
 if(name==='searchGrantIssues')return onboarding.issues(p);
 if(name==='createGrantAnchor')return onboarding.create('alice',p);
 if(name==='startDraft')return broker.start('alice',p);
 if(name==='readDraft')return broker.status('alice',p.token);if(name==='getGraphContext')return {provider:'Atlassian Teamwork Graph',evaluatedAt:now().toISOString(),note:'Context only',blockers:{status:'ok',items:[{key:'TEST-2',url:follow.url,status:'To Do',summary:follow.summary,trackedRuleIds:['reach']}]},relatedWork:{status:'ok',items:[]},linkedPages:{status:'not_applicable',items:[]}};const r=await envelope(()=>service[name](p));if(!r.ok)throw Object.assign(Error(r.error.message),r.error);return r.data;},open:async()=>{},agent:async prompt=>{const token=prompt.match(/session token ([a-f0-9-]{36})/i)?.[1];if(token){extractionPrompt=prompt;if(deferExtraction){pendingExtraction=token;return}await broker.stage('alice',{token,rulesJson:JSON.stringify([{id:'rule_4_1',clause:'Section 4.1',quote:'The grantee must document at least '+target+' distinct participants.',kind:'unique_people',minimum:target,due:null,confirmed:true}])})}}};
const App=require(path.join(root,'App.js')).default;
const {buildReport}=require(path.join(root,'Reporting.js'));
const mount=document.getElementById('root');
const sleep=()=>new Promise(r=>setTimeout(r,20));
const visible=n=>!n.closest('[hidden]');
function button(txt){const b=[...(mount.querySelector('.modal')||mount).querySelectorAll('button')].find(n=>visible(n)&&n.textContent.trim()===txt);assert(b,'Missing button '+txt);return b}
async function click(txt){await act(async()=>{button(txt).click();await sleep()})}
async function input(n,v){await act(async()=>{const setter=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(n),'value').set;setter.call(n,v);n.dispatchEvent(new window.Event('input',{bubbles:true}));n.dispatchEvent(new window.Event('change',{bubbles:true}));await sleep()})}
function content(){return [...mount.querySelectorAll('h1,h2,h3,p,td,strong,span,small,button')].filter(visible).map(n=>n.textContent).join(' ')}
function showDetails(title){const d=[...mount.querySelectorAll('details')].find(n=>visible(n)&&n.querySelector('summary')?.textContent.includes(title));assert(d,'Missing details '+title);d.open=true}
async function existing(key){
 await click('New grant');await click('Use existing work');
 await input(mount.querySelector('.modal select'),'1000');await click('Search');
 const choice=mount.querySelectorAll('.modal select')[1];assert(choice);await input(choice,key);await click('Continue');
}
(async()=>{
 await act(async()=>{ReactDOM.render(React.createElement(App,{client}),mount);await sleep()});
 assert(content().includes('Check your first grant'));assert(!content().includes('Risk distribution'));assert.equal(button('Dashboard').getAttribute('aria-current'),'page');
 assert(!calls.some(([n])=>n==='createGrantAnchor'));
 await click('Add your first grant');assert(content().includes('Create a new grant'));await click('Cancel');
 await click('Try a sample grant');assert.match(mount.querySelector('.modal input').value,/fictional sample/);
 assert(button('Create grant').disabled);assert(!calls.some(([n])=>n==='createGrantAnchor'));
 await input(mount.querySelector('.modal select'),'1000');await click('Create grant');
 assert(content().includes(issue.summary));assert([...mount.querySelectorAll('.notice')].some(n=>visible(n)&&n.textContent.includes('Fictional example loaded')));
 assert.equal([...mount.querySelectorAll('.commitment-review')].filter(visible).length,3);
 assert(button('Save & continue to evidence').disabled);
 for(let i=0;i<3;i++)await click('Approve commitment');
 await click('Save & continue to evidence');assert(content().includes('Add evidence'));assert.equal(calls.find(([n])=>n==='saveRules')[1].rules.filter(r=>r.confirmed).length,3);
 assert([...mount.querySelectorAll('details.demo-examples')].some(d=>visible(d)&&d.open));await click('Initial demo CSV');await click('Run evidence check');assert(content().includes('437'));assert(content().includes('63'));assert(content().includes('46'));assert(content().includes('Attendance deduplication'));assert(content().includes('Assessment completeness'));assert(content().includes('Commitment targets vs. observed evidence'));
 const gapHeader=[...mount.querySelectorAll('.evidence-gap-summary')].find(visible);assert(gapHeader.textContent.includes('63 distinct participants missing'));assert(gapHeader.textContent.includes('46 complete assessment pairs missing'));
 const participants=[...mount.querySelectorAll('.insight-evidence-metrics .metric')].find(n=>visible(n)&&n.textContent.includes('Distinct participants'));assert(participants.classList.contains('amber'));assert(!participants.classList.contains('green'));
 await click('Create corrective task');await click('Confirm & create task');assert(content().includes('TEST-2'));
 await click('Reporting');assert(content().includes('Evidence readiness report'));const reportLink=[...mount.querySelectorAll('a[download]')].find(a=>visible(a)&&a.download.endsWith('-evidence-readiness.html'));assert(reportLink);const report=decodeURIComponent(reportLink.href.split(',').slice(1).join(','));assert(report.includes('437 unique participants'));assert(report.includes('63 repeat rows'));assert(report.includes('46 missing pairs'));assert(!report.includes('P0001'));assert(report.includes('not a legal or financial compliance determination'));await click('Verify evidence');
 await click('Back to grant workspace');assert(content().includes('Reporting readiness'));assert(content().includes('Agreement provenance'));await click('Commitments');assert(content().includes('Your commitments'));await click('Grant overview');assert(content().includes('TEST-2'));
 await click('Check evidence');showDetails('Try fictional evidence');await click('Corrected demo CSV');await click('Run evidence check');
 assert.equal((await service.getGrant({issueKey:'TEST-1'})).latestRun.findings.every(f=>f.state==='supported'),true);
 assert(![...mount.querySelectorAll('.evidence-gap-summary')].some(visible));assert([...mount.querySelectorAll('.insight-evidence-metrics .metric')].some(n=>visible(n)&&n.textContent.includes('Distinct participants')&&n.classList.contains('green')));
 await click('Back to grant workspace');await click('View all monitoring details');assert(content().includes('Continuous monitoring'));assert(content().includes('Commitment deadline timeline'));assert(content().includes('TEST-2'));
 assert.equal(button('Deadlines & risk').getAttribute('aria-current'),'page');await click('Connected work');assert.equal(button('Connected work').getAttribute('aria-current'),'page');await click('Find related work');assert(content().includes('Blockers'));assert(content().includes('TEST-2'));assert(content().includes('Grant relationship map'));assert(content().includes('Teamwork Graph discovery'));assert(mount.querySelector('.map-saved').textContent.includes('Saved source and commitment references'));
 await click('All grants');assert.equal(button('All grants').getAttribute('aria-current'),'page');assert(content().includes('3/3 supported'));await click('Dashboard');assert(content().includes('Accountability workspace'));assert(content().includes('Grant performance'));assert(content().includes('Deadline watch'));await click('Needs attention');assert.equal(button('Needs attention').getAttribute('aria-current'),'page');
 // Amend the original text on the SAME Jira grant, without bypassing quote validation.
 const beforeAmendment=await service.getGrant({issueKey:'TEST-1'});
 await existing('TEST-1');await click('Agreement');
 assert(button('Edit agreement source'));
 await click('Edit commitment');
 const firstCommitment=[...mount.querySelectorAll('.commitment-review')].find(visible);
 await input(firstCommitment.querySelector('input[type=number]'),'550');
 assert(firstCommitment.textContent.includes('The quoted minimum is 500'));
 assert(button('Approve commitment').disabled);
 assert(button('Save & continue to evidence').disabled);
 await input(firstCommitment.querySelector('textarea'),beforeAmendment.rules[0].quote.replace('500 distinct participants','550 distinct participants'));
 assert([...mount.querySelectorAll('.notice')].filter(visible).some(n=>n.textContent.includes('This quote does not appear in the agreement source')));
 assert(button('Approve commitment').disabled);
 assert(button('Save & continue to evidence').disabled);
 await click('Update agreement source');
 assert(content().includes('Edit agreement source'));
 const sourceEditor=[...mount.querySelectorAll('textarea')].find(n=>visible(n)&&n.placeholder==='Paste your funding agreement here...');
 assert.equal(sourceEditor.value,beforeAmendment.sourceText.replace(/\r\n/g,'\n'));
 await input(sourceEditor,sourceEditor.value.replace('500 distinct participants','550 distinct participants'));
 await click('Review updated commitments');
 assert(content().includes('Unsaved agreement amendment'));
 assert([...mount.querySelectorAll('.amendment-values')].some(n=>visible(n)&&n.textContent.includes('500 participants')&&n.textContent.includes('550 participants')));
 assert(![...mount.querySelectorAll('.notice')].filter(visible).some(n=>n.textContent.includes('This quote does not appear in the agreement source')));
 assert(button('Save amendment & continue to evidence').disabled);
 for(let i=0;i<3;i++)await click('Approve commitment');
 await click('Save amendment & continue to evidence');
 assert(mount.querySelector('.modal .amendment-review').textContent.includes('550 participants'));
 assert.equal((await service.getGrant({issueKey:'TEST-1'})).revision,beforeAmendment.revision);
 await click('Confirm');
 const amended=await service.getGrant({issueKey:'TEST-1'});
 assert.equal(amended.issue.key,beforeAmendment.issue.key);
 assert.notEqual(amended.revision,beforeAmendment.revision);
 assert.equal(amended.rules[0].minimum,550);
 assert.equal(amended.rules[0].id,beforeAmendment.rules[0].id);
 assert.deepEqual(amended.followUps,beforeAmendment.followUps);
 assert.equal(amended.latestRun.runId,beforeAmendment.latestRun.runId);
 assert.equal(amended.stale,true);
 assert(content().includes('Previous evidence check is stale'));
 assert(!content().includes('Commitment targets vs. observed evidence'));
 showDetails('Try fictional evidence');await click('Corrected demo CSV');await click('Run evidence check');
 const rechecked=await service.getGrant({issueKey:'TEST-1'});
 assert.equal(rechecked.stale,false);
 assert.equal(rechecked.latestRun.findings[0].required,550);
 assert.equal(rechecked.latestRun.findings[0].observed,500);
 assert.equal(rechecked.latestRun.findings[0].gap,50);
 assert.notEqual(rechecked.latestRun.runId,beforeAmendment.latestRun.runId);
 // Repeat the amendment via Rovo (550 -> 520). The old 550 cards must not
 // masquerade as the new draft, and no separate "review extracted" click is needed.
 await click('Agreement');await click('Edit agreement source');
 const nextSource=[...mount.querySelectorAll('textarea')].find(n=>visible(n)&&n.placeholder==='Paste your funding agreement here...');
 await input(nextSource,nextSource.value.replace('550 distinct participants','520 distinct participants'));
 deferExtraction=true;await click('Extract commitments with AI');
 assert(pendingExtraction);
 assert(calls.filter(([name])=>name==='startDraft').at(-1)[1].sourceText.includes('520 distinct participants'));
 assert(extractionPrompt.includes('520 distinct participants'));
 assert.equal([...mount.querySelectorAll('.commitment-review')].filter(visible).length,0);
 const newRules=rechecked.rules.map(r=>r.id==='reach'?{...r,quote:r.quote.replace('550 distinct participants','520 distinct participants'),minimum:520}:r);
 // A stale quote or an obsolete numerical target must not reach the draft inbox.
 await assert.rejects(broker.stage('alice',{token:pendingExtraction,rulesJson:JSON.stringify(rechecked.rules)}),{code:'INVALID_INPUT'});
 await assert.rejects(broker.stage('alice',{token:pendingExtraction,rulesJson:JSON.stringify(newRules.map(r=>r.id==='reach'?{...r,minimum:550}:r))}),{code:'INVALID_INPUT'});
 await act(async()=>{await broker.stage('alice',{token:pendingExtraction,rulesJson:JSON.stringify(newRules)});await new Promise(r=>setTimeout(r,5300))});
 deferExtraction=false;
 const refreshedCards=[...mount.querySelectorAll('.commitment-review')].filter(visible);
 assert.equal(refreshedCards.length,3);
 assert(refreshedCards[0].textContent.includes('520 participants'));
 assert(!refreshedCards[0].textContent.includes('550 participants'));
 assert([...mount.querySelectorAll('.amendment-values')].some(n=>visible(n)&&n.textContent.includes('550 participants')&&n.textContent.includes('520 participants')));
 assert(button('Save amendment & continue to evidence').disabled);
 assert.equal((await service.getGrant({issueKey:'TEST-1'})).rules[0].minimum,550);
 for(let i=0;i<3;i++)await click('Approve commitment');
 await click('Save amendment & continue to evidence');await click('Confirm');
 showDetails('Try fictional evidence');await click('Corrected demo CSV');await click('Run evidence check');
 const aiAmended=await service.getGrant({issueKey:'TEST-1'});
 assert.equal(aiAmended.rules[0].minimum,520);
 assert.equal(aiAmended.latestRun.findings[0].gap,20);
 assert.equal(aiAmended.stale,false);
 await click('All grants');
 // Confluence and real draft-session broker, with simulated Rovo delivery.
 await existing('TEST-3');await click('Connect ConfluenceImport a published agreement page');
 await input([...mount.querySelectorAll('input')].find(x=>visible(x)&&x.placeholder==='Paste a Confluence page link'),'111');
 await click('Import agreement');assert(content().includes('Version 1'));
 await click('Extract commitments with AI');
 await act(async()=>{await new Promise(r=>setTimeout(r,5300))});
 assert(button('Approve commitment'));
 await click('Approve commitment');await click('Save & continue to evidence');
 showDetails('Try fictional evidence');await click('Initial demo CSV');await click('Run evidence check');await click('Back to grant workspace');await click('View details');
 await click('Link supporting document');await input(mount.querySelector('.modal input[type=text]')||mount.querySelector('.modal input'),'222');
 await act(async()=>{mount.querySelector('.modal input[type=checkbox]').click();await sleep()});await click('Link document');assert(content().includes('Workshop report'));
 version=2;target=550;await click('Refresh');assert(content().includes('Your funding agreement has changed'));
 await click('Check evidence');assert(button('Run evidence check').disabled);assert(!content().includes('Attendance deduplication'));await click('Reporting');const staleReport=buildReport(await service.getGrant({issueKey:'TEST-3'}));assert(staleReport.includes('No current evidence check'));assert(!staleReport.includes('437 unique participants'));assert(staleReport.includes('reviewed version 1'));assert(staleReport.includes('version 2'));assert(content().includes('New check required'));
 await click('Needs attention');assert(content().includes('Funding agreement updated'));await click('Review changes');assert.equal(button('Agreement').getAttribute('aria-current'),'page');assert(content().includes('Agreement source is locked.'));assert.equal(mount.querySelectorAll('.source-choice:disabled').length,2);assert(button('Paste agreementCopy text from a funding agreement').disabled);assert(button('Upload PDFUse a text-based funding document').disabled);await click('Verify evidence');assert(button('Run evidence check').disabled);await click('All grants');
 // PDF workflow and paste-assistant-reply fallback.
 await existing('TEST-4');await click('Upload PDFUse a text-based funding document');
 showDetails('Try a fictional example');await click('Use research grant PDF');assert(content().includes('2 pages'));
 await click('Review manually');showDetails('Need help receiving your AI draft');
 const draft=[{id:'reach',clause:'1',quote:'The grantee must document at least 300 distinct participants.',kind:'unique_people',minimum:300,due:null,confirmed:true}];
 await input([...mount.querySelectorAll('textarea')].find(n=>visible(n)&&n.placeholder==="Paste the assistant's full reply here..."),'Draft from assistant: '+JSON.stringify(draft));
 await click('Read assistant response');assert(button('Approve commitment'));await click('Approve commitment');await click('Save & continue to evidence');
 const pdfGrant=await service.getGrant({issueKey:'TEST-4'});assert.equal(pdfGrant.pdfRef.pageCount,2);assert.deepEqual(pdfGrant.rules[0].sourcePages,[1]);await click('Reporting');assert(content().includes('research-grant.pdf'));assert(content().includes('PDF page 1'));const escaped=buildReport({...pdfGrant,issue:{...pdfGrant.issue,summary:'<script>alert(1)</script>'}});assert(escaped.includes('&lt;script&gt;'));assert(!escaped.includes('<script>'));
 await click('Agreement');await click('Edit agreement source');assert(content().includes('Agreement source is locked.'));assert.equal(mount.querySelectorAll('.source-choice:disabled').length,2);assert(!button('Upload PDFUse a text-based funding document').disabled);
 assert.equal(window.localStorage.length,0);
 console.log('PASS: live charts, evidence analytics, report export (current/stale/escaped), relationship map, deadline timeline, sidebar navigation, action center, new Jira grant, guided agreement review, evidence check, inline corrective task, corrected evidence, monitoring, graph, existing grant search, staged Rovo draft, Confluence link and stale source, PDF and assistant fallback; manual and AI agreement amendments (500 to 550 to 520), pending draft, quote/target mismatch, stale check and re-verification.');
 ReactDOM.unmountComponentAtNode(mount);dom.window.close();process.exit(0);
})().catch(e=>{console.error(e);console.error(mount.textContent.slice(0,2600));process.exit(1)});
