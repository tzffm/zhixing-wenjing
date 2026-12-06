import test from 'node:test';
import assert from 'node:assert/strict';
import { search, planQueries, EXAMPLES } from '../dist/engine.mjs';
import { corpus } from '../dist/corpus.mjs';

test('each stored question can be found by exact title and retains its evidence link', () => {
  for (const source of corpus) {
    const result = search(source.title);
    assert.equal(result.mode,'exact',source.title);
    assert.equal(result.hits[0].id,source.id);
    assert.equal(result.hits[0].evidenceUrl,source.evidenceUrl);
    assert.equal(search(source.url).hits[0].id,source.id);
  }
});

test('different everyday descriptions retrieve the intended question', () => {
  const cases = [
    [EXAMPLES[0].query,'read-recall'],
    ['一本书读完就忘，想问怎么把内容留在脑子里','read-recall'],
    ['读书懂了却用不上，怎么举例','read-transfer'],
    ['找读书笔记的实例，尤其是划线摘抄','read-notes'],
    [EXAMPLES[1].query,'work-skills'],
    ['30岁零基础转行想学什么技术','work-gap'],
    ['想求职，怎样向行内人打听岗位日常','work-talk'],
    [EXAMPLES[2].query,'run-routine'],
    ['天气不好时室内跑步机和室外跑步哪个好','run-place'],
    ['下班没空，是晨跑还是夜跑','run-time'],
    ['想弄清王阳明如何解释知行合一','mind-unity'],
    ['阳明学心学思想的精髓到底是什么','mind-context'],
    ['看了一本书以后脑子一片空白','read-recall'],
    ['跨行业后如何把本领带到新岗位','work-skills'],
    ['怎么才能坚持背单词','study-vocab'],
    ['英语单词背了就忘','study-vocab'],
    ['考研英语阅读遇到生词怎么办','study-reading'],
    ['英语单词看得懂却听不懂','study-listening'],
    ['研究生怎么读英文文献','study-papers'],
    ['工作总拖延着不肯开始','focus-start'],
    ['零基础怎么自学Python','tech-python'],
    ['Java程序员怎么写简历','work-resume'],
    ['技术岗简历怎么写项目经历','work-resume'],
    ['外企面试英文自我介绍怎么说','work-interview'],
    ['考研复试怎样自我介绍','study-reexam']
  ];
  for (const [query,id] of cases) assert.equal(search(query).hits[0]?.id,id,query);
});

test('unrelated questions and blank input are honest empty results', () => {
  for (const query of ['','　 ','太阳系里哪颗行星最大','怎样给猫剪指甲','我有一个问题','一下雨，铁路是如何防汛的',
    '跑鞋尺码怎么选','王阳明出生在哪','读书节是哪天','跑步机多少钱','读书笔记用哪个APP',
    '跑步机坏了能维修吗','用Python遍历二叉树','考研复试分数线是多少','硕士毕业后申博面试要做英文自我介绍吗']) {
    const result=search(query);
    assert.equal(result.mode,'empty',query);
    assert.equal(result.hits.length,0);
    assert.deepEqual(result.experiment.sourceIds,[]);
  }
});

test('distinct needs within a subject stay distinct, including explicitly excluded clues', () => {
  for (const [query,id] of [
    ['不是想问读书笔记，而是合上书就忘','read-recall'],
    ['英语单词看得懂却听不懂','study-listening'],
    ['英语单词背了就忘','study-vocab'],
    ['外企面试英文自我介绍怎么说','work-interview'],
    ['考研复试怎样自我介绍','study-reexam']
  ]) {
    const result=search(query);
    assert.deepEqual(result.hits.filter(hit=>hit.matchKind!=='adjacent').map(hit=>hit.id),[id],query);
  }
  const missed='跑鞋尺码怎么选';
  assert.ok(planQueries(missed).every(query=>query.includes('尺码')));
});

test('answer summaries, question guides, online snippets and related reading have distinct provenance', () => {
  const result=search(EXAMPLES[0].query);
  assert.equal(result.edition,5);
  assert.equal(result.hits[0].answerKind,'answer');
  assert.ok(result.hits[0].matchedTerms.length);
  assert.equal(result.hits.find(hit=>hit.id==='read-notes').matchKind,'adjacent');
  assert.equal(result.hits.find(hit=>hit.id==='read-notes').answerKind,'question');
  const practice=search('研究生怎么读英文文献',{feedback:{outcome:'helped',sourceId:'study-papers'}});
  assert.ok(practice.nextQuery.includes('适用条件'));
  assert.equal(search('研究生怎么读英文文献').experiment.title,corpus.find(item=>item.id==='study-papers').experiment.title);
  const q='跑步机多少钱';
  const online=search(q,{liveResults:[
    {title:'在室外跑步和在跑步机上跑步效果一样吗？',url:'https://www.zhihu.com/question/413191164'},
    {title:'家用跑步机多少钱？',url:'https://www.zhihu.com/question/123456',excerpt:'不同机型的价位不同。'}
  ]});
  assert.deepEqual(online.hits.map(hit=>hit.id),['q-123456']);
  assert.equal(online.hits[0].answerKind,'snippet');
});

