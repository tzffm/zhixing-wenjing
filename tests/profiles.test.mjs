import {test} from 'node:test';
import assert from 'node:assert/strict';
import {openProfiles} from '../dist/profiles.mjs';

function storage(){
  const map=new Map();
  return {get length(){return map.size;},key:i=>[...map.keys()][i] ?? null,getItem:k=>map.get(k) ?? null,
    setItem:(k,v)=>map.set(k,String(v)),removeItem:k=>map.delete(k)};
}

const nodeKey='zhixing.path.v1.node:q';
const fields=[nodeKey,'zhixing.path.v1.activity:w:q','zhixing.journal.v1','zhixing.map.position.v1:q','zhixing.map.azimuth.v1'];
const allKeys=raw=>Array.from({length:raw.length},(_,i)=>raw.key(i));

test('a new visitor starts empty on a previously used browser with legacy and current records',()=>{
  const raw=storage(),tab=storage();
  for(const key of fields)raw.setItem(key,'legacy');
  raw.setItem('zhixing.profiles.v1.entry:local-person','"前一位"');
  raw.setItem('zhixing.profiles.v1.current','local-person');
  const a=openProfiles(raw,tab);
  assert.equal(a.storage.length,0);
  assert.deepEqual(a.locals().map(p=>p.name),['我的档案']);
  assert.equal(a.selectLocal('local-person'),false);
  for(const key of fields)a.storage.setItem(key,'first visit');
  a.create('同一姓名');const previous=a.current.id;
  a.storage.setItem(nodeKey,'named profile');
  for(const foreign of [openProfiles(raw,tab),openProfiles(raw,storage())]){
    assert.notEqual(foreign.visitId,a.visitId);
    assert.notEqual(foreign.current.key,a.current.key);
    assert.equal(foreign.storage.length,0);
    assert.equal(foreign.storage.getItem(nodeKey),null);
    assert.deepEqual(foreign.locals().map(p=>p.name),['我的档案']);
    assert.equal(foreign.selectLocal(previous),false);
    assert.ok(foreign.create('同一姓名'));
    assert.equal(foreign.storage.length,0);
  }
  for(const key of fields)assert.equal(raw.getItem(key),'legacy');
});

test('reload must present both tab state and the matching entry marker',()=>{
  const raw=storage(),tab=storage(),a=openProfiles(raw,tab);
  a.create('甲');a.storage.setItem(nodeKey,'one');
  const reload=openProfiles(raw,tab,{resumeVisit:true,visitId:a.visitId});
  assert.equal(reload.current.key,a.current.key);
  assert.equal(reload.storage.getItem(nodeKey),'one');
  const b=openProfiles(raw,tab,{resumeVisit:true,visitId:'1'.repeat(32)});
  assert.notEqual(b.visitId,a.visitId);
  const stale=openProfiles(raw,tab,{resumeVisit:true,visitId:a.visitId});
  assert.notEqual(stale.visitId,a.visitId);
  const noMarker=openProfiles(raw,tab,{resumeVisit:true});
  assert.notEqual(noMarker.visitId,stale.visitId);
  const emptyTab=openProfiles(raw,storage(),{resumeVisit:true,visitId:a.visitId});
  assert.equal(emptyTab.storage.length,0);
});

test('a return code recovers only its issuing workspace on the same browser',()=>{
  const raw=storage(),tabA=storage(),a=openProfiles(raw,tabA);
  assert.match(a.visitCode,/^WJ-(?:[0-9a-f]{8}-){3}[0-9a-f]{8}$/u);
  a.storage.setItem(nodeKey,'甲的默认');
  a.create('小林');a.storage.setItem(nodeKey,'甲的工作');
  const code=a.visitCode,space=a.visitId,selected=a.current.id;
  const token=code.replace(/^WJ-/u,'').replaceAll('-','');
  assert.notEqual(space,token);
  for(const physical of allKeys(raw).filter(key=>key.endsWith(nodeKey)))assert.ok(!physical.includes(token));
  const b=openProfiles(raw,storage());
  b.storage.setItem(nodeKey,'乙的默认');
  const bCode=b.visitCode;
  assert.notEqual(code,bCode);
  for(const bad of ['',undefined,'WJ-'+space,a.current.key,'WJ-'+selected]){
    assert.equal(b.restoreVisit(bad),false);
    assert.equal(b.storage.getItem(nodeKey),'乙的默认');
  }
  assert.equal(openProfiles(storage(),storage()).restoreVisit(code),false);
  assert.ok(b.restoreVisit(code.toLowerCase()));
  assert.equal(b.current.id,selected);
  assert.equal(b.storage.getItem(nodeKey),'甲的工作');
  const eventKey=allKeys(raw).find(key=>key.endsWith(nodeKey) && raw.getItem(key)==='甲的工作');
  assert.equal(b.storage.event({key:eventKey,newValue:'changed'}).key,nodeKey);
  assert.ok(b.selectLocal('home'));assert.equal(b.storage.getItem(nodeKey),'甲的默认');
  assert.equal(b.storage.event({key:eventKey,newValue:'changed'}),null);
  assert.equal(openProfiles(raw,tabA,{resumeVisit:true,visitId:space}).current.id,selected);
  assert.ok(b.newVisit());assert.equal(b.storage.length,0);
  assert.ok(b.restoreVisit(bCode));assert.equal(b.storage.getItem(nodeKey),'乙的默认');
});

