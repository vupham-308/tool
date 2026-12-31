import { useEffect, useMemo, useRef, useState } from 'react';
import { accessToken, cachedToken, readAuth, refresh } from '../shared/auth.js';

const ordered=value=>{
  if(Array.isArray(value))return value.map(ordered);
  if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(key=>[key,ordered(value[key])]));
  return value;
};
const signature=state=>JSON.stringify(ordered(state));
const stored=key=>{
  try{return JSON.parse(localStorage.getItem(key));}
  catch{return null;}
};
const write=(key,data)=>{
  try{localStorage.setItem(key,JSON.stringify(data));}
  catch{ /* Practice can continue with memory and the server if storage is unavailable. */ }
};
const hasProgress=state=>Boolean(state&&(state.guidedDone||state.stars?.length||
  ['runs','stats','days'].some(field=>Object.keys(state[field]??{}).length)||
  Object.keys(state.prefs??{}).some(field=>!['ruby','vi','rate'].includes(field))||
  state.prefs?.ruby===false||state.prefs?.vi===false||
  (state.prefs?.rate!==undefined&&state.prefs.rate!==1)));

export function useVocabularyProgress(key,account,lesson,state,restore) {
  const endpoint='/japanese/api/vocab-progress/'+lesson;
  const signedIn=account!=='guest';
  const [status,setStatus]=useState(signedIn?'loading':'local');
  const [confirmed,setConfirmed]=useState(null);
  const currentSignature=useMemo(()=>signedIn?signature(state):null,[signedIn,state]);
  const [conflict,setConflict]=useState(null);
  const [guestImport,setGuestImport]=useState(false);
  const latest=useRef({state,restore});
  latest.current={state,restore};
  const controls=useRef(null);

  useEffect(()=>{
    if(!signedIn)return;
    const metaKey=key+'-sync';
    const initial=stored(metaKey);
    let base=initial?.base??null, revision=initial?.revision??0;
    let ready=false, busy=false, pendingConflict=null, stopped=false, timer;
    let request;
    const hasLegacy=hasProgress(stored(key));
    const guest=stored('jp-'+lesson+'-v1-guest');
    const original=signature(latest.current.state);

    const active=()=>!stopped&&readAuth()?.user?.id===account;
    async function requestForAccount(options){
      const token=options.keepalive?cachedToken():await accessToken();
      // Sign-in can change while the token is being refreshed.
      if(!active()||!token||options.signal?.aborted)throw Error('session');
      const response=await fetch(endpoint,{...options,headers:{...options.headers,Authorization:'Bearer '+token}});
      if(response.status===401&&!options.keepalive&&active())await refresh(token);
      return response;
    }
    const acknowledge=remote=>{
      revision=remote.revision;
      base=remote.state===null?null:signature(remote.state);
      write(metaKey,{revision,base});
      setConfirmed(base);
    };
    const showConflict=remote=>{
      pendingConflict=remote;
      setConflict(remote);
      setStatus('conflict');
    };
    const adopt=remote=>{
      acknowledge(remote);
      if(remote.state)latest.current.restore(remote.state);
    };
    function schedule(delay=250){
      if(stopped)return;
      clearTimeout(timer);
      timer=setTimeout(sync,delay);
    }

    async function sync(){
      if(!active()||busy||pendingConflict)return;
      busy=true;
      request=new AbortController();
      const {signal}=request;
      const timeout=setTimeout(()=>request.abort(),5000);
      try {
        if(!ready){
          const response=await requestForAccount({signal});
          if(!response.ok)throw Error('load');
          const remote=await response.json();
          if(!active())return;
          ready=true;
          const local=signature(latest.current.state);
          const dirty=base===null?(hasLegacy||local!==original):local!==base;
          if(remote.state&&local===signature(remote.state))acknowledge(remote);
          else if(remote.state&&!dirty)adopt(remote);
          else if(remote.state&&revision!==remote.revision)showConflict(remote);
          else if(!remote.state)acknowledge(remote);
          if(!pendingConflict){
            setStatus('ready');
            if(!remote.state&&!dirty&&hasProgress(guest))setGuestImport(true);
            if(dirty)schedule();
          }
          return;
        }
        const snapshot=latest.current.state;
        const sent=signature(snapshot);
        if(sent===base||revision===0&&!hasLegacy&&sent===original){
          setStatus('ready');
          return;
        }
        setGuestImport(false);
        setStatus('saving');
        const response=await requestForAccount({method:'PUT',signal,headers:{'Content-Type':'application/json'},
          body:JSON.stringify({revision,schemaVersion:1,state:snapshot})});
        if(!response.ok&&response.status!==409)throw Error('save');
        const remote=await response.json();
        if(!active())return;
        if(response.status===409)showConflict(remote);
        else {
          acknowledge(remote);
          setStatus('ready');
          if(signature(latest.current.state)!==sent)schedule();
        }
      } catch {
        if(active()){
          setStatus('offline');
          schedule(10000);
        }
      } finally {
        clearTimeout(timeout);
        busy=false;
      }
    }

    controls.current={
      schedule,
      importGuest(){
        if(!ready||revision!==0||hasProgress(latest.current.state)||!hasProgress(guest))return;
        latest.current.restore(guest);
        setGuestImport(false);
        schedule();
      },
      resolve(useServer){
        if(!pendingConflict)return;
        const remote=pendingConflict;
        pendingConflict=null;
        setConflict(null);
        if(useServer){
          write(key+'-conflict-backup',latest.current.state);
          adopt(remote);
        }else acknowledge(remote);
        setStatus('ready');
        if(!useServer)schedule(0);
      },
    };
    const online=()=>schedule(0);
    const flush=()=>{
      const snapshot=latest.current.state;
      const current=signature(snapshot);
      if(!active()||!ready||pendingConflict||current===base||
        (revision===0&&!hasLegacy&&current===original))return;
      const body=JSON.stringify({revision,schemaVersion:1,state:snapshot});
      // Browsers limit outstanding keepalive bodies. Larger snapshots remain in local storage.
      if(new TextEncoder().encode(body).length>60*1024)return;
      requestForAccount({method:'PUT',keepalive:true,headers:{'Content-Type':'application/json'},body}).catch(()=>{});
    };
    window.addEventListener('online',online);
    window.addEventListener('pagehide',flush);
    sync();
    return ()=>{
      stopped=true;
      request?.abort();
      clearTimeout(timer);
      window.removeEventListener('online',online);
      window.removeEventListener('pagehide',flush);
      controls.current=null;
    };
  },[account,key,lesson,endpoint,signedIn]);

  useEffect(()=>{ controls.current?.schedule(); },[state]);
  return {status,synced:confirmed!==null&&confirmed===currentSignature,conflict,guestImport,importGuest:()=>controls.current?.importGuest(),
    resolve:useServer=>controls.current?.resolve(useServer)};
}