test('post-master doctoral eligibility surfaces the primary source and respects its scope', () => {
  const result=search('硕士毕业后申博可以吗');
  assert.ok(result.verifiedAnswer.answerText.startsWith('可以'));
  assert.deepEqual(result.verifiedAnswer.sources.map(item=>new URL(item.url).host),['yzb.sjtu.edu.cn','gs.bjtu.edu.cn']);
  assert.ok(result.experiment.title.includes('报考资格'));
  assert.ok(result.paths.every(path=>path.query.includes('申博')));
  for (const q of ['硕士毕业后申请美国博士需要多少钱','在读硕士可以硕博连读吗','本科毕业后能直接考博吗','硕士毕业后申博要哪些材料']) {
    assert.equal(search(q).verifiedAnswer,null,q);
  }
});

test('explicit selection changes the practice task and its provenance', () => {
  const original=search(EXAMPLES[0].query);
  const alternate=search(EXAMPLES[0].query,{selectedId:'read-notes'});
  assert.notEqual(alternate.experiment.title,original.experiment.title);
  assert.deepEqual(alternate.experiment.sourceIds,['read-notes']);
  assert.equal(search(EXAMPLES[0].query,{selectedId:'obsolete'}).experiment.title,original.experiment.title);
});

test('practice outcomes and personal notes influence retrieval', () => {
  const q='怎么让自己坚持跑步？';
  const original=search(q);
  const sourceId=original.hits[0].id;
  const stuck=search(q,{feedback:{outcome:'stuck',sourceId,note:'晚上没有时间，只有早上有空'}});
  assert.equal(stuck.hits[0].id,'run-time');
  assert.ok(stuck.experiment.minutes < original.experiment.minutes);
  assert.match(stuck.nextQuery,/没有时间/);
  const mismatch=search(q,{feedback:{outcome:'mismatch',sourceId}});
  assert.ok(!mismatch.hits.some(item=>item.id===sourceId));
  const helped=search(q,{feedback:{outcome:'helped',sourceId}});
  assert.notEqual(helped.experiment.title,stuck.experiment.title);
  assert.match(helped.nextQuery,/适用条件/);
});

test('search distinguishes online results from local samples and deduplicates source questions', () => {
  const url='https://www.zhihu.com/question/15744154519';
  const rows=[
    {url:url+'/answer/131434612764', title:'怎样让阅读后的东西记在脑子里？',excerpt:'用自己的话解释。'},
    {url, title:'怎样让阅读后的东西记在脑子里？'},
    {url:'https://www.zhihu.com.evil.invalid/question/2',title:'伪造来源'},
    {url:'https://www.zhihu.com@evil.invalid/question/2',title:'伪造来源'},
    {url:'javascript:alert(1)',title:'非法链接'},
    {url:'https://www.zhihu.com/search?q=cats',title:'搜索页'}
  ];
  const online=search('怎样让阅读后的东西记在脑子里？',{liveResults:rows});
  assert.equal(online.source,'live');
  assert.equal(online.mode,'exact');
  assert.equal(online.hits.length,1);
  assert.equal(online.hits[0].evidenceUrl,rows[0].url);
  assert.equal(search(EXAMPLES[0].query,{liveResults:[]}).mode,'empty');
  assert.equal(search(EXAMPLES[0].query).source,'local');
});

test('query plans preserve user phrasing, include alternate angles and respect feedback', () => {
  assert.deepEqual(planQueries(' '),[]);
  for(const query of [EXAMPLES[0].query,EXAMPLES[1].query,'太阳系里哪颗行星最大']) {
    const variants=planQueries(query);
    assert.equal(variants[0],query);
    assert.equal(variants.length,3);
    assert.equal(new Set(variants).size,variants.length);
  }
  assert.match(planQueries('我想转行',{feedback:{outcome:'stuck',note:'没有作品集'}})[1],/没有作品集/);
  assert.match(planQueries('太阳系里哪颗行星最大')[1],/定义|原理/);
});

test('a cached translated source cannot replace a Chinese original with the same answer ID',()=>{
  const query='华为 OD 面试难吗';
  const original={title:'华为 OD 面试难吗',url:'https://www.zhihu.com/question/123/answer/456',
    excerpt:'作者讲述华为 OD 的招聘流程和面试难度。'};
  const translation={title:'How difficult is the Huawei OD interview?',url:'https://www.zhihu.com/en/question/123/answer/456',
    excerpt:'The Huawei OD interview includes a coding test.'};
  const result=search(query,{liveResults:[translation,original]});
  assert.deepEqual(result.hits.map(hit=>hit.url),[original.url]);
  assert.deepEqual(search(query,{liveResults:[translation]}).hits,[]);
  const english=search(translation.title,{liveResults:[original,translation]});
  assert.deepEqual(english.hits.map(hit=>hit.url),[translation.url]);
});
