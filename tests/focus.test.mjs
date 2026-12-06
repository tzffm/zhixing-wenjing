import test from 'node:test';
import assert from 'node:assert/strict';
import { bestFocusedSource } from '../dist/focus.mjs';
import { search, planQueries } from '../dist/engine.mjs';
import { keywordPlan } from '../dist/keyword-search.mjs';
import { relatedAnswers } from '../dist/related-answers.mjs';
import { findZhihuPages } from '../dist/reference-search.mjs';
import { research } from '../agent.mjs';

const root='如何转行到 AI 应用开发';
const question='怎样用两道有标准答案的问题，检查 RAG 检索出的片段和回答引用是否一致？';
const options={focusQuestion:question};
const row=(id,title,excerpt)=>({url:'https://www.zhihu.com/answer/'+id,title,excerpt});
const generic=row(60001,'从 Java 后端转行做 AI 应用开发','第一个 RAG 项目可以从公司文档搜索入手，沿用已有接口经验。');
const titleOnly=row(60002,'如何检查 RAG 检索片段和回答引用出处','我整理了一份入门资料，涵盖转行 AI 应用开发的多个常见问题。');
const exact=row(60003,'Java 后端怎样验收 RAG 知识库项目','用两道有标准答案的问题逐条检查检索片段，再核对生成的回答是否引用了正确出处。');
const other=row(60004,'论文投稿的参考文献','整理参考文献时，逐一检查检索出的片段是否指向论文实际引用的出处。');

test('next-question ranking uses the action in the answer and retains the original subject',()=>{
  assert.deepEqual(search(root,options).hits.map(item=>item.id),['rag-retrieval-generation','ai-app-project']);
  assert.deepEqual(relatedAnswers(root,[],options).map(item=>item.title),search(root,options).hits.map(item=>item.title));
  const live=search(root,{...options,liveResults:[generic,titleOnly,other,exact]});
  assert.deepEqual(live.hits.map(item=>item.url),[exact.url]);
  assert.equal(bestFocusedSource(question,[generic,titleOnly,other,exact],{lookupQuery:root}),exact);
  assert.equal(bestFocusedSource(question,[generic,titleOnly,other,{...exact,kind:'question'}],{lookupQuery:root}),null);
});

test('a diagnostic question ranks the source explaining how to distinguish causes first',()=>{
  const focusQuestion='怎样用同一道验收题定位 RAG 问答出错的环节，是检索片段偏了，还是生成的答案没有引用依据？';
  const refinement={rootQuestion:root,turns:['我试了公司的报销制度，引用的条款总是对不上']};
  const result=search(root,{refinement,focusQuestion});
  assert.equal(result.hits[0]?.id,'rag-retrieval-generation');
  assert.equal(search(root,{focusQuestion,refinement:{rootQuestion:root,turns:['我在 RAG 项目里发现检索片段与引用的出处对不上']}}).hits[0]?.id,'rag-retrieval-generation');
  for(const term of keywordPlan(root,{refinement,focusQuestion}).queries){
    assert.match(term,/报销/u);
    assert.match(term,/引用/u);
  }
});

test('all continuation lookups keep the focus and inherited terms, even with zero direct answers',()=>{
  const scope={...options,refinement:{rootQuestion:root,turns:['只看 Java 后端 RAG 项目','不要培训班']}};
  const base=[root,...scope.refinement.turns].join('；');
  assert.deepEqual(search(base,scope).hits,[]);
  assert.ok(planQueries(base,scope).length>=2);
  for(const term of keywordPlan(base,scope).queries){
    assert.match(term,/应用开发/u);
    assert.match(term,/Java/iu);
    assert.match(term,/引用/u);
    assert.doesNotMatch(term,/培训班/u);
  }
  const noJava={...exact,title:'用 RAG 知识库做问答'};
  const rejected={...exact,url:'https://www.zhihu.com/tardis/bd/ans/60005'};
  const excluded={...exact,excerpt:exact.excerpt+' 欢迎报名培训班。'};
  assert.equal(bestFocusedSource(question,[noJava,rejected,excluded],{...scope,lookupQuery:base,feedback:{rejectedUrls:['https://www.zhihu.com/answer/60005']}}),null);
});

test('web lookup finds the focused passage and retries with the same subject',async t=>{
  const attempts=[];
  t.mock.method(globalThis,'fetch',async (_,request)=>{
    attempts.push(JSON.parse(request.body).params.arguments.query);
    const found=attempts.length===1 ? [generic,titleOnly,other] : [generic,exact];
    return Response.json({result:{structuredContent:{results:found.map(item=>({...item,text:
      item===exact ? '我做过一些适合转行 AI 应用开发的练手项目，比如搭建文档搜索系统。\n'+item.excerpt : item.excerpt}))}}});
  });
  const rows=await findZhihuPages(root,options);
  assert.deepEqual(rows.map(item=>[item.url,item.matchKind]),[[exact.url,'direct']]);
  assert.equal(rows[0].excerpt,exact.excerpt);
  assert.equal(attempts.length,2);
  assert.ok(attempts.every(term=>/应用开发/u.test(term) && /引用/u.test(term)));
});

test('official retry returns matching evidence even when the next problem omits the root career verb',async()=>{
  const calls=[];
  const report=await research(root,async term=>{
    calls.push(term);
    return calls.length===1?[generic,titleOnly,other]:[generic,exact];
  },async()=>{throw Error('The focused path uses the explicit question');},options);
  assert.deepEqual(report.items,[exact]);
  assert.deepEqual(report.trace.queries,calls);
  assert.equal(calls.length,2);
});

test('long outbound queries retain room for the subject, latest observation and selected question',()=>{
  const refinement={rootQuestion:root,turns:['最近遇到报销条款不一致。'.repeat(40)+'观察结束']};
  const plan=keywordPlan(root,{refinement,focusQuestion:'怎样核对引用原文。'.repeat(30)+'追问结束'});
  assert.ok(plan.queries.every(q=>q.length<=300 && /应用开发/u.test(q) && /引用/u.test(q)));
  assert.match(plan.queries[0],/观察结束/u);
  assert.match(plan.queries[0],/追问结束/u);
});
