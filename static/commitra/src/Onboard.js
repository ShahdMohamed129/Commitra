import React,{useState,useEffect,useRef} from 'react';
import {Button,Modal,Field,Notice,ErrorBox} from './ui';

function makeRequestId(){return 'grant-'+Date.now().toString(36)+'-'+Array.from(crypto.getRandomValues(new Uint8Array(16))).map(n=>n.toString(16).padStart(2,'0')).join('')}
export default function Onboard({client,onOpen,onClose,sample=false}){
  const [mode,setMode]=useState('new'),[projects,setProjects]=useState([]),[projectId,setProjectId]=useState(''),[nextStart,setNextStart]=useState(null);
  const [title,setTitle]=useState(sample?'Community Education Grant (fictional sample)':''),[search,setSearch]=useState(''),[issues,setIssues]=useState(null),[selection,setSelection]=useState(''),[manual,setManual]=useState('');
  const [busy,setBusy]=useState(false),[loadingProjects,setLoadingProjects]=useState(true),[error,setError]=useState(null),[pending,setPending]=useState(false);
  const requestId=useRef(makeRequestId()),active=useRef(true);
  async function loadProjects(startAt=0){
    setLoadingProjects(true);setError(null);
    try{const r=await client.call('listGrantProjects',{startAt});if(!active.current)return;setProjects(p=>startAt?[...p,...r.projects]:r.projects);setNextStart(r.nextStart);}
    catch(e){if(active.current)setError(e)}finally{if(active.current)setLoadingProjects(false)}
  }
  useEffect(()=>{loadProjects();return()=>{active.current=false}},[]);
  async function find(){setBusy(true);setError(null);setSelection('');try{setIssues(await client.call('searchGrantIssues',{projectId,search}))}catch(e){setError(e)}finally{setBusy(false)}}
  async function create(){
    setBusy(true);setError(null);
    try{const r=await client.call('createGrantAnchor',{projectId,title:title.trim(),requestId:requestId.current,confirmed:true});onOpen(r.issue.key,'agreement',sample)}
    catch(e){setError(e);if(e.code==='GRANT_PENDING'||e.code==='BUSY'||!e.code)setPending(true)}
    finally{if(active.current)setBusy(false)}
  }
  const close=()=>{if(!busy)onClose()};
  return <Modal title={sample?'Try a sample grant':'Add a grant'} onClose={close}>
    <div className="onboard-steps"><span className="current">1. Name your grant</span><span>2. Review agreement</span><span>3. Add evidence</span></div>
    {sample?<Notice>The fictional example comes with a funding agreement and two attendance registers. Choose a test Jira project. Creating the sample creates one real Jira issue; commitments still need your approval.</Notice>:<p>Connect your funding commitment to Jira so your team can act on the work.</p>}
    {!sample&&<div className="source-options"><button disabled={busy||pending} className={'source-option '+(mode==='new'?'selected':'')} onClick={()=>setMode('new')}>Create a new grant</button><button disabled={busy} className={'source-option '+(mode==='existing'?'selected':'')} onClick={()=>setMode('existing')}>Use existing work</button></div>}
    {mode==='new'&&<Field label="Grant name"><input required value={title} disabled={busy||pending} maxLength={200} onChange={e=>setTitle(e.target.value)} placeholder="Community Education Grant"/></Field>}
    <Field label="Jira project" hint="Select where your organization manages this funded work."><select value={projectId} disabled={busy||pending||loadingProjects} onChange={e=>{setProjectId(e.target.value);setIssues(null);setSelection('')}}><option value="">{loadingProjects?'Loading projects...':'Select a project'}</option>{projects.map(p=><option key={p.id} value={p.id}>{p.name} ({p.key})</option>)}</select></Field>
    {nextStart!=null&&<Button variant="quiet" disabled={loadingProjects||busy} onClick={()=>loadProjects(nextStart)}>Load more projects</Button>}
    {mode==='existing'&&<><div className="input-row"><Field label="Find existing work"><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Grant name or work item" maxLength={80}/></Field><Button disabled={!projectId||busy} onClick={find}>Search</Button></div>
      {issues&&<><Field label="Choose work item"><select value={selection} onChange={e=>setSelection(e.target.value)}><option value="">Select a work item</option>{issues.items.map(i=><option key={i.key} value={i.key}>{i.summary} ({i.key})</option>)}</select></Field>{!issues.items.length&&<p className="muted">No matching recent work. Use the work item link below.</p>}{issues.partial&&<small>Showing recent accessible work only.</small>}</>}
      <details><summary>Already have a Jira link?</summary><Field label="Work item link or key"><input value={manual} onChange={e=>setManual(e.target.value)} placeholder="Paste a Jira work item link"/></Field></details></>}
    <ErrorBox error={error}/>
    {pending&&<Notice tone="warning">Jira may have created this work item. Retry the same request to find it. If needed, select it using existing work.</Notice>}
    <div className="modal-actions"><Button disabled={busy} onClick={close}>Cancel</Button>{mode==='new'?<Button variant="primary" icon="arrow" disabled={busy||!projectId||!title.trim()} onClick={create}>{busy?'Creating...':pending?'Find created grant':'Create grant'}</Button>:<Button variant="primary" disabled={busy||(!selection&&!manual.trim())} onClick={()=>{const k=selection||(manual.match(/\/browse\/([A-Za-z][A-Za-z0-9_]*-\d+)/)?.[1]||manual.trim());if(!/^[A-Za-z][A-Za-z0-9_]*-\d+$/.test(k)){setError(new Error('Choose a Jira work item or paste its link.'));return}onOpen(k.toUpperCase())}}>Continue</Button>}</div>
  </Modal>
}
