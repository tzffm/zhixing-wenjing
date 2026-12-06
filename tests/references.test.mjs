import test from 'node:test';
import assert from 'node:assert/strict';
import { findZhihuPages } from '../dist/reference-search.mjs';
import { admissionAnswer } from '../dist/admission.mjs';
import { sameQuestion } from '../dist/question-match.mjs';
import { keywordPlan } from '../dist/keyword-search.mjs';

test('a broad answer can arrive first while the intact Chinese subject excludes unrelated animals', async t=>{
  const question='龟背竹的叶子发黄，该怎么养？';
  const plant={url:'https://www.zhihu.com/answer/111',title:'龟背竹叶子发黄怎么办？',
    text:'龟背竹的叶子发黄时，可以先观察叶片的位置和盆土的湿度，再检查光照。'};
  const turtle={url:'https://www.zhihu.com/answer/112',title:'龟怎么养？',
    text:'养龟时要按龟的种类选择水深、晒背平台和饲料，发现发黄的叶子也要及时清理。'};
  const complete=rows=>Response.json({result:{structuredContent:{results:rows}}});
  let releasePrimary;
  const primary=new Promise(resolve=>{releasePrimary=resolve;});
  const attempts=[];
  t.mock.method(globalThis,'fetch',async (_url,opts)=>{
    const args=JSON.parse(opts.body).params.arguments;
    attempts.push(args);
    return args.includeDomains.includes('zhuanlan.zhihu.com') ? complete([turtle,plant]) : primary;
  });
  assert.equal(keywordPlan(question).keywords[0],'龟背竹');
  let interim;
  const found=findZhihuPages(question,{onResults:rows=>{
    if(!interim){interim=rows;releasePrimary(complete([turtle]));}
  }});
  const result=await found;
  assert.equal(attempts.length,2);
  assert.equal(attempts[0].query,question);
  assert.ok(attempts[1].query.includes('龟背竹'));
  assert.deepEqual(interim.map(x=>x.url),[plant.url]);
  assert.deepEqual(result.map(x=>x.url),[plant.url]);
});

test('a complete MCP result displays without waiting for the SSE connection to close', async t=>{
  const text='龟背竹的叶子发黄时，可以先检查盆土的干湿，再看叶片的新老位置。';
  const rows=[1,2].map(n=>({title:'龟背竹叶子发黄怎么办？',url:'https://www.zhihu.com/answer/'+n,text}));
  let cancelled=false,calls=0;
  t.mock.method(globalThis,'fetch',()=>{
    calls++;
    const bytes=new TextEncoder().encode('event: message\r\ndata: '+JSON.stringify({result:{structuredContent:{results:rows}}})+'\r\n\r\n');
    return new Response(new ReadableStream({
      start(c){c.enqueue(bytes.slice(0,77));c.enqueue(bytes.slice(77));},
      cancel(){cancelled=true;}
    }),{headers:{'Content-Type':'text/event-stream; charset=UTF-8'}});
  });
  const found=await findZhihuPages('龟背竹的叶子发黄，该怎么养？');
  assert.equal(found.length,2);
  assert.equal(calls,1);
  assert.equal(cancelled,true);
});

test('an empty fast index falls back to the full narrow search and strict named subjects never use lite', async t=>{
  const requests=[];
  const source={url:'https://www.zhihu.com/answer/789',title:'新手怎么养好一只乌龟？',
    text:'刚开始养乌龟时先确认乌龟的种类，再选择能让它正常活动的饲养空间。'};
  t.mock.method(globalThis,'fetch',async (_,options)=>{
    const args=JSON.parse(options.body).params.arguments;
    requests.push(args);
    const results=!args.type && !args.includeDomains.includes('zhuanlan.zhihu.com') ? [source] : [];
    return Response.json({result:{structuredContent:{results}}});
  });
  const rows=await findZhihuPages('新手怎么养好一只乌龟？',{fastStart:true});
  assert.deepEqual(requests.map(a=>[a.type||'auto',a.includeDomains.includes('zhuanlan.zhihu.com')]),
    [['lite',false],['auto',true],['auto',false]]);
  assert.ok(!requests[0].includeText);
  assert.ok(rows.some(r=>r.url===source.url && r.excerpt));
  requests.length=0;
  await findZhihuPages('龟背竹的叶子发黄，该怎么养？',{fastStart:true});
  assert.equal(requests.length,2);
  assert.ok(requests.every(args=>!args.type));
});

