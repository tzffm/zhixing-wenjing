import test from 'node:test';
import assert from 'node:assert/strict';
import {search} from '../dist/engine.mjs';
import {openHistory,newSearchNode,withSnapshot,withAction,completedAction,selectedAction,describeNode,makePersonalAction} from '../dist/history.mjs';

function memoryStorage() {
  const values = new Map();
  return {get length() {return values.size;},key:i=>[...values.keys()][i],
    getItem:k=>values.get(k) ?? null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
}
const ask = (query,parentId) => newSearchNode({query,result:search(query)},parentId);
function actionFor(node) {
  const hit=node.snapshot.result.hits.find(hit=>hit.id===node.snapshot.selectedId);
  const {title,steps,measure,minutes}=node.snapshot.result.experiment;
  return {id:'act-'+hit.id,date:node.date,query:node.query,sourceId:hit.id,title:hit.title,
    url:hit.url,experiment:title,steps,measure,minutes};
}

test('independent roots, siblings, and a grandchild survive round trips; revisiting reads cached results',()=>{
  const storage=memoryStorage(), store=openHistory(storage);
  const root=store.put(ask('一本书读完就忘怎么办'));
  const second=store.put(ask('想转行怎么起步'));
  const child=store.put(ask('找一些读书笔记',root.id));
  const sibling=store.put(ask('读书如何迁移',root.id));
  const grandchild=store.put(ask('宇宙的直径',child.id));
  const reloaded=openHistory(storage);
  assert.equal(reloaded.all().length,5);
  assert.deepEqual(reloaded.all().filter(n=>!n.parentId).map(n=>n.id),[root.id,second.id]);
  assert.equal(reloaded.get(sibling.id).parentId,root.id);
  assert.equal(reloaded.get(grandchild.id).parentId,child.id);
  assert.equal(describeNode(reloaded.get(grandchild.id)).status,'empty');
  assert.deepEqual(reloaded.get(root.id),JSON.parse(JSON.stringify(root)));
  assert.equal(storage.length,5);
});

test('the parent keeps its observed outcome while the new leaf displays only the follow-up',()=>{
  const root=ask('一本书读完就忘怎么办');
  const record=actionFor(root);
  const saved=withAction(root,record);
  assert.equal(describeNode(saved).status,'planned');
  const note='做笔记时不知道写什么';
  const feedback={outcome:'stuck',sourceId:record.sourceId,note};
  const lookup=search(root.query,{feedback}).nextQuery;
  const parent=completedAction(saved,record.id,'stuck',note,lookup);
  const child=newSearchNode({query:note,lookupQuery:lookup,feedback,result:search(lookup,{feedback})},root.id);
  assert.equal(describeNode(parent).status,'stuck');
  assert.equal(describeNode(parent).note,note);
  assert.equal(describeNode(child).query,note);
  assert.ok(child.snapshot.lookupQuery.includes(root.query));
  assert.equal(child.snapshot.result.experiment.minutes,2);
  assert.equal(describeNode(child).status,'searched');
});

test('revisiting the original action after using a different source restores the correct steps',()=>{
  const root=ask('一本书读完就忘怎么办');
  const first=actionFor(root);
  const planned=withAction(root,first);
  const id=root.snapshot.result.hits[1].id;
  const switched=withSnapshot(planned,{query:root.query,selectedId:id,result:search(root.query,{selectedId:id})});
  assert.equal(selectedAction(switched),null);
  const complete=completedAction(switched,first.id,'helped','记住了一点','适用条件');
  assert.equal(complete.snapshot.selectedId,first.sourceId);
  assert.equal(describeNode(complete).sourceTitle,first.title);
  assert.deepEqual(complete.snapshot.result.experiment.steps,first.steps);
});

test('migration is idempotent and preserves the actual saved action and source outside the demo corpus',()=>{
  const storage=memoryStorage();
  const old={id:'old',sourceId:'real',query:'以前的问题',date:'2026-11-01T11:00:00Z',
    title:'一条曾经检索的原题',url:'https://www.zhihu.com/question/123',experiment:'当时的验证',
    steps:['只在原记录中出现的步骤'],measure:'做完打勾',outcome:'helped',note:'可行'};
  storage.setItem('zhixing.journal.v1',JSON.stringify([old,old,null]));
  const migrated=openHistory(storage).all();
  assert.equal(migrated.length,1);
  assert.equal(migrated[0].snapshot.result.hits[0].title,old.title);
  assert.deepEqual(migrated[0].snapshot.result.experiment.steps,old.steps);
  assert.equal(describeNode(migrated[0]).status,'helped');
  assert.equal(openHistory(storage).all().length,1);
});

test('storage restriction, damaged rows, and multiple tabs keep valid searches usable',()=>{
  const unavailable=openHistory(null);
  unavailable.put(ask('读书'));
  assert.equal(unavailable.all().length,1);
  assert.equal(unavailable.limited,true);
  const storage=memoryStorage();
  storage.setItem('zhixing.path.v1.node:invalid','{');
  const first=openHistory(storage), second=openHistory(storage);
  const a=first.put(ask('求职')), b=second.put(ask('夜跑'));
  const key='zhixing.path.v1.node:'+b.id;
  assert.equal(first.sync({key,newValue:storage.getItem(key)}),true);
  assert.deepEqual(new Set(first.all().map(n=>n.id)),new Set([a.id,b.id]));
});

test('repeating a question from home, another branch, or the current question keeps one unchanged footprint',()=>{
  const store=openHistory(memoryStorage());
  const original=store.put(ask('读完一本书总记不住怎么办'));
  const planned=store.put(withAction(original,actionFor(original)));
  const finished=store.put(completedAction(planned,planned.actions[0].id,'helped','已经能复述','如何在实践中应用'));
  const other=store.put(ask('转行时技能如何迁移'));
  const paraphrase='看完一本书老是记不住，怎么办？';
  assert.equal(store.match({query:paraphrase,parentId:other.id}).id,original.id);
  for (const parent of [null,other.id,original.id]) {
    const reused=store.put(ask(paraphrase,parent));
    assert.deepEqual(reused,finished);
    assert.equal(reused.parentId,null);
    assert.equal(describeNode(reused).status,'helped');
  }
  assert.equal(store.all().length,2);
  assert.notEqual(store.put(ask('怎么给书做笔记',original.id)).id,original.id);
  assert.equal(withAction(finished,{...planned.actions[0],id:'repeat'}).actions.length,1);
});

test('equivalent contextual follow-ups merge only within their referent',()=>{
  const store=openHistory(memoryStorage());
  const book=store.put(ask('读书有什么用')), running=store.put(ask('如何坚持跑步'));
  const a=store.put(ask('能举个例子吗',book.id));
  assert.equal(store.put(ask('能举个例子吗？',book.id)).id,a.id);
  const b=store.put(ask('能举个例子吗',running.id));
  assert.notEqual(b.id,a.id);
  assert.equal(b.parentId,running.id);
});

test('compact pre-existing repeats, retain distinct observations, and repair descendants across reloads',()=>{
  const storage=memoryStorage(), prefix='zhixing.path.v1.node:';
  const a={...ask('读完一本书总记不住怎么办'),id:'first',date:'2026-12-01'};
  const b={...ask('看完一本书老是记不住，怎么办？',a.id),id:'repeat',date:'2026-12-02'};
  const child={...ask('我怎样整理笔记',b.id),id:'child',date:'2026-12-03'};
  const sibling={...ask('如何练习复述',a.id),id:'sibling',date:'2026-12-04'};
  const root=withAction(a,{...actionFor(a),id:'old-1',outcome:'helped',note:'记住了一点'});
  const duplicate=withAction(b,{...actionFor(b),id:'old-2',outcome:'stuck',note:'第二天忘了'});
  for (const n of [child,sibling,duplicate,root]) storage.setItem(prefix+n.id,JSON.stringify(n));
  for (let i=0;i<2;i++) {
    const store=openHistory(storage);
    assert.equal(store.all().length,3);
    assert.equal(store.get('child').parentId,'first');
    assert.equal(store.get('sibling').parentId,'first');
    assert.equal(store.get('first').parentId,null);
    assert.deepEqual(new Set(store.get('first').actions.map(a=>a.note)),new Set(['记住了一点','第二天忘了']));
    assert.equal(store.get('repeat').id,'first');
    assert.equal(storage.getItem(prefix+'repeat'),null);
  }
});

test('only actual members of a malformed old cycle are detached during repair',()=>{
  const storage=memoryStorage(), prefix='zhixing.path.v1.node:';
  for(const n of [
    {...ask('独立的子问题','a'),id:'child',date:'01'},
    {...ask('猫咪吃什么','b'),id:'a',date:'02'},
    {...ask('怎么选铅笔','a'),id:'b',date:'03'}
  ]) storage.setItem(prefix+n.id,JSON.stringify(n));
  const store=openHistory(storage);
  assert.equal(store.get('child').parentId,'a');
  assert.equal(store.get('a').parentId,null);
  assert.equal(store.get('b').parentId,'a');
});

test('refreshing a live source list on an existing node preserves the original action when the source disappears',()=>{
  const storage=memoryStorage(), store=openHistory(storage);
  const base=store.put(ask('一本书读完就忘怎么办'));
  const tracked=store.put(withAction(base,actionFor(base)));
  store.saveLiveCheck(base.id,[{title:'新查到的问题',url:'https://www.zhihu.com/question/202',excerpt:'新的依据'}]);
  const updated=store.get(base.id);
  assert.equal(store.all().length,1);
  assert.equal(updated.liveCheck.hits[0].title,'新查到的问题');
  assert.deepEqual(updated.snapshot,tracked.snapshot);
  assert.deepEqual(updated.actions,tracked.actions);
  store.saveLiveCheck(base.id,[]);
  const reopened=openHistory(storage).get(base.id);
  assert.deepEqual(reopened.liveCheck.hits,[]);
  assert.deepEqual(reopened.actions,tracked.actions);
});

test('the candidate index matches an exact Zhihu title to its original URL across history',()=>{
  const store=openHistory(memoryStorage());
  const title='怎样让阅读后的东西记在脑子里？';
  const a=store.put(ask(title));
  assert.equal(a.snapshot.result.mode,'exact');
  assert.equal(store.match({query:a.snapshot.result.hits[0].url}).id,a.id);
});

test('only explicit repeat searches increase a leaf; old records begin at one and passive reads preserve its date',()=>{
  const storage=memoryStorage();
  const old={...ask('华为 OD 好进吗'),date:'2026-11-01T08:00:00.000Z'};
  storage.setItem('zhixing.path.v1.node:'+old.id,JSON.stringify(old));
  const store=openHistory(storage);
  assert.equal(describeNode(store.get(old.id)).searchCount,1);
  assert.equal(describeNode(store.get(old.id)).lastSearchedAt,old.date);
  const matching=store.match({query:'华为od容易进吗？'});
  assert.equal(matching.id,old.id);
  const at='2026-12-02T08:00:00.000Z';
  store.recordSearch(matching.id,at);
  store.saveLiveCheck(old.id,[],at);
  store.put(matching); // A background callback still holds an older snapshot.
  assert.equal(store.get(old.id).searchCount,2);
  assert.equal(store.all().length,1);
  assert.equal(describeNode(openHistory(storage).all()[0]).lastSearchedAt,at);
  assert.equal(openHistory(storage).get(old.id).searchCount,2);
});

test('separate tabs retain every search even if they write against stale snapshots',()=>{
  const storage=memoryStorage(), a=openHistory(storage);
  const node=a.put({...ask('我想考华为 OD'),date:'2026-11-01T08:00:00.000Z'});
  const b=openHistory(storage), stale=b.get(node.id);
  const latest='2026-12-01T10:00:00.000Z';
  a.recordSearch(node.id,latest);
  b.recordSearch(node.id,'2026-12-01T09:00:00.000Z');
  a.recordSearch(node.id,'2026-12-01T09:30:00.000Z');
  b.put(stale);
  for(let i=0;i<storage.length;i++) {
    const key=storage.key(i);
    if(key.startsWith('zhixing.path.v1.activity:')) b.sync({key,newValue:storage.getItem(key)});
  }
  for(const store of [a,b,openHistory(storage)]) {
    assert.equal(store.get(node.id).searchCount,4);
    assert.equal(store.get(node.id).lastSearchedAt,latest);
  }
});

test('merged legacy footprints contribute one first search each and carry over all repeat searches',()=>{
  const storage=memoryStorage(), prefix='zhixing.path.v1.node:';
  const first={...ask('华为 OD 好进吗'),id:'first',date:'2026-11-01T08:00:00.000Z'};
  const duplicate={...ask('华为od容易进吗'),id:'other',date:'2026-12-01T08:00:00.000Z'};
  storage.setItem(prefix+duplicate.id,JSON.stringify(duplicate));
  openHistory(storage).recordSearch(duplicate.id,'2026-12-02T10:00:00.000Z');
  storage.setItem(prefix+first.id,JSON.stringify(first));
  for(let i=0;i<2;i++){
    const store=openHistory(storage);
    assert.equal(store.all().length,1);
    assert.equal(store.get(first.id).searchCount,3);
    assert.equal(store.get(duplicate.id).lastSearchedAt,'2026-12-02T10:00:00.000Z');
  }
});

test('a question with no sources owns real actions, including repeated attempts on different days',()=>{
  const storage=memoryStorage(), store=openHistory(storage), root=store.put(ask('宇宙的直径'));
  assert.equal(root.snapshot.result.hits.length,0);
  const first=makePersonalAction(root,'  找老师核对了一遍估算过程。  ',{id:'first',date:'2026-12-01',note:'  修正了单位  '});
  const second=makePersonalAction(root,first.experiment,{id:'second',date:'2026-12-02',outcome:'helped',note:'今天能独立算出'});
  assert.equal(first.experiment,'找老师核对了一遍估算过程。');
  assert.equal(first.note,'修正了单位');
  assert.equal('sourceId' in first || 'url' in first || 'title' in first,false);
  const one=store.put(withAction(root,first));
  assert.equal(describeNode(one).status,'recorded');
  const two=store.put(withAction(one,second));
  assert.equal(store.put(withAction(two,second)).actions.length,2);
  const actual=openHistory(storage).get(root.id);
  assert.deepEqual(actual.actions,[second,first]);
  assert.equal(selectedAction(actual),null);
  assert.equal(describeNode(actual).actionKind,'personal');
  assert.equal(describeNode(actual).status,'helped');
  assert.equal(describeNode(actual).sourceTitle,'');
  assert.equal(describeNode(actual).note,second.note);
  assert.equal(actual.searchCount,1);
});

test('source-backed and personal actions coexist; switching the selected answer leaves the latest real activity visible',()=>{
  const root=ask('一本书读完就忘怎么办');
  const recommendation={...actionFor(root),date:'2026-12-01'};
  const personal=makePersonalAction(root,'合上书，把三条要点复述给同事。',{date:'2026-12-02',outcome:'stuck',note:'仍漏掉了第二条'});
  const both=withAction(withAction(root,recommendation),personal);
  assert.equal(selectedAction(both).id,recommendation.id);
  const selectedId=root.snapshot.result.hits[1].id;
  const switched=withSnapshot(both,{query:root.query,selectedId,result:search(root.query,{selectedId})});
  assert.equal(selectedAction(switched),null);
  assert.equal(describeNode(switched).actionTitle,personal.experiment);
  assert.equal(describeNode(switched).note,personal.note);
  const done=completedAction(switched,personal.id,'helped','第二次复述完整了','如何延时复习');
  assert.equal(done.snapshot.selectedId,selectedId);
  assert.equal(describeNode(done).status,'helped');
  assert.equal(done.actions.length,2);
});

test('separate tabs can append different attempts to a stale snapshot and retry a submission by ID',()=>{
  const storage=memoryStorage(), tabA=openHistory(storage);
  const root=tabA.put(ask('宇宙的直径')), tabB=openHistory(storage), stale=tabB.get(root.id);
  const a=makePersonalAction(root,'列了三本书',{id:'a',date:'2026-12-01'});
  const b=makePersonalAction(stale,'给助教发邮件',{id:'b',date:'2026-12-02'});
  tabA.put(withAction(root,a)); tabB.put(withAction(stale,b));
  const retry={...a,date:'2026-12-04'};
  assert.equal(tabB.put(withAction(stale,retry)).actions.find(item=>item.id===a.id).date,a.date);
  const key='zhixing.path.v1.node:'+root.id;
  // Both tabs can write before either receives a storage event. An older
  // question snapshot must not remove separately committed action records.
  storage.setItem(key,JSON.stringify(root));
  for (const tab of [tabA,tabB]) {
    tab.sync({key,newValue:storage.getItem(key)});
    assert.deepEqual(new Set(tab.get(root.id).actions.map(action=>action.id)),new Set(['a','b']));
  }
  assert.deepEqual(new Set(openHistory(storage).get(root.id).actions.map(action=>action.id)),new Set(['a','b']));
});

test('personal actions reject empty or oversized text; a damaged action leaves the rest of the question readable',()=>{
  const root=ask('宇宙的直径');
  for(const [text,options] of [['   ',{}],['文'.repeat(501),{}],['核对',{outcome:'invented'}],
    ['核对',{note:'文'.repeat(501)}],['核对',{date:'oops'}],['核对',{id:''}]]) {
    assert.equal(makePersonalAction(root,text,options),null);
  }
  assert.equal(withAction(root,null),root);
  const valid=makePersonalAction(root,'文'.repeat(500),{note:'字'.repeat(500)});
  const invalid={...valid,id:'broken',date:'invalid'};
  const storage=memoryStorage(), key='zhixing.path.v1.node:'+root.id;
  storage.setItem(key,JSON.stringify({...root,actions:[valid,invalid]}));
  storage.setItem('zhixing.path.v1.personal:broken',JSON.stringify({nodeId:root.id,action:invalid}));
  assert.deepEqual(openHistory(storage).get(root.id).actions,[valid]);
});
