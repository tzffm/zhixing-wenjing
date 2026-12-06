import test from 'node:test';
import assert from 'node:assert/strict';
import { tagFootprints,findFootprints } from '../dist/footprint-topics.mjs';
import { sameQuestion } from '../dist/question-match.mjs';

const ids=rows=>rows.map(row=>row.id);
const questions=values=>values.map((query,i)=>({id:'q'+i,query}));

test('different intents share an entity label but keep their original nodes and actions',()=>{
  const original=questions(['我想考华为od','华为 ＯＤ 好进吗','华为手机拍照怎样','华为 Mate 60 怎么选','华为 Pura 70 如何']);
  original[0].actions=[{id:'action-0',note:'做过一套机试题'}];
  original[2].sourceTags=['华为 OD'];
  const tagged=tagFootprints(original);
  assert.deepEqual(ids(tagged),ids(original));
  assert.ok(!original[0].tags);
  assert.deepEqual(tagged[0].actions,original[0].actions);
  assert.equal(tagged[0].tags[0],'华为 OD');
  assert.equal(tagged[1].tags[0],tagged[0].tags[0]);
  assert.equal(sameQuestion(original[0],original[1]),false);
  assert.equal(tagged[2].tags[0],'华为手机');
  assert.notEqual(tagged[3].tags[0],tagged[4].tags[0]);
  assert.deepEqual(ids(findFootprints(tagged,' ＃ 华为ｏｄ ','tag')),['q0','q1']);
  assert.deepEqual(ids(findFootprints(tagged,'华为　OD','tag')),['q0','q1']);
  assert.deepEqual(ids(findFootprints(tagged,'好进','question')),['q1']);
  assert.deepEqual(ids(findFootprints(tagged,'华为 好进','question')),['q1']);
});

test('older nodes gain entity, model, quoted-work and subject tags without writing to them',()=>{
  const input=questions(['南方电网考试考什么','南方电网怎么备考','iPhone16怎么样','iphone 16 如何连接耳机','iPhone 17 怎么样','我想考雅思','雅思口语如何练','硕士毕业后申博可以吗','研究生毕业后还能申请博士吗','《围城》值得读吗','Python 如何入门']);
  const nodes=tagFootprints(input);
  for(const [i,j] of [[0,1],[2,3],[5,6],[7,8]]) assert.equal(nodes[i].tags[0],nodes[j].tags[0]);
  assert.notEqual(nodes[2].tags[0],nodes[4].tags[0]);
  assert.ok(nodes[9].tags.includes('围城'));
  assert.ok(nodes[10].tags.includes('Python'));
  assert.deepEqual(ids(findFootprints(nodes,'＃iPhOnE１６')),['q2','q3']);
  assert.equal(findFootprints(nodes,'找不到的具体标签','tag').length,0);
  assert.equal(findFootprints(nodes,'　','tag').length,input.length);
  assert.ok(input.every(row=>!('tags' in row)));
});

test('a contextual follow-up inherits the subject; a new named subject starts its own tag',()=>{
  const nodes=tagFootprints([
    {id:'materials',query:'需要准备什么材料？',parentId:'exam'},
    {id:'exam',query:'我想考华为OD'},
    {id:'other',query:'那机械键盘如何选',parentId:'exam'},
    {id:'admission',query:'硕士毕业后申博可以吗',parentId:'exam'},
    {id:'interview',query:'面试有几轮',parentId:'materials'},
    {id:'orphan',query:'有哪些要求？',parentId:'absent'}
  ]);
  assert.equal(nodes[0].tags[0],'华为 OD');
  assert.equal(nodes[4].tags[0],'华为 OD');
  assert.ok(!nodes[2].tags.includes('华为 OD'));
  assert.equal(nodes[3].tags[0],'博士申请');
  assert.ok(!nodes[5].tags.includes('华为 OD'));
});
