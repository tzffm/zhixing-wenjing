import test from 'node:test';
import assert from 'node:assert/strict';
import {search} from '../dist/engine.mjs';
import {recommendNextStep} from '../dist/next-step.mjs';

function context(root,turns=[],outcome='refine',repository=true) {
  const lookupQuery=[root,...turns].join('；');
  const refinement={rootQuestion:root,turns};
  const feedback=outcome==='refine'?undefined:{note:turns.at(-1) || '',outcome};
  const result=repository?search(lookupQuery,{refinement,feedback}):{hits:[]};
  return {query:turns.at(-1) || root,lookupQuery,refinement,feedback,result};
}

test('Java project feedback stays grounded in the previous career target and local answer',()=>{
  const ctx=context('如何转行到AI应用开发',['只看Java后端结合RAG项目实战']);
  assert.ok(ctx.result.hits.some(hit=>hit.id==='ai-app-java'));
  const step=recommendNextStep(ctx);
  assert.match(step.question,/Java 后端.*接口/u);
  assert.match(step.focus,/Java.*接口.*文档检索.*RAG/u);
  assert.match(step.reason,/文档检索/u);
  assert.doesNotMatch(step.question,/引用|拒答/u);
  assert.deepEqual(recommendNextStep(ctx),step);
  assert.notEqual(recommendNextStep(ctx,{asked:[{query:step.question}]}).question,step.question);
});

test('a new bottleneck or successful outcome changes the question after the same first action',()=>{
  const root='如何转行到AI应用开发', prior='只看Java后端结合RAG项目实战';
  const blocked=context(root,[prior,'知识库问答的引用经常对不上'],'stuck');
  const success=context(root,[prior,'这个知识库问答已经跑通了，想用新文档测试'],'helped');
  assert.match(recommendNextStep(blocked).question,/检索片段.*引用依据/u);
  assert.match(recommendNextStep(success).question,/新|没见过/u);
  const newIssue=context(root,[prior,'调用接口总是报错 429'],'stuck');
  assert.match(recommendNextStep(newIssue).question,/429/u);
});

test('reading and doctorate follow the observed problem without adding an example school',()=>{
  const reading=context('书一合上就记不住了',['我的笔记只有摘抄，自己复述不出来'],'stuck');
  assert.match(recommendNextStep(reading).question,/摘抄.*回答/u);
  const admission=context('硕士毕业后申博可以吗',['想知道推荐信和材料该怎么准备']);
  const step=recommendNextStep(admission);
  assert.match(step.focus,/申博.*材料.*推荐信/u);
  assert.doesNotMatch(step.question,/上交大|北交大|北京交通|上海交通/u);
});

test('public evidence outside the catalog can supply a more specific next question',()=>{
  const ctx=context('家用路由器晚上断流怎么办',['路由器断流'],'stuck',false);
  const page={url:'https://www.zhihu.com/question/101/answer/107',
    title:'路由器断流时怎么区分无线干扰和线路故障？',
    excerpt:'可以在家用路由器断流时用有线和无线两类设备对照，分别排查无线干扰和线路故障。'};
  const questionOnly={url:'https://www.zhihu.com/question/123',kind:'question',
    title:'路由器断流时怎么修改服务器的时钟和频率？'};
  assert.equal(recommendNextStep(ctx,{pages:[questionOnly,page]}).question,page.title);
  assert.equal(recommendNextStep(ctx,{pages:[page]}).question,page.title);
  ctx.feedback.rejectedUrls=[page.url];
  assert.notEqual(recommendNextStep(ctx,{pages:[page]}).question,page.title);
  assert.notEqual(recommendNextStep(ctx,{asked:[page.title],pages:[page]}).question,page.title);
});

test('a vague request without evidence asks for an observable result before searching',()=>{
  const ctx=context('怎么搞定这个',['都没用'],'stuck',false);
  const step=recommendNextStep(ctx);
  assert.equal(step.clarify,true);
  assert.equal(step.focus,'');
  assert.match(step.question,/实际.*结果/u);
  assert.equal(recommendNextStep(ctx,{asked:[step.question]}),null);
  const purchase=context('我想买一辆自行车',['还是不知道'],'stuck',false);
  assert.equal(recommendNextStep(purchase).clarify,true);
  assert.match(recommendNextStep(purchase).question,/做什么.*预算/u);
});

test('an empty feedback note uses the outcome of the last action; a corrected direction excludes earlier topics',()=>{
  const root='如何转行到AI应用开发';
  const solved=context(root,[],'helped');
  solved.feedback.priorAction='给知识库问答写两道验收题';
  const blocked=context(root,[],'stuck');
  assert.notEqual(recommendNextStep(solved).question,recommendNextStep(blocked).question);
  assert.doesNotMatch(recommendNextStep(solved).question,/出错/u);
  assert.match(recommendNextStep(context(root,['只看Agent方案，不想做RAG'])).question,/Agent/u);
  assert.doesNotMatch(recommendNextStep(context(root,['其实我改成转行到数据分析了'],'mismatch')).question,/RAG|知识库|AI 应用/u);
});

test('specific observations remain in focus for an exam or a purchase without catalog evidence',()=>{
  const exam=context('我想考华为od',['刷题没问题，但不知道机试怎么分配时间'],'stuck',false);
  assert.match(recommendNextStep(exam).question,/华为 OD 机试.*限时模拟/u);
  const bike=context('我想买一辆自行车',['只有800元预算'],'refine',false);
  assert.match(recommendNextStep(bike).question,/800元.*总价/u);
});
