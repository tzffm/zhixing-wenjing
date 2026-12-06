import test from 'node:test';
import assert from 'node:assert/strict';
import {buildRefinement} from '../dist/refinement.mjs';
import {newSearchNode,openHistory,withSnapshot} from '../dist/history.mjs';

const result={hits:[],paths:[],experiment:{steps:[]}};
const start='如何转行到 AI 应用开发';
const python='只会 Python，不想做算法岗';
const rag='想做 RAG 项目，没有 GPU';
const node=(text,parent,store)=>newSearchNode({query:text,result,...buildRefinement(text,parent,store?.get)},parent?.id);

test('feedback combines the career target and successive user observations without accumulating duplicates',()=>{
  const root=node(start),child=node(python,root);
  const combined=buildRefinement(rag,child);
  assert.equal(combined.lookupQuery,[start,python,rag].join('；'));
  assert.deepEqual(combined.refinement,{rootQuestion:start,turns:[python,rag]});
  assert.deepEqual(buildRefinement('',child),buildRefinement(python,root));
  assert.deepEqual(buildRefinement(python+'？',child),buildRefinement(python,root));
  assert.equal(buildRefinement('独立搜索').lookupQuery,'独立搜索');
});

test('older linked nodes reconstruct user words and ignore a generated suggestion from an empty feedback form',()=>{
  const root={id:'r',query:start,snapshot:{}};
  const clue={id:'c',parentId:'r',query:start+' '+python,snapshot:{lookupQuery:'旧检索串'}};
  const generated={id:'g',parentId:'c',query:'怎样梳理可迁移经验？',snapshot:{feedback:{outcome:'mismatch',note:''}}};
  const map=new Map([root,clue,generated].map(n=>[n.id,n]));
  assert.equal(buildRefinement(rag,generated,id=>map.get(id)).lookupQuery,[start,python,rag].join('；'));
});

test('a follow-up from a personal action carries the original question, the attempt, and the whole observation',()=>{
  const parent=node(python,node(start));
  const attempt='我搭了一个 RAG 文档检索项目';
  const observation='逐条对照输出和引用。'.repeat(39)+'只看 Java 后端的实现';
  const next=buildRefinement([attempt,observation],parent);
  assert.deepEqual(next.refinement,{rootQuestion:start,turns:[python,attempt,observation]});
  assert.ok(next.lookupQuery.length<=300);
  assert.ok(next.lookupQuery.includes(attempt));
  assert.ok(next.lookupQuery.endsWith('只看 Java 后端的实现'));
  assert.deepEqual(buildRefinement([attempt,''],parent),buildRefinement(attempt,parent));
});

test('the transport limit leaves the latest exclusion and original target searchable; the stored context remains complete',()=>{
  const old={rootQuestion:'我想了解'+'相关实际经历'.repeat(38)+'以便转行到 AI 应用开发',turns:[python.repeat(30)]};
  const last='我希望了解'+rag.repeat(20)+'，不要培训班';
  const refined=buildRefinement(last,{id:'a',snapshot:{refinement:old}});
  assert.ok(refined.lookupQuery.length<=300);
  assert.ok(refined.lookupQuery.includes('AI 应用开发'));
  assert.ok(refined.lookupQuery.endsWith('不要培训班'));
  assert.deepEqual(refined.refinement,{rootQuestion:old.rootQuestion,turns:[...old.turns,last]});
});

test('history restores full observation scope, including constraints beyond the 300-character transport window',()=>{
  const values=new Map(),storage={get length(){return values.size;},key:i=>[...values.keys()][i],
    getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
  const store=openHistory(storage);
  const original=store.put(node(start)), first=store.put(node(python,original)), child=store.put(node(rag,first));
  assert.equal(store.put(node(rag,child)).id,child.id);
  const other=store.put(node('如何转行到数据分析')),separate=store.put(node(python,other));
  assert.notEqual(separate.id,first.id);
  const updated=withSnapshot(child,{query:rag,result,lookupQuery:child.snapshot.lookupQuery});
  store.put(updated);
  const restored=openHistory(storage);
  assert.equal(restored.put(node(rag,first)).id,child.id);
  assert.deepEqual(restored.get(child.id).snapshot.refinement,{rootQuestion:start,turns:[python,rag]});
  const tail=Array.from({length:14},(_,i)=>'需要能在自己的电脑里复现的中文资料，并提供源码和项目复盘'+i);
  const mixed=originalText=>({id:'old',snapshot:{refinement:{rootQuestion:start,turns:[originalText,...tail]}}});
  const oldA=mixed('仅远程'),oldB=mixed('仅现场'),a=node(rag,oldA),b=node(rag,oldB);
  assert.equal(a.snapshot.lookupQuery,b.snapshot.lookupQuery);
  assert.notEqual(restored.put(a).id,restored.put(b).id);
});
