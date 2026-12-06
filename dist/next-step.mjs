import { searchIntent, positiveSearchText, matchesRejectedSource, assessIntent } from './search-intent.mjs';
import { keywordPlan } from './keyword-search.mjs';
import { sameQuestion } from './question-match.mjs';
import { bestFocusedSource } from './focus.mjs';

// Each row is a question to investigate, never an assertion about what happened.
// An observed obstacle, recent explicit preference, source evidence and outcome
// are scored separately. A reading example cannot activate a new topic by itself.
const topics = {
  application: /AI\s*应用|大模型(?:应用|开发)|LLM|\bRAG\b|知识库问答|检索增强|智能体开发/iu,
  reading: /读(?:完|过|书|这本)|阅读|看完书|合上书|摘抄|书一合|一本书|书读完/u,
  doctorate: /申博|读博|考博|申请博士|博士(?:研究生|申请|招生)/u,
  huawei: /华为\s*OD/iu,
  career: /转行|转岗|求职|转型|面试|招聘/u
};

const routes = [
  {topic:'application', cue:/引用|出处|片段|答非所问|幻觉|检索不到|找不到(?:文章|文档|依据)/u, outcome:'stuck', ground:/RAG|问答|引用|出处|检索片段/iu,
    question:'怎样用同一道验收题定位 RAG 问答出错的环节，是检索片段偏了，还是生成的答案没有引用依据？', focus:'RAG 验收题 检索片段 引用出处 排查',
    why:'用同一道题对照原文、召回片段和最终回答，可以确定下一步先查哪个环节。'},
  {topic:'application', cue:/Java|接口|后端|请求|服务端/iu, outcome:'refine', requires:/Java/iu,
    question:'怎样把 Java 后端的查询接口接成一个能检索文档的 RAG 服务？', focus:'Java 后端 查询接口 文档检索 RAG 服务',
    why:'用一个接口串起文档检索，就能把 Java 后端经验用到第一个 RAG 项目里。',ground:/RAG|文档搜索|文档检索|知识库/iu},
  {topic:'application', cue:/RAG|知识库|项目|入门|练手|动手/iu, outcome:'refine',ground:/RAG|文档问答|知识库/iu,
    question:'第一个 RAG 项目该用哪两道测试题，分别检查有依据的回答和找不到依据时的表现？', focus:'RAG 项目 知识库 测试题 验收 引用',
    why:'先定两道能判对错的题，才能比较不同项目方案交付的实际效果。'},
  {topic:'application', cue:/已跑通|做完|成功|有效|验证|测试|评估/u, outcome:'helped',ground:/RAG|文档问答|知识库|问答请求/iu,
    question:'怎样换一份文档和一组没见过的问题，检验知识库问答是否仍能给出正确出处？', focus:'知识库问答 新文档 测试集 引用准确率'},
  {topic:'application', cue:/作品集|简历|求职|面试|展示/u, outcome:'helped',
    question:'怎样把一个 AI 应用项目里的问题、取舍和验证结果写成能在面试中讲清的案例？', focus:'AI 应用开发 项目面试 作品集 验证结果'},
  {topic:'application', cue:/岗位|招聘|算法岗|目标|转行|职责/u, outcome:'mismatch',
    question:'看 AI 应用开发的招聘要求时，哪些实际交付任务最能用来判断自己还缺哪项能力？', focus:'AI 应用开发 招聘 岗位任务 技能差距'},
  {topic:'application', cue:/Agent|智能体|工具调用/iu, requires:/Agent|智能体|工具调用/iu,outcome:'refine',
    question:'第一个 Agent 项目该选哪项任务，怎样用一次工具调用验证它能完成这项任务？',focus:'Agent 工具调用 入门项目 验证',
    why:'先选能通过一次工具调用完成的任务，可以检验智能体是否真的执行了预期操作。'},
  {topic:'reading', cue:/笔记|摘抄|记笔记|不知道写|批注/u, outcome:'stuck',
    question:'怎样把一段摘抄改写成一个合上书也能回答的问题？', focus:'读书笔记 摘抄 自问 复述',
    why:'用已有的一段摘抄就能尝试，合上书回答一次可以看出笔记是否帮你理解了原文。'},
  {topic:'reading', cue:/忘|记不住|想不起|空白|复述/u, outcome:'stuck',
    question:'合上书复述不出来时，怎样用原文核对自己卡在概念、例子还是两者的关系？', focus:'读书 主动回忆 复述 核对原文'},
  {topic:'reading', cue:/第二天|隔天|复习|记住|记牢/u, outcome:'helped',
    question:'隔天不看笔记再讲一遍，怎样判断自己还能用新的例子解释这个观点？', focus:'读书 间隔回忆 新例子 理解验证'},
  {topic:'reading', cue:/用不|应用|实际|迁移|生活|边界/u, outcome:'helped',
    question:'怎样给同一个观点各找一个适用和不适用的生活实例，检验自己是否理解了边界？', focus:'阅读 迁移应用 适用条件 反例'},
  {topic:'reading', cue:/不符|读不懂|理解|方法/u, outcome:'mismatch',
    question:'怎样区分读的时候没理解和读懂后想不起来，再决定用哪种阅读练习？', focus:'阅读理解 读后回忆 自测 方法选择'},
  {topic:'doctorate', cue:/导师|方向|研究计划/u, outcome:'refine',
    question:'怎样从导师近期的研究和招生说明中，找出自己能具体说明的研究契合点？', focus:'申博 导师 近年研究 方向契合 联系'},
  {topic:'doctorate', cue:/材料|推荐信|证明|清单|申请考核/u, outcome:'refine',
    question:'怎样根据目标院系当年的申博清单，区分自己能准备的材料和需要提前联系他人办理的材料？', focus:'申博 院系 材料清单 推荐信 准备顺序',
    why:'把需要他人配合的材料提前列出来，可以排出第一批要联系的人和要查的时间。'},
  {topic:'doctorate', cue:/在职|非全日制|工作|资格|条件|毕业/u, outcome:'stuck',
    question:'应先核对目标院系当年招生简章里的哪条报考资格，再决定是否准备申请材料？', focus:'博士申请 院系 招生简章 报考条件'},
  {topic:'doctorate', cue:/截止|日期|报名|时间|来不及/u, outcome:'helped',
    question:'怎样根据目标院系的报名截止日，倒推推荐信、研究计划和提交材料的时间？', focus:'申博 院系 报名截止 材料准备 时间安排'},
  {topic:'huawei', cue:/时间|超时|做不完|分配/u, requires:/机试|刷题|编程题|笔试/u,outcome:'stuck',
    question:'准备华为 OD 机试时，怎样用一次限时模拟判断各题该分配多少作答时间？',focus:'华为 OD 机试 限时模拟 题目 时间分配'},
  {topic:'career', cue:/经验|原岗位|技能|简历/u, outcome:'refine',
    question:'怎样从目标岗位选出一条招聘要求，用过去完成过的任务证明自己能胜任？', focus:'转行 目标岗位 可迁移经验 面试案例'},
  {topic:'career', cue:/作品|项目|缺口|门槛|试试/u, outcome:'stuck',
    question:'怎样从目标岗位的一周日常任务里挑一个小项目，验证自己最需要补的技能？', focus:'转行 岗位任务 试做项目 技能差距'}
];