test('a named destination and later requirements constrain every web result and retry', async t=>{
  const root='如何转行到 AI 应用开发';
  const turn='只看 Java 后端结合 RAG 的项目实战';
  const row=(id,title,text)=>({url:'https://www.zhihu.com/answer/'+id,title,text});
  const weak=row('80801','我是怎么成功转行的？','换职业时我把之前的岗位技能和意向职位的要求做了一次对照。');
  const algorithm=row('80802','怎样转行 AI 算法岗？','结合 Java 和 RAG 的项目了解大模型训练岗位需求，学习训练框架。');
  const base=row('80803','如何入行大模型应用开发？','从现有语言基础入手转行大模型应用开发，先调用模型接口并评估结果。');
  const exact=row('80804','我如何从 Java 后端转行大模型应用开发','用 Java 调模型接口做 RAG 实战项目，开发一个带文档出处的知识库系统。');
  const attempts=[];
  t.mock.method(globalThis,'fetch',async (_,opts)=>{
    attempts.push(JSON.parse(opts.body).params.arguments.query);
    return Response.json({result:{structuredContent:{results:attempts.length===1?[weak,algorithm,base]:[weak,algorithm,base,exact]}}});
  });
  const rows=await findZhihuPages([root,turn].join('；'),{refinement:{rootQuestion:root,turns:[turn]}});
  assert.equal(attempts.length,2);
  assert.ok(attempts.every(term=>/应用开发/u.test(term) && /Java/iu.test(term) && /RAG/iu.test(term)));
  assert.deepEqual(rows.map(item=>[item.url,item.matchKind]),[[exact.url,'direct']]);
  const rejected=await findZhihuPages(root,{feedback:{rejectedUrls:['https://www.zhihu.com/tardis/bd/ans/80804']}});
  assert.ok(rejected.every(item=>item.url!==exact.url && item.url!==weak.url && item.url!==algorithm.url));
});

test('subject and problem outweigh conversational modifiers when ordering answers', async t => {
  t.mock.method(globalThis,'fetch',async()=>Response.json({result:{structuredContent:{results:[
    {title:'初学摄影的入门经验',url:'https://www.zhihu.com/question/110/answer/2001',text:'摄影刚入门选这款镜头的原因主要是它的价格和便携性。'},
    {title:'拍夜景照片为什么总是模糊？',url:'https://www.zhihu.com/question/110/answer/2002',text:'夜间拍摄时快门时间较长，手抖会让照片模糊，需要稳定相机。'}
  ]}}}));
  const found=await findZhihuPages('我刚学摄影，拍夜景为什么总是糊');
  assert.ok(found[0].url.endsWith('/2002'));
});

test('employer and role must match in the reader’s language', async t=>{
  const listing = (id,title,text)=>({url:'https://www.zhihu.com/answer/'+id,title,text});
  const offers=listing(301,'华为 OD 好进吗？','我面过的华为 OD 岗位之间，录用门槛随部门和当期招聘名额而变。');
  const coding=listing(302,'What preparations should I make for Huawei OD recruitment?-zhihu','The current Huawei OD online coding test is quite challenging, mostly consisting of LeetCode medium-level questions.');
  const age=listing(303,'Huawei OD employee, what is the maximum age one can work?','The author describes his career plans after working at Huawei OD.');
  const demand=listing(304,'鸿蒙开发是否已成为人才需求的「新增长点」？','华为公布了开发者数据。Its model for recruiting good engineers who write code is changing.');
  const other=listing(305,'微软 OD 入职难度和流程','同事说微软 OD 的录用门槛会随部门而变，还介绍了笔试和面试的流程。');
  const subcode=listing(306,'华为 OD2 入职难度','这个明确标记为 OD2 的岗位公布了自己的招聘门槛。');
  const results=[demand,age,other,subcode,coding,offers];
  t.mock.method(globalThis,'fetch',async()=>Response.json({result:{structuredContent:{results}}}));
  const chinese=await findZhihuPages('华为od好进吗');
  assert.deepEqual(chinese.map(r=>[r.url,r.matchKind]),[[offers.url,'direct']]);
  const rows=await findZhihuPages('How hard is it to get into Huawei OD?');
  assert.deepEqual(rows.map(r=>r.url),[coding.url]);
  assert.deepEqual(rows.map(r=>r.matchKind),['related']);
  assert.equal(rows[0].excerpt,coding.text);
  const prep=await findZhihuPages('我想考华为od');
  assert.deepEqual(prep.map(r=>r.url),[offers.url]);
});