test('named-profile lists and storage notifications stay inside the active workspace',()=>{
  const raw=storage(),a=openProfiles(raw,storage()),b=openProfiles(raw,storage());
  const before=new Set(allKeys(raw));
  assert.equal(a.create('甲'),true);assert.equal(a.create(' 甲 '),false);
  const newKeys=allKeys(raw).filter(k=>!before.has(k));
  const eventKey=newKeys.find(k=>a.registryChanged(k));
  assert.ok(eventKey);
  assert.equal(b.registryChanged(eventKey),false);
  a.storage.setItem(nodeKey,'A');
  const physical=allKeys(raw).find(k=>k.endsWith(nodeKey));
  assert.equal(b.storage.event({key:physical,newValue:'A'}),null);
  assert.equal(b.storage.getItem(nodeKey),null);
  assert.equal(b.selectLocal(a.current.id),false);
});

test('verified accounts keep their previous data path; changing or leaving an account isolates its data',()=>{
  const raw=storage(),a=openProfiles(raw,storage());
  a.create('访客本地档案');const localCode=a.visitCode;
  a.storage.setItem(nodeKey,'guest');
  const alice='a'.repeat(64),bob='b'.repeat(64);
  raw.setItem('zhixing.space.v1:zhihu-'+alice+':'+nodeKey,'known account');
  assert.ok(a.setAccount(alice,'同一显示名'));
  assert.equal(a.storage.getItem(nodeKey),'known account');
  assert.equal(a.visitCode,'');
  assert.deepEqual(a.locals().map(p=>p.key),['zhihu-'+alice]);
  assert.equal(a.newVisit(),false);
  assert.equal(a.restoreVisit(localCode),false);
  assert.equal(a.selectLocal('home'),false);
  assert.equal(a.create('新档案'),false);
  assert.equal(a.setAccount('bogus','同一显示名'),false);
  assert.equal(a.storage.getItem(nodeKey),'known account');
  a.setAccount(bob,'同一显示名');assert.equal(a.storage.length,0);
  a.storage.setItem(nodeKey,'bob');
  a.setAccount(alice,'改名');assert.equal(a.storage.getItem(nodeKey),'known account');
  a.setAccount(null);assert.equal(a.storage.length,0);
  assert.notEqual(a.visitCode,localCode);
  assert.ok(a.restoreVisit(localCode));assert.equal(a.storage.getItem(nodeKey),'guest');
});

test('when persistence is unavailable temporary workspaces remain independent and usable',()=>{
  const blocked={get length(){throw Error('blocked');},setItem(){throw Error('blocked');},getItem(){throw Error('blocked');}};
  for(const raw of [null,blocked]){
    const profiles=openProfiles(raw,null);
    assert.equal(profiles.memoryOnly,true);assert.equal(profiles.visitCode,'');
    profiles.storage.setItem('camera','first');
    assert.ok(profiles.create('访客'));assert.equal(profiles.storage.getItem('camera'),null);
    assert.ok(profiles.selectLocal('home'));assert.equal(profiles.storage.getItem('camera'),'first');
    assert.ok(profiles.newVisit());assert.equal(profiles.storage.getItem('camera'),null);
    assert.deepEqual(profiles.locals().map(p=>p.name),['我的档案']);
  }
});
