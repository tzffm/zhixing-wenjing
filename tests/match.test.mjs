import test from 'node:test';
import assert from 'node:assert/strict';
import {sameQuestion,questionKeys} from '../dist/question-match.mjs';

function check(expected,a,b) {
  assert.equal(sameQuestion(a,b),expected,JSON.stringify([a,b]));
  assert.equal(sameQuestion(b,a),expected);
  if(expected) assert.ok(questionKeys(a).some(key=>questionKeys(b).includes(key)),'equivalent questions must share an index bucket');
}

test('shared recruiting topic keeps different questions, equivalent entry questions reuse a footprint',()=>{
  check(false,'我想考华为od','华为 OD 好进吗');
  check(true,'华为od好进吗','华为 ＯＤ 容易进吗？');
  check(false,'华为od容易进吗','应届生进华为OD容易吗');
});

test('same Chinese intent survives rephrasing, politeness and width differences',()=>{
  for (const [a,b] of [
    ['请问，读完书就忘怎么办？','看完书总记不住怎么办'],
    ['以前看过一个问题，说书一合上就记不住了','怎么记住读过的书'],
    ['怎样坚持跑步？','跑步怎么坚持下去'],
    ['如何养成跑步习惯','怎么让自己坚持跑步？'],
    ['想转行，但不知道过去的经验还能用在哪','换行业后原来的经验可以怎么用'],
    ['什么是知行合一？','请问，知行合一是什么？谢谢！'],
    ['  怎么学习英语呀？','如何学英语'],
    ['我想请问一下：怎么坚持跑步？','怎么坚持跑步'],
    ['如何提升睡眠质量？','睡眠质量怎么提高'],
    ['有什么方法改善睡眠质量？','改善睡眠质量的方法有哪些'],
    ['苹果为什么会变红？','苹果会变红的原因是什么？'],
    ['如何安装 Python','Python 怎么安装？'],
    ['跑完５公里多久能恢复？','跑完5公里多久能恢复？']
  ]) check(true,a,b);
  check(false,'  ','？');
});

test('same topic does not swallow a new question, person, constraint or technical term',()=>{
  for (const [a,b] of [
    ['读完书就忘怎么办','为什么读完书就忘'],
    ['读完书就忘怎么办','我记得但就是用不上怎么办'],
    ['如何坚持跑步','不想坚持跑步怎么办'],
    ['早上如何坚持跑步','晚上如何坚持跑步'],
    ['读完书就忘了作者名字怎么办','读完书就忘了情节怎么办'],
    ['每天跑3公里合适吗','每天跑5公里合适吗'],
    ['朱熹如何谈知行','王阳明如何谈知行'],
    ['读完《看书》就忘怎么办','读完《读书》就忘怎么办'],
    ['C++怎么学','C怎么学'],['C#怎么学','C怎么学'],
    ['1.5公里需要多久','15公里需要多久'],['red sea','redsea'],
    ['对我有用吗','对我没用吗']
  ]) check(false,a,b);
});

test('follow-ups match only when their referent is the same',()=>{
  check(true,{query:'那怎么办？',parentId:'p'},{query:'那怎么办',parentId:'p'});
  check(true,'能举个例子吗？','请问能举个例子吗');
  for (const query of ['怎么做？','举个例子','然后呢','为什么会这样？','还有别的方法吗','没用']) {
    check(false,{query,parentId:'读书'},{query,parentId:'跑步'});
    check(false,{query,parentId:'读书'},{query});
  }
  check(true,{query:'怎么做',parentId:'a',lookupQuery:'怎么做 阅读主动回忆'},{query:'怎么做',parentId:'b',snapshot:{lookupQuery:'怎么做 阅读主动回忆'}});
  check(false,{query:'遇到阻碍',parentId:'a',lookupQuery:'阅读时 遇到阻碍'},{query:'遇到阻碍',parentId:'b',lookupQuery:'跑步时 遇到阻碍'});
  check(true,{query:'如何养成跑步习惯',parentId:'读书'},{query:'怎样坚持跑步',parentId:'工作'});
});

test('direct Zhihu question and answer links retain stable IDs and official origin',()=>{
  const question='https://www.zhihu.com/question/12345';
  check(true,question+'?utm_source=demo','https://m.zhihu.com/question/12345/answer/910#review');
  check(true,question,'知乎问题ID：12345');
  check(true,question,'https://www.zhihu.com/tardis/sogou/qus/12345');
  check(true,question+'/answer/910','https://www.zhihu.com/tardis/bd/ans/910');
  check(false,question,question+'1');
  check(false,question,'https://www.zhihu.com.evil.test/question/12345');
  check(false,question,'https://www.zhihu.com/question/12345上说的对吗？');
});

test('only an exact source title can connect a saved result to a pasted link',()=>{
  const title='怎样让阅读后的东西记在脑子里？';
  const url='https://www.zhihu.com/question/15744154519';
  const hit={title,url,evidenceUrl:url+'/answer/131434612764'};
  const snapshot={result:{mode:'exact',hits:[hit]}};
  check(true,{query:title,snapshot},{query:url});
  check(true,{query:url,snapshot},{query:title});
  check(true,{query:title,snapshot},{query:'https://www.zhihu.com/tardis/bd/ans/131434612764'});
  check(false,{query:'怎么做读书笔记',snapshot},{query:url});
  check(false,{query:title,snapshot:{result:{mode:'related',hits:[hit]}}},{query:url});
  check(false,{query:'怎么做读书笔记',snapshot},{query:'怎么检验记忆效果',snapshot});
});
