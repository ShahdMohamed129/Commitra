import React,{useCallback,useEffect,useRef,useState} from 'react';
import {client as forgeClient} from './api';
import Portfolio from './Portfolio';
import Agreement from './Agreement';
import {Evidence} from './Evidence';
import GrantOverview from './GrantOverview';
import {Monitoring,Connections} from './Context';
import Onboard from './Onboard';
import Reporting from './Reporting';
import {AgentButton,Badge,Button,ErrorBox,External,Icon,Notice} from './ui';
import './styles.css';

const scrollTop=()=>window.scrollTo(0,0);
const portfolioNav=[['dashboard','grid','Dashboard'],['grants','folder','All grants'],['attention','alert','Needs attention']];
const grantNav=[['overview','grid','Grant overview'],['agreement','file','Agreement'],['commitments','list','Commitments'],['evidence','check','Verify evidence'],['monitoring','clock','Deadlines & risk'],['context','link','Connected work'],['report','report','Reporting']];

function Sidebar({client,section,selected,busy,onPortfolio,onView,onNew}){
  const [expanded,setExpanded]=useState(false);
  const go=fn=>{fn();setExpanded(false)};
  function navItem([id,icon,title],active,fn){
    return <button key={id} className={'sidebar-item'+(active?' active':'')} aria-current={active?'page':undefined} disabled={busy} onClick={()=>go(fn)}><Icon name={icon}/><span>{title}</span></button>;
  }
  const prompt=selected?'Review the current saved evidence and risk for grant '+selected.key+'. Call the Commitra read grant evidence action.':'Summarize the current Commitra portfolio and prioritize the most important actions using live grant data.';
  return <aside className="commitra-sidebar">
    <div className="sidebar-brand-row"><div className="brand"><span className="brand-mark"><Icon name="shield" size={22}/></span><span>commit<span className="brand-accent">ra</span><small>Grant accountability</small></span></div><button className="sidebar-mobile-toggle" aria-expanded={expanded} aria-controls="commitra-nav" aria-label={expanded?'Close navigation':'Open navigation'} onClick={()=>setExpanded(v=>!v)}><Icon name="menu" size={21}/></button></div>
    <div id="commitra-nav" className={'sidebar-content'+(expanded?' expanded':'')}>
      <Button className="sidebar-create" icon="plus" variant="primary" disabled={busy} onClick={()=>go(onNew)}>New grant</Button>
      <nav aria-label="Workspace navigation" className="sidebar-nav">
        <p className="sidebar-label">Workspace</p>
        {portfolioNav.map(item=>navItem(item,!selected&&section===item[0],()=>onPortfolio(item[0])))}
        {selected&&<div className="sidebar-grant-group"><p className="sidebar-label">Current grant</p><div className="sidebar-grant-name"><span>{selected.key}</span><strong title={selected.title||selected.key}>{selected.title||'Opening grant...'}</strong></div>{grantNav.map(item=>navItem(item,selected.view===item[0],()=>onView(item[0])))}</div>}
      </nav>
      <div className="sidebar-bottom"><AgentButton client={client} disabled={busy} prompt={prompt} children="Ask Commitra"/><div className="sidebar-connection"><span/> Connected to Atlassian</div></div>
    </div>
  </aside>;
}
function Workspace({client,issueKey,view,onView,onTitle,onBusy,sample}){
  const [grant,setGrant]=useState(null),[error,setError]=useState(null),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false);
  const request=useRef(0);
  const refresh=useCallback(async()=>{
    const n=++request.current;setLoading(true);setError(null);
    try{const data=await client.call('getGrant',{issueKey});if(n!==request.current)return;setGrant(data);onTitle(data.issue.summary.trim());return data}
    catch(e){if(n===request.current){setGrant(null);setError(e)}throw e}
    finally{if(n===request.current)setLoading(false)}
  },[client,issueKey,onTitle]);
  useEffect(()=>{refresh().then(g=>{if(g&&!g.revision)onView('agreement')}).catch(()=>{});return()=>{request.current++}},[refresh,onView]);
  useEffect(()=>{onBusy(busy||loading)},[busy,loading,onBusy]);
  useEffect(()=>()=>onBusy(false),[onBusy]);
  const reload=()=>refresh().catch(()=>{});
  async function onSaved(){await refresh();onView('evidence')}
  const title=grantNav.find(item=>item[0]===view)?.[2]||'Grant overview';
  return <>
    <div className="workspace-top"><span className="workspace-crumb">Grants <Icon name="arrow" size={13}/> {title}</span><Button icon="refresh" onClick={reload} disabled={busy||loading}>{loading?'Loading...':'Refresh'}</Button></div>
    {error?<><ErrorBox error={error}/><Button onClick={reload}>Retry</Button></>:!grant?<div className="loading">Opening grant...</div>:<>
      <div className="page-heading grant-heading"><div><div className="inline"><span className="eyebrow">{grant.issue.key}</span><Badge value="neutral">{grant.issue.status}</Badge>{grant.stale&&<Badge value="stale"/>}</div><h1>{grant.issue.summary.trim()}</h1><div className="inline subtitle"><span>{grant.issue.assignee?'Owner: '+grant.issue.assignee:'Unassigned'}</span><span>|</span><External client={client} url={grant.issue.url}>Open in Jira</External><span>|</span><span>{grant.sourceRef?'Confluence agreement':grant.pdfRef?'PDF agreement':'Text agreement'}</span></div></div></div>
      {loading&&<Notice>Refreshing the grant...</Notice>}
      <div hidden={!['overview','commitments'].includes(view)}><GrantOverview focus={view==='commitments'} key={String(grant.revision)+':'+(grant.sourceRef?.version||'')} grant={grant} client={client} onView={onView} refresh={refresh} setGlobalBusy={setBusy}/></div>
      <div hidden={view!=='agreement'}><Agreement key={String(grant.revision)+':'+(grant.sourceRef?.version||'')} grant={grant} client={client} onSaved={onSaved} setGlobalBusy={setBusy} sample={sample}/></div>
      <div hidden={view!=='evidence'}><Evidence grant={grant} client={client} refresh={refresh} setGlobalBusy={setBusy} onAgreement={()=>onView('agreement')} onOverview={()=>onView('overview')} sample={sample}/></div>
      <div hidden={view!=='monitoring'}><Monitoring grant={grant} client={client} refresh={reload} hideRefresh/></div>
      <div hidden={view!=='context'}><Connections key={String(grant.revision)+':'+(grant.sourceRef?.version||'')} client={client} grant={grant}/></div>
      <div hidden={view!=='report'}><Reporting grant={grant} client={client} onView={onView}/></div>
    </>}
  </>
}
export default function App({client=forgeClient}){
  const [selected,setSelected]=useState(null),[section,setSection]=useState('dashboard'),[busy,setBusy]=useState(false),[modal,setModal]=useState(false);
  const instance=useRef(0);
  const onView=useCallback(view=>{setSelected(old=>old&&({...old,view}));scrollTop()},[]);
  const onTitle=useCallback(title=>setSelected(old=>old&&({...old,title})),[]);
  const open=(key,view='overview',sample=false)=>{setModal(false);setBusy(true);setSelected({key,view,sample,instance:++instance.current});scrollTop()};
  const onPortfolio=next=>{setSelected(null);setBusy(false);setSection(next);scrollTop()};
  return <div className="commitra-app sidebar-layout">
    <Sidebar client={client} section={section} selected={selected} busy={busy||modal} onPortfolio={onPortfolio} onView={onView} onNew={()=>setModal(true)}/>
    <div className="app-content"><main className="app-main">{selected?<Workspace key={selected.key+":"+selected.instance} client={client} issueKey={selected.key} view={selected.view} onView={onView} onTitle={onTitle} onBusy={setBusy} sample={selected.sample}/>:<Portfolio key={section} client={client} section={section} onOpen={open} onNavigate={onPortfolio} onNew={()=>setModal(true)} onSample={()=>setModal('sample')}/>}</main>
    <footer className="app-footer"><span>Commitra | From commitments to evidence</span><span>Built on Atlassian Forge</span></footer></div>
    {modal&&<Onboard client={client} onClose={()=>setModal(false)} onOpen={open} sample={modal==='sample'}/>}
  </div>
}