test('translations cannot surface while a Chinese original is being retrieved', async t=>{
  const original={title:'华为 OD 入职难度如何？',url:'https://www.zhihu.com/answer/317',
    highlights:['The Huawei OD interview process includes a coding test.','笔试过了还有几轮面试，华为 OD 的录用门槛随岗位而变。']};
  const mirror={title:'What is the hiring bar for Huawei OD? - 知乎',url:'https://www.zhihu.com/en/answer/317',
    text:'Candidates for Huawei OD describe the hiring bar as competitive.'};
  const article={title:'怎么准备华为OD？怎么应对华为OD机考？',url:'https://zhuanlan.zhihu.com/p/319'};
  const mislabeled={...mirror,title:original.title,url:'https://www.zhihu.com/answer/318'};
  const attempts=[], interim=[];
  t.mock.method(globalThis,'fetch',async (_,opts)=>{
    attempts.push(JSON.parse(opts.body).params.arguments);
    const results=attempts.length===1 ? [mirror,mislabeled,article] : [mislabeled,original,mirror];
    return Response.json({result:{structuredContent:{results}}});
  });
  const found=await findZhihuPages('华为OD好进吗',{onResults:batch=>interim.push(batch)});
  assert.deepEqual(interim.map(batch=>batch.map(row=>row.url)),[[article.url]]);
  assert.equal(attempts.length,2);
  assert.equal(attempts[0].query,'华为OD好进吗');
  assert.deepEqual(attempts[0].includeText,['华为']);
  assert.match(attempts[1].query,/华为.*od.*面试.*难度/iu);
  assert.deepEqual(attempts[1].includeText,['华为']);
  assert.deepEqual(found.map(row=>[row.url,row.excerpt]),[[original.url,original.highlights[1]],[article.url,'']]);
});

test('English employer aliases and follow-up constraints survive Chinese retries', async t=>{
  const attempts=[];
  t.mock.method(globalThis,'fetch',async (_,opts)=>{
    attempts.push(JSON.parse(opts.body).params.arguments);
    return Response.json({result:{structuredContent:{results:[]}}});
  });
  await findZhihuPages('Huawei OD 好进吗');
  assert.equal(attempts[0].query,'Huawei OD 好进吗');
  assert.deepEqual(attempts[0].includeText,['华为']);
  assert.match(attempts[1].query,/华为.*OD.*面试/iu);
  attempts.length=0;
  await findZhihuPages('RAG怎么用');
  assert.equal(attempts[0].includeText,undefined);
  const root='如何转行到 AI 应用开发', note='只看 Java 后端结合 RAG 的项目实战';
  attempts.length=0;
  await findZhihuPages(root,{refinement:{rootQuestion:root,turns:[note]}});
  assert.equal(attempts.length,2);
  assert.ok(attempts.every(({query})=>query.includes('应用开发') && /Java/iu.test(query) && /RAG/iu.test(query)));
});