const preview=text=>String(text || '').trim().replace(/[。！？?!]+$/u,'').slice(0,45);
const normalize=text=>String(text || '').normalize('NFKC').toLowerCase().replace(/[\s\p{P}]/gu,'');
const yes=(pattern,text)=>Boolean(pattern && pattern.test(text));

function hasAsked(question,asked) {
  const key=normalize(question);
  return asked.some(item=>{
    const other=typeof item==='string'?item:item?.query;
    return other && (normalize(other)===key || sameQuestion(other,question));
  });
}

function candidateSources(context,pages) {
  const {result={},feedback,selectedId}=context;
  const hits=result.hits || [];
  const preferred=hits.find(hit=>hit.id===selectedId);
  const rows=[preferred,...hits,...pages].filter(row=>row && row.matchKind!=='adjacent' && row.matchKind!=='related'
    && !(feedback?.outcome==='mismatch' && row.id && row.id===feedback.sourceId)
    && !matchesRejectedSource(row.evidenceUrl || row.url,feedback?.rejectedUrls)
    && !matchesRejectedSource(row.evidenceUrl || row.url,context.refinement?.rejectedUrls));
  return [...new Set(rows)].slice(0,25);
}

function fallbackQuestions(subject,note,outcome) {
  const obstacle=preview(note).replace(/^(?:我发现|我的问题是|我觉得|我)(?=.{3})/u,'');
  const target='「'+preview(subject)+'」';
  const items=[];
  const unresolved=obstacle.split(/但(?:是)?|不过|主要是|问题是|卡在/u).at(-1)
    .replace(/^(?:还|也|我)*(?:不知道|不清楚|想弄明白|想知道|想问|想了解)/u,'').replace(/[？?。！!]+$/u,'');
  if(unresolved.length>=5 && /如何|怎么|怎样|哪[个种条些]|什么|为什么|能否|是否|能不能/u.test(unresolved) && hasConcreteSubject(unresolved)){
    items.push({question:'针对'+target+'里的“'+unresolved+'”，有没有能按步骤复现的实例，第一步需要准备什么？',focus:preview(subject)+' '+unresolved+' 操作实例',score:33});
  }
  const budget=obstacle.match(/(?:不超过|不到|至少|最多|只有|约)?\d+(?:\.\d+)?\s*(?:万?元|块钱)/u)?.[0];
  if(budget && /买|选购|购置|挑选|购买/u.test(subject)){
    items.push({question:target+'的预算是'+budget+'，比较方案时哪些必需配件或额外费用要算进总价？',focus:preview(subject)+' '+budget+' 总价 必需配件 额外费用',score:37});
  }
  if(obstacle && hasConcreteSubject(obstacle) && normalize(obstacle)!==normalize(subject) && /失败|出错|报错|不成功|不知道|看不懂|卡在|不稳定|没效果|超时|太慢|断开|断网|不一致|总是|反复|不准确|太贵|\b[45]\d\d\b/u.test(obstacle)){
    items.push({question:'针对'+target+'里提到的“'+obstacle+'”，先做哪项对照检查，能缩小原因范围？',focus:preview(obstacle)+' 对照检查 排查步骤',score:33});
  }
  if(outcome==='helped'){
    items.push({question:'把'+target+'的做法换到另一种条件下，观察哪项结果可以判断它是否仍然有效？',focus:preview(subject)+' 适用条件 对照验证',score:5});
  }
  if(outcome==='mismatch'){
    items.push({question:'查'+target+'时，怎样从一个实际案例的前提和结果判断它是否适合当前条件？',focus:preview(subject)+' 案例 适用条件 实际结果',score:5});
  }
  items.push({question:'围绕'+target+'，有哪些可以单独尝试的做法，先用哪一项可观察的结果来比较？',focus:preview(subject)+' 方案比较 验证方法',score:2});
  return items;
}

