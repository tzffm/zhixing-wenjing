const visitPrefix='zhixing.visits.v2:';
const tabKey=visitPrefix+'tab';
const recoveryPrefix=visitPrefix+'return:';
// Account storage deliberately uses the same prefix as earlier releases.
const dataPrefix='zhixing.space.v1:';
const hexId=/^[a-f0-9]{32}$/u;
const localId=/^local-[a-f0-9]{32}$/u;

function randomId() {
  return Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
}

function memoryStorage() {
  const items=new Map();
  return {get length(){return items.size;},key:i=>[...items.keys()][i] ?? null,
    getItem:k=>items.get(k) ?? null,setItem:(k,v)=>items.set(k,String(v)),removeItem:k=>items.delete(k)};
}

function namespacedStore(raw,slot) {
  const prefix=dataPrefix+slot+':';
  let size=-1,keys=[];
  function refresh(){
    if(size===raw.length)return;
    keys=[];
    for(let i=0;i<raw.length;i++){
      const key=raw.key(i);
      if(key?.startsWith(prefix))keys.push(key.slice(prefix.length));
    }
    size=raw.length;
  }
  return {
    get length(){refresh();return keys.length;},key(i){refresh();return keys[i] ?? null;},
    getItem:key=>raw.getItem(prefix+key),
    setItem(key,value){raw.setItem(prefix+key,String(value));size=-1;},
    removeItem(key){raw.removeItem(prefix+key);size=-1;},
    event(event){
      size=-1;
      return event.key?.startsWith(prefix)
        ? {key:event.key.slice(prefix.length),newValue:event.newValue,oldValue:event.oldValue} : null;
    }
  };
}

function tokenFromCode(code){
  if(typeof code!=='string' || code.length>80)return '';
  const compact=code.trim().toLowerCase().replace(/[-\s]/gu,'');
  return /^wj[a-f0-9]{32}$/u.test(compact) ? compact.slice(2) : '';
}

export function openProfiles(persistent,tab,{resumeVisit=false,visitId}={}) {
  // Neither the old device default, nor the last user of the browser, identifies
  // the person opening a public link. Only a reload of the same marked entry
  // or a return code presented by the visitor may resume an anonymous workspace.
  let memoryOnly=!persistent || !globalThis.crypto?.getRandomValues;
  let raw=memoryOnly ? memoryStorage() : persistent;
  let workspace='',token='',account=null,local,meta;
  let sequence=0;
  const stores=new Map();
  const makeId=()=>globalThis.crypto?.getRandomValues ? randomId() : (++sequence).toString(16).padStart(32,'0');

  function profile(id,name){
    const key='guest-'+workspace+(id==='home'?'':'.'+id);
    return {id,name,key,account:false};
  }
  function readLocal(id){
    if(id==='home')return profile('home','我的档案');
    if(typeof id!=='string' || !localId.test(id))return null;
    const name=raw.getItem(meta+'entry:'+id);
    return name ? profile(id,name) : null;
  }
  function rememberTab(){
    try {
      if(memoryOnly)tab?.removeItem(tabKey);
      else tab?.setItem(tabKey,JSON.stringify({workspace,token,profile:local.id}));
    } catch { /* The current visit still works without tab storage. */ }
  }
  function activate(id,secret,preferred){
    workspace=id;token=secret;
    meta=visitPrefix+'workspace:'+workspace+':';
    local=readLocal(preferred) || readLocal(raw.getItem(meta+'current')) || readLocal('home');
    rememberTab();
  }
  function newVisit(){
    if(account)return false;
    const id=makeId(),secret=memoryOnly?'':randomId();
    if(!memoryOnly){
      try {
        raw.setItem(recoveryPrefix+secret,id);
        if(raw.getItem(recoveryPrefix+secret)!==id)throw Error('Visit storage unavailable');
      }
      catch {memoryOnly=true;raw=memoryStorage();stores.clear();}
    }
    activate(id,memoryOnly?'':secret);
    return true;
  }
  function resumeTab(){
    if(!resumeVisit || memoryOnly || !hexId.test(visitId || ''))return false;
    try {
      const saved=JSON.parse(tab?.getItem(tabKey) || 'null');
      if(saved?.workspace!==visitId || !hexId.test(saved.token) || raw.getItem(recoveryPrefix+saved.token)!==visitId)return false;
      activate(visitId,saved.token,saved.profile);
      return true;
    } catch {return false;}
  }
  if(!resumeTab())newVisit();

  function selectLocal(id){
    if(account)return false;
    const next=readLocal(id);
    if(!next)return false;
    // A full storage area can still read an existing profile. Remembering the
    // last choice is optional; it must not prevent switching to that profile.
    try {raw.setItem(meta+'current',id);} catch {}
    local=next;
    rememberTab();
    return true;
  }
  function locals(){
    if(account)return [account];
    const list=[readLocal('home')],prefix=meta+'entry:';
    for(let i=0;i<raw.length;i++){
      const key=raw.key(i);
      if(key?.startsWith(prefix)){
        const item=readLocal(key.slice(prefix.length));
        if(item)list.push(item);
      }
    }
    return list;
  }
  return {
    get memoryOnly(){return memoryOnly;},
    get current(){return account || local;},
    get visitId(){return workspace;},
    get visitCode(){return token && !account ? 'WJ-'+token.match(/.{8}/gu).join('-') : '';},
    get storage(){
      const slot=this.current.key;
      if(!stores.has(slot))stores.set(slot,namespacedStore(raw,slot));
      return stores.get(slot);
    },
    newVisit,locals,selectLocal,
    restoreVisit(code){
      const candidate=tokenFromCode(code);
      if(account || memoryOnly || !candidate)return false;
      const id=raw.getItem(recoveryPrefix+candidate);
      if(!id || !hexId.test(id))return false;
      activate(id,candidate);
      return true;
    },
    create(name){
      const clean=String(name).trim();
      if(account || !clean || clean.length>36 || locals().some(p=>p.name===clean))return false;
      const id='local-'+makeId();
      raw.setItem(meta+'entry:'+id,clean);
      return selectLocal(id);
    },
    setAccount(identity,name){
      if(identity!=null && (typeof identity!=='string' || !/^[a-f0-9]{64}$/u.test(identity)))return false;
      const leaving=Boolean(account && !identity);
      const id=identity && 'zhihu-'+identity;
      account=id ? {id,key:id,name:name || '知乎用户',account:true} : null;
      if(leaving)newVisit();
      return true;
    },
    registryChanged:key=>!account && typeof key==='string' && key.startsWith(meta+'entry:')
  };
}