test('English-only results on both passes yield no fabricated Chinese answer', async t=>{
  const mirror={title:'What is RAG and how do you use it?',url:'https://en.zhihu.com/question/321',
    text:'RAG lets an application retrieve documents to ground an answer.'};
  const interim=[];
  t.mock.method(globalThis,'fetch',async()=>Response.json({result:{structuredContent:{results:[mirror]}}}));
  assert.deepEqual(await findZhihuPages('RAG怎么用',{onResults:batch=>interim.push(batch)}),[]);
  assert.deepEqual(interim,[]);
});

test('a section heading alone is not published as an answer excerpt', async t=>{
  const row={title:'能去华为OD很厉害吗?',url:'https://www.zhihu.com/answer/413',
    author:'关于作者 知乎用户',highlights:['华为OD的面试经验分享：']};
  const detail='我当时先做机考，过了之后才约到团队的技术面试。';
  t.mock.method(globalThis,'fetch',async()=>Response.json({result:{structuredContent:{results:[row]}}}));
  let [answer]=await findZhihuPages('华为od好进吗');
  assert.equal(answer.url,row.url);
  assert.equal(answer.excerpt,'');
  assert.equal(answer.author,'');
  assert.equal(answer.matchKind,'related');
  row.highlights.push('我之前有机会在华为OD工作了一段时间。',detail);
  [answer]=await findZhihuPages('华为od好进吗');
  assert.equal(answer.excerpt,detail);
});

test('standalone short Latin search terms do not match the inside of another token', async t=>{
  t.mock.method(globalThis,'fetch',async()=>Response.json({result:{structuredContent:{results:[
    {url:'https://www.zhihu.com/answer/401',title:'Good design and code',text:'A new model for product design.'},
    {url:'https://www.zhihu.com/answer/402',title:'OD岗位面试',text:'我参加了该岗位组织的一场笔试和两轮面试。'}
  ]}}}));
  const rows=await findZhihuPages('od');
  assert.deepEqual(rows.map(r=>r.url),['https://www.zhihu.com/answer/402']);
});

test('application materials and timing use their own sections and jurisdiction', () => {
  const eligible = admissionAnswer('硕士毕业后申博可以吗？');
  assert.ok(eligible.answerText.startsWith('可以'));
  const [materials, timing] = eligible.followups.map(admissionAnswer);
  assert.match(materials.answerText,/推荐信/);
  assert.match(timing.answerText,/院系/);
  assert.match(materials.sources[0].note,/第五部分/);
  assert.match(timing.sources[0].note,/第四部分/);
  for (const query of ['硕士毕业后美国申博可以吗','硕士毕业后申博的学费是多少','硕士毕业后申请北京大学博士可以吗','2030年硕士毕业申博可以吗','没有硕士学位能申请博士吗','博士毕业后还可以申请硕士吗'])
    assert.equal(admissionAnswer(query),null,query);
  assert.equal(sameQuestion('硕士毕业后申博可以吗？','研究生毕业还能读博吗'),true);
  assert.equal(sameQuestion('硕士毕业后申博可以吗？','硕士毕业后去加拿大读博可以吗'),false);
});

test('keyword search handles SSE metadata order, real Zhihu formats and alternative aliases', async t => {
  const query = '潜水相机怎么选';
  const attempts=[];
  t.mock.method(globalThis,'fetch',async (url,options) => {
    assert.equal(new URL(url).hostname,'mcp.exa.ai');
    assert.equal(options.credentials,'omit');
    const args=JSON.parse(options.body).params.arguments;
    assert.ok(args.query.includes('相机'));
    assert.ok(args.includeDomains.length);
    const content=[{type:'text',text:[
      'Title: 潜水相机怎么选？','Author: 海边散步','Published: N/A','URL: https://www.zhihu.com/tardis/bd/ans/12345','Highlights:','需要先考虑打算潜到多深，然后再选择与相机匹配的防水壳。',
      'URL: https://www.zhihu.com/question/88/answer/12345?share=true','Title: 潜水相机怎么选？',
      'Title: 单反相机选购','URL: https://example.org/question/1234',
      'Title: 登录页','URL: https://www.zhihu.com/signin',
      'URL: https://www.zhihu.com/tardis/zm/art/3456','Author: N/A','Title: 潜水相机选购讨论'
    ].join('\n')}];
    return new Response('event: message\ndata: '+JSON.stringify({result:{content}})+'\n\n');
  });
  assert.deepEqual(await findZhihuPages(' '),[]);
  const rows=await findZhihuPages(query,{onAttempt:term=>attempts.push(term)});
  assert.equal(attempts.length,2);
  assert.equal(rows.length,2);
  assert.equal(rows[0].kind,'answer');
  assert.equal(rows[0].author,'海边散步');
  assert.match(rows[0].excerpt,/防水壳/);
  assert.equal(rows[1].kind,'article');
});

