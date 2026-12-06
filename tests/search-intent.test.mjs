import test from 'node:test';
import assert from 'node:assert/strict';
import { search, planQueries } from '../dist/engine.mjs';
import { keywordPlan } from '../dist/keyword-search.mjs';
import { searchIntent, assessIntent, matchesRejectedSource } from '../dist/search-intent.mjs';

const career='如何转行到ai应用开发';
const ids=result=>result.hits.map(hit=>hit.id);
test('a career destination stays together throughout initial ranking and retries',()=>{
  const result=search(career);
  assert.deepEqual(ids(result),['ai-app-project','ai-app-java']);
  assert.ok(result.hits.every(hit=>hit.answerKind==='answer' && hit.matchKind!=='adjacent'));
  assert.deepEqual(keywordPlan(career).keywords,['AI 应用开发','转行']);
  assert.ok(planQueries(career).every(q=>/(?:ai|大模型)\s*应用开发/iu.test(q) && /转行/u.test(q)));
  assert.ok(result.paths.every(p=>/ai应用开发/iu.test(p.query)));
  assert.equal(search('我想转行').hits[0].id,'work-skills');
  assert.equal(searchIntent('后端开发如何转行').target,'');
  assert.equal(searchIntent('如何转型为 AI 应用开发').target,'AI 应用开发');
  const fromFrontend=searchIntent('从前端转到大模型应用开发');
  assert.equal(fromFrontend.target,'AI 应用开发');
  assert.ok(assessIntent(fromFrontend,'从前端工程师转行大模型应用开发').direct);
  assert.equal(assessIntent(fromFrontend,'从后端转行大模型应用开发').direct,false);
  assert.equal(searchIntent('如何转行到游戏策划').target,'游戏策划');
  assert.equal(searchIntent('想转行；希望进入游戏策划岗位').target,'游戏策划');
});

test('narrowed evidence must cover the role, transition and all current conditions',()=>{
  const options={refinement:{rootQuestion:career,turns:['只看 RAG 实战项目','不要 Java 后端']}};
  const composite=career+'；'+options.refinement.turns.join('；');
  assert.deepEqual(ids(search(composite,options)),['ai-app-project']);
  const plan=keywordPlan(composite,options);
  assert.deepEqual(plan.keywords,['AI 应用开发','转行','RAG','项目实战','排除Java 后端']);
  assert.ok([...plan.queries,...planQueries(composite,options)].every(q=>!q.includes('Java') && /RAG/iu.test(q)));
  assert.deepEqual(ids(search(career+'；只看 Java 后端结合 RAG 的项目实战')),['ai-app-java']);
  assert.equal(keywordPlan(career+'；想看 RAG 项目；只看 Java 后端的做法').queries[0],'AI 应用开发 转行 RAG 项目实战 Java 后端');
  assert.equal(search(career+'；不要培训班').hits.length,0,'both curated sources contain course promotions');
  const rows=[
    ['怎样转行才能少走弯路？','总结通用转行方法'],
    ['Python 开发转行算法岗','人工智能算法工程师求职经历与模型训练'],
    ['大模型应用开发项目教程','RAG 文档问答，纯技术教程'],
    ['大模型应用开发转行实践','用一个 RAG 项目准备面试'],
    ['Java 后端转行大模型应用开发','RAG 项目如何写入简历']
  ].map(([title,excerpt],i)=>({title,excerpt,url:'https://www.zhihu.com/answer/'+(i+1)}));
  assert.deepEqual(search(composite,{...options,liveResults:rows}).hits.map(h=>h.title),[rows[3].title]);
  assert.ok(assessIntent(searchIntent(career),rows[2].title+rows[2].excerpt).eligible);
});

test('a second non-career filter cannot replace the original subject',()=>{
  const query='硕士毕业后申博可以吗；只看非全日制';
  const rows=['非全日制硕士毕业后怎么找工作','全日制硕士毕业后申博','非全日制硕士毕业后可以申博吗'].map((title,i)=>({
    title,url:'https://www.zhihu.com/answer/'+(i+1),excerpt:title
  }));
  assert.deepEqual(search(query,{liveResults:rows}).hits.map(h=>h.title),[rows[2].title]);
  const corrected=searchIntent('怎样申请硕士；仅考虑非全日制；现在只考虑全日制');
  assert.deepEqual(corrected.conditions.map(c=>c.label),['全日制']);
});

test('reject an individual canonical or mobile answer while retaining peers on the same question',()=>{
  const rejected='https://www.zhihu.com/question/123/answer/789';
  const mobile='https://www.zhihu.com/tardis/landing/yidian/ans/789';
  assert.ok(matchesRejectedSource(mobile,[rejected]));
  assert.equal(matchesRejectedSource('https://www.zhihu.com/question/123/answer/790',[rejected]),false);
  const rows=[rejected,'https://www.zhihu.com/question/123/answer/790'].map(url=>({title:'如何转行做大模型应用开发',excerpt:'AI 应用开发转行路径',url}));
  assert.deepEqual(search(career,{feedback:{outcome:'mismatch',sourceId:'q-123',rejectedUrls:[mobile]},liveResults:rows}).hits.map(h=>h.url),[rows[1].url]);
});