function hasConcreteSubject(text) {
  const rest=normalize(text).replace(/不知道|怎么办|为什么|是什么|如何|怎么|请问|有没有|一个|没解决|不合适|不符合|不对劲|没效果|不成功|不满意|有问题|解决|处理|搞定|分析|看看|这个|那个|这样|那样|东西|它们|问题|帮忙|一下|还是|一直|具体|实在|好像|感觉|都没用|不行|不对|没用|帮我|帮个忙|试了|之前|结果|希望|帮帮|方法|方案|答案|到底|这样|那样|我|呢|啊|吗|的|了|它|这|是|我该|应该/gu,'');
  return rest.length>=2;
}

/** Returns one not-yet-asked next question. Focus is a retrieval hint, not a user constraint. */
export function recommendNextStep(context, {pages=[],asked=[]}={}) {
  if(!context)return null;
  const {result={},refinement,feedback}=context;
  const root=refinement?.rootQuestion || context.query || '';
  if(!root)return null;
  const turns=refinement?.turns || [];
  const note=feedback && context.turnKind!=='refine' ? feedback.note || '' : turns.at(-1) || '';
  const outcome=feedback?.outcome || 'refine';
  const intent=searchIntent(context.lookupQuery || root,{refinement,feedback});
  const latest=positiveSearchText(note),history=positiveSearchText([root,...turns,feedback?.note].filter(Boolean).join('；'));
  const sources=candidateSources(context,pages);
  const evidence=sources.map(row=>[row.title,row.answerText || row.excerpt].join(' ')).join(' ');
  const feature=feedback?.priorAction || result.experiment?.title || '';
  const priorFocus=context.focusQuestion || '';
  const candidates=[];
  const excluded=intent.conditions.filter(item=>item.polarity==='exclude');
  const enabled=Object.keys(topics).filter(name=>topics[name].test(history));
  if(intent.target && intent.target!=='AI 应用开发' && enabled.includes('application')){
    enabled.splice(enabled.indexOf('application'),1);
  }else if(enabled.includes('application') && enabled.includes('career')){
    enabled.splice(enabled.indexOf('career'),1);
  }

  if(!enabled.length && !sources.length && !hasConcreteSubject(history)) {
    const question='你具体在解决什么事情，上一步做了什么，实际出现了什么结果？';
    if(hasAsked(question,asked))return null;
    return {question,reason:'先明确具体任务和现象，才能选出适合你这一步的方案。',focus:'',clarify:true};
  }

  const forbidden=text=>excluded.some(item=>item.pattern?item.pattern.test(text):normalize(text).includes(normalize(item.label)));
  for(const route of routes) {
    if(!enabled.includes(route.topic) || (route.requires && !yes(route.requires,history)))continue;
    if(route.ground && !route.ground.test([history,evidence,priorFocus,feature].join(' ')))continue;
    if(route.ground && excluded.some(item=>item.label==='RAG'))continue;
    if(forbidden(route.question+' '+route.focus))continue;
    const recent=route.cue.test(latest),prior=route.cue.test(history);
    const inSource=route.cue.test(evidence),inAction=route.cue.test(feature);
    if(!prior && !inSource && !inAction && route.outcome!==outcome)continue;
    const followsOutcome=route.outcome===outcome ? 8 : outcome!=='refine' && !recent ? -8 : 0;
    const score=14 + (recent?12:0) + (prior?3:0) + (inSource?3:0) + (inAction?2:0) + (route.cue.test(priorFocus)?2:0) + followsOutcome;
    const reason=route.why || (recent && note?'你提到“'+preview(note)+'”，可以先把这一点变成可检查的步骤。':
      route.outcome===outcome && outcome==='helped'?'上一轮做法有效，接下来可以检验它在新条件下的表现。':
      route.outcome===outcome && outcome==='stuck'?'上一步遇到了阻碍，先定位卡住的环节，再比较解决办法。':
      outcome==='mismatch'?(feedback?.kind==='personal'?'这次行动与预期不符，可以先核对做法需要哪些条件。':'上一条来源与你的情况不符，先用原目标核对下一份方案的适用条件。'):
      inAction?'这一步可以接着“'+preview(feature)+'”的行动继续验证。':
      '沿着原问题，先把下一步缩小到一项可以比较的做法。');
    candidates.push({question:route.question,focus:route.focus,reason,score});
  }

  // An explicitly mentioned institution is part of the task; an example
  // institution from a general national answer is not the user's choice.
  for(const question of result.verifiedAnswer?.followups || []) {
    const school=question.match(/上交大|上海交通大学|北交大|北京交通大学/u)?.[0];
    if(school && !(school.startsWith('上')?/上交大|上海交大|上海交通大学/u:/北交大|北京交大|北京交通大学/u).test(history))continue;
    if(forbidden(question))continue;
    const matched=/时间|报名|截止/u.test(latest) ? /时间|报名|截止/u.test(question)
      : /材料|推荐信/u.test(latest) && /材料|推荐信/u.test(question);
    candidates.push({question:question.replace(/[?？]?$/u,'？'),focus:question,score:matched?42:26,
      reason:'当前院校简章列出了这项后续要求，可以继续核对对应的安排。'});
  }

  // A concrete public question can supply the next line of inquiry outside
  // supported task families. Prefer a question addressing the latest detail.
  const words=keywordPlan(latest || root).keywords.filter(word=>word.length>=2 && !word.startsWith('排除'));
  const actedOn=sources.find(page=>page.id && page.id===feedback?.sourceId);
  for(const page of sources) {
    if(!page.title || !/[?？]|如何|怎样|为什么|怎么/u.test(page.title) || forbidden(page.title))continue;
    if(actedOn && normalize(page.title)===normalize(actedOn.title))continue;
    const pageText=normalize([page.title,page.answerText || page.excerpt].join(' '));
    if(!assessIntent(intent,pageText).eligible)continue;
    const overlap=words.filter(word=>pageText.includes(normalize(word)));
    const detail=overlap.find(word=>normalize(page.title).includes(normalize(word)));
    if(!detail || normalize(page.title)===normalize(root))continue;
    const newDetails=note?overlap.filter(word=>!normalize(root).includes(normalize(word)) && normalize(page.title).includes(normalize(word))):[];
    const score=newDetails.length ? 24+Math.min(3,newDetails.length)*3 : enabled.length?10:18+Math.min(4,overlap.length);
    candidates.push({question:page.title.replace(/[?？]?$/u,'？'),focus:page.title,score,
      reason:'这条来源的题名和你关注的“'+detail+'”相符，可以沿它比较具体做法。'});
  }

  const subject=intent.target || (hasConcreteSubject(root)?root:latest || sources[0]?.title || root);
  const reason=note?'结合原问题和你补充的“'+preview(note)+'”，下一步可以比较实际做法和可验证的结果。':
    '原问题还需要一个可验证的方案，可以先查清有哪些做法适用于当前条件。';
  for(const item of fallbackQuestions(subject,note,outcome))candidates.push({...item,reason});
  const seen=[root,context.query,priorFocus,...turns,...asked];
  const novel=candidates.filter(item=>!hasAsked(item.question,seen));
  // Ground the choice in bodies, not attractive titles. Evidence can break a
  // tie between plausible next steps but cannot override an explicit obstacle.
  for(const item of novel){
    if(sources.length && bestFocusedSource(item.question,sources,context))item.score+=7;
  }
  const best=novel.sort((a,b)=>b.score-a.score)[0];
  if(!sources.length && (!best || best.score<=5)){
    const target='「'+preview(subject)+'」';
    const question=/买|选购|购置|挑选|购买/u.test(subject)?
      '关于'+target+'，你准备用它做什么，预算大约是多少？':
      outcome==='mismatch'?'上一份做法的哪个前提和你处理'+target+'的实际情况不同？':
      outcome==='helped'?'你试过的做法在哪个条件下有效，处理'+target+'时还有哪一点没有验证？':
      '处理'+target+'时，你刚尝试了哪一步，预期和实际结果分别是什么？';
    if(!hasAsked(question,seen))return {question,reason:'补上这一处具体情况，才能继续筛出能解决当前问题的做法。',focus:'',clarify:true};
  }
  return best?{question:best.question,reason:best.reason,focus:best.focus}:null;
}