test('structured page excerpts are selected from source text and two useful answers stop the search', async t => {
  let calls=0;
  t.mock.method(globalThis,'fetch',async () => {
    calls++;
    const results = ['123','456'].map(id=>({url:'https://www.zhihu.com/question/987/answer/'+id,
      title:'跑鞋尺码怎么选？ - 知乎',author:'N/A',text:'关注问题 写回答 默认排序',
      highlights:['买跑鞋时我会带上平时跑步的袜子试两个尺码，检查脚趾前方是否留出空间。']}));
    return Response.json({result:{content:[{type:'text',text:JSON.stringify({results})}]}});
  });
  const rows=await findZhihuPages('跑鞋尺码怎么选');
  assert.equal(calls,1);
  assert.equal(rows.length,2);
  assert.match(rows[0].excerpt,/袜子/);
  assert.ok(rows.every(row=>row.title==='跑鞋尺码怎么选？' && row.kind==='answer' && row.author===''));
});

test('zero results trigger a broader domain-filtered attempt, provider quotas do not', async t => {
  const variants=[];
  const request=t.mock.method(globalThis,'fetch',async (url,opts)=>{
    const args=JSON.parse(opts.body).params.arguments;
    variants.push(args);
    return Response.json({result:{structuredContent:{results:variants.length===1?[]:[{
      title:'往届硕士申请博士的流程',url:'https://zhuanlan.zhihu.com/p/6789',
      text:'往届硕士可以先查看目标院系的博士申请要求和本年的申请时间。'
    }]}}});
  });
  const rows=await findZhihuPages('硕士毕业后申博可以吗');
  assert.equal(variants.length,2);
  assert.notEqual(variants[0].query,variants[1].query);
  assert.equal(rows[0].kind,'article');
  request.mock.mockImplementation(async()=>new Response('',{status:429}));
  await assert.rejects(findZhihuPages('硕士毕业后申博可以吗'),/429/u);
  assert.equal(request.mock.callCount(),3);
});

test('title echoes and unrelated full-text mentions do not become answer excerpts', async t => {
  const direct={url:'https://www.zhihu.com/question/22/answer/123',title:'天王星为什么躺着自转？ - 阿圆的回答',
    text:'天王星为什么躺着自转？ - 知乎\n# 天王星为什么躺着自转？'};
  const generic={url:'https://www.zhihu.com/question/32/answer/124',title:'海王星是怎样发现的？',
    text:'天王星\n自转轴\n歪\n古代天文学家记录了太阳系的不同天体。'};
  const good={url:'https://www.zhihu.com/question/35/answer/125',title:'天王星自转轴倾斜的原因是什么？',
    highlights:['关于天王星自转轴异常倾斜的原因，原回答介绍了早期碰撞假说。']};
  let calls=0;
  const interim=[];
  t.mock.method(globalThis,'fetch',async ()=>Response.json({result:{structuredContent:{results:++calls===1?[direct,generic]:[good]}}}));
  const rows=await findZhihuPages('天王星的自转轴为什么这么歪',{onResults:items=>interim.push(items)});
  assert.equal(calls,2);
  assert.equal(interim.length,1);
  const echo=rows.find(r=>r.url===direct.url);
  assert.equal(echo?.excerpt,'');
  assert.equal(echo?.title,'天王星为什么躺着自转？');
  assert.ok(rows.some(r=>r.url===good.url && r.excerpt.includes('碰撞假说')));
  assert.ok(!rows.some(r=>r.url===generic.url));
});
