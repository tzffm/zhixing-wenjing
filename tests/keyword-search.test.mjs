import test from 'node:test';
import assert from 'node:assert/strict';
import { keywordPlan } from '../dist/keyword-search.mjs';
import { research } from '../agent.mjs';

test('turns a conversational question into a keyword search and a conservative synonym retry', () => {
  const {keywords,queries}=keywordPlan('请问一下，硕士毕业后申博可以吗？');
  assert.deepEqual(keywords,['硕士','毕业后','申博']);
  assert.equal(queries[0],'硕士 毕业后 申博');
  assert.ok(queries.includes('硕士 毕业后 申请博士'));
  assert.equal(new Set(queries).size, queries.length);
});

test('keeps negation, scope, limits, institution names and technical identifiers', () => {
  for (const [query, anchors] of [
    ['请问在职非全日制硕士没有论文还可以申请香港中文大学的博士吗？',['在职','非全日制','没有论文','香港中文大学','博士']],
    ['2026年在上海租房不通过中介，应该注意哪些问题？',['2026年','上海','租房','不通过中介']],
    ['怎样在5000元以内配一台能剪4K视频的电脑？',['5000元以内','4K','视频','电脑']],
    ['C++ 和 C# 在 Windows 11 上有什么区别？',['C++','C#','Windows 11','区别']],
    ['《怎么办》是谁写的？',['《怎么办》']],
    ['博物馆青铜器怎么修复？',['青铜器','修复']],
    ['适合过敏体质且不含牛奶的早餐有什么推荐？',['不含牛奶','早餐']],
    ['备考研究生时，背过的英语单词老是忘怎么办？',['备考','研究生']]
  ]) {
    const plan=keywordPlan(query);
    for (const keyword of anchors) assert.ok(plan.keywords.includes(keyword),query+' → '+plan.keywords.join(' / '));
    for (const retry of plan.queries) for (const term of anchors) assert.ok(retry.includes(term),retry+' lost '+term);
  }
});

test('reason, place, differences and cost remain recognizable across rewrites', () => {
  assert.ok(keywordPlan('王阳明出生在哪里').queries.includes('王阳明 出生地'));
  assert.ok(keywordPlan('福建土楼为什么建成圆形').queries.some(query=>query.includes('原因')));
  assert.ok(keywordPlan('跑步机多少钱').queries.some(query=>query.includes('价格')));
  assert.ok(keywordPlan('C++ 和 C# 的性能有什么区别').queries[0].includes('区别'));
  assert.deepEqual(keywordPlan('  '),{keywords:[],queries:[]});
  const url='https://www.zhihu.com/question/12345';
  assert.deepEqual(keywordPlan(url),{keywords:[url],queries:[url]});
});

test('preserves the employer, role and separate difficulty or preparation intent', () => {
  for (const q of ['华为od好进吗','华为 OD 容易进吗','华为OD难不难进','How hard is it to get into Huawei OD?']) {
    const plan=keywordPlan(q);
    assert.deepEqual(plan.keywords.map(word=>word.toLowerCase()),[/huawei/iu.test(q)?'huawei':'华为','od','入职难度']);
    assert.ok(plan.queries.some(term=>/招聘.*面试/u.test(term)));
  }
  assert.deepEqual(keywordPlan('我想考华为od').keywords,['华为','od','求职准备']);
  assert.ok(keywordPlan('我想考华为认证').keywords.includes('报考'));
  for (const q of ['这道门容易进吗','华为园区好进吗','清华大学好进吗']) {
    assert.ok(!keywordPlan(q).keywords.includes('入职难度'),q);
  }
});

test('sparse official results trigger a keyword retry and retain provider attribution', async () => {
  const query='请问硕士毕业后申博可以吗';
  const a={url:'https://www.zhihu.com/answer/42',author:'甲',excerpt:'片段甲',title:'申请心得'};
  const b={url:'https://www.zhihu.com/answer/43',author:'乙',excerpt:'片段乙',title:'毕业以后申请'};
  const run=await research(query,async q=>q===query?[a]:[a,b],async()=>null);
  assert.deepEqual(run.trace.queries,[query,'硕士 毕业后 申博']);
  assert.deepEqual(run.items,[a,b]);
});

test('keeps the Chinese subject when acronyms, employer aliases and source language instructions appear together', () => {
  assert.deepEqual(keywordPlan('华为od好进吗，只看中文回答'),keywordPlan('华为od好进吗'));
  const mixed=keywordPlan('Huawei OD 好进吗');
  assert.equal(mixed.queries[1],'华为 OD 招聘 机试 面试 难度');
  for (const [query,subject] of [
    ['RAG 怎样评估召回效果，只要英文资料','RAG 怎样评估召回效果'],
    ['如何转行到 AI 应用开发，只看中文','如何转行到 AI 应用开发']
  ]) assert.deepEqual(keywordPlan(query),keywordPlan(subject));
  assert.ok(keywordPlan('英语面试应该如何准备').queries.some(q=>q.includes('英语') && q.includes('面试')));
});
