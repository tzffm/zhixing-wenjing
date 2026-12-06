import test from 'node:test';
import assert from 'node:assert/strict';
import { relatedAnswers } from '../dist/related-answers.mjs';
import { keywordPlan } from '../dist/keyword-search.mjs';

test('authored related readings follow the job target and additional language constraint',()=>{
  const query='如何转行到 AI 应用开发；只看 Java 后端的项目';
  const items=relatedAnswers(query,keywordPlan(query).keywords);
  assert.deepEqual(items.map(item=>item.author),['AI技能研究所']);
  const rejected=relatedAnswers(query,keywordPlan(query).keywords,{feedback:{rejectedUrls:[items[0].url]}});
  assert.deepEqual(rejected,[]);
});

test('keyword-related discussion links to an authored answer and preserves the narrower clue', () => {
  const subject='家用跑步机大概什么价格';
  const answers=relatedAnswers(subject,keywordPlan(subject).keywords);
  assert.ok(answers.some(answer=>answer.title.includes('跑步机')));
  assert.ok(answers.every(answer=>answer.matchedTerms.includes('跑步机') && answer.kind==='answer' && /\/(?:answer|ans)\/\d+/u.test(answer.url)));
  assert.deepEqual(relatedAnswers('第一次在新家办生日派对要怎么准备',['第一次','新家','如何','准备']),[]);
  const doctoral=relatedAnswers('硕士毕业后申博可以吗',['硕士','毕业后','申博']);
  assert.ok(doctoral.some(a=>a.title==='读博和继续工作该怎么选？' && a.url.includes('/answer/')));
});

test('the Chinese Huawei OD account is related reading for that employer, role and hiring intent', () => {
  const find=(query,options)=>relatedAnswers(query,keywordPlan(query,options).keywords,options);
  const interview='https://www.zhihu.com/answer/3573367852';
  const experience='https://www.zhihu.com/question/373824417/answer/2735870272';
  const query='华为od好进吗';
  for (const variant of [query,'我想考华为 OD','Huawei OD 好进吗']){
    const items=find(variant);
    assert.deepEqual(items.map(item=>item.url),[interview,experience]);
    assert.equal(items[0].author,'金蝉蝉挖机');
    assert.match(items[0].excerpt,/机试/u);
  }
  for(const variant of ['微软 OD 好进吗','华为 ODC 面试难度','华为 OD 工资','华为手机','只看英文资料，华为 OD 好进吗']){
    assert.ok(!find(variant).some(item=>[interview,experience].includes(item.url)),variant);
  }
  assert.deepEqual(find(query,{feedback:{rejectedUrls:[interview]}}).map(item=>item.url),[experience]);
});
