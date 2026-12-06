import { corpus } from './corpus.mjs';
import { admissionAnswer } from './admission.mjs';
import { searchIntent, assessIntent, matchesRejectedSource, positiveSearchText } from './search-intent.mjs';
import { keywordPlan } from './keyword-search.mjs';
import { compileFocus, measureFocus } from './focus.mjs';
import { preferredSourceLanguage, matchesSourceLanguage } from './source-language.mjs';

export const SEARCH_EDITION=5;

export const EXAMPLES = [
  {label:'找回读过的问题', query:'以前看过一个问题，说书一合上就记不住了'},
  {label:'盘点转行经验', query:'想转行，但不知道过去的经验还能用在哪'},
  {label:'养成跑步习惯', query:'怎么让自己坚持跑步？'}
];

const topics = {
  read: {name:'阅读', keys:['读书','看书','阅读','读完','看完书','一本书','合上书','书一合','合起书','书本','书里','书中','摘抄','读后','读过的书','读了','读书笔记'],
    actions:['read-recall','read-transfer','read-notes'], queries:['读完书怎样主动回忆','读书时怎样把一个观点用到实际问题','读书笔记有什么实例'],
    motives:['先确定你想记住的内容。','看看能否在新情境中用出来。','找一页可以照着尝试的记录。']},
  work: {name:'职业选择', keys:['转行','转型','换工作','找工作','换个行业','换行业','跳槽','改行','换赛道','岗位','求职','转岗','职业'],
    actions:['work-skills','work-talk','work-gap'], queries:['转行时哪些经验可以迁移','如何向从业者了解岗位日常','零基础转行怎么确认技能差距'],
    motives:['把已有经验对照目标岗位。','从真实工作任务核对你的想象。','找出最先需要验证的门槛。']},
  run: {name:'跑步习惯', keys:['跑步','晨跑','夜跑','跑两天','跑完','跑鞋','慢跑','马拉松','跑者','跑五公里','跑5公里'],
    actions:['run-routine','run-place','run-time'], queries:['如何找到坚持跑步的动力','室外跑步和跑步机的场地选择','晨跑与夜跑怎样选时段'],
    motives:['找出你愿意重复这件事的理由。','检查地点和天气对出门的影响。','在自己的一天里找可用时段。']},
  mind: {name:'阳明心学', keys:['王阳明','传习录','知行合一','阳明心学','事上磨','良知','知而不行','阳明学'],
    actions:['mind-unity','mind-context'], queries:['怎样在日常具体小事里理解知行合一','王阳明的心学精髓是什么'],
    motives:['拿一个自己的例子检验解释。','回到概念所处的思想背景。']}
};

const experiments = {
  'ai-app-project': ['给知识库问答写两道验收题',8,['选一份你熟悉的短文档，写一道文中有答案的问题，再写一道文中没有答案的问题。','为第一题标出应引用的原句，为第二题写下“缺少依据时提示无法回答”的判定条件。'],'留下两道题、对应出处和通过条件，以后可以用它们检查你的第一个 RAG 项目。'],
  'ai-app-java': ['用一个 Java 接口描出带引用的问答请求',8,['选一个你做过的 Java 查询接口，写一个示例请求，标出用户问题和可检索的文档范围。','用一条真实文档片段手写响应样例，写清回答和出处，再加上找不到依据时的返回。'],'留下一组请求、正常响应和无依据响应，检查能否沿出处找到支持答案的原句。'],
  'read-recall': ['合上书，给刚读的一页留张回条',5,['读一页，合上书，用自己的话写下两个要点。','打开原文逐项核对，给遗漏或写反的地方作记号。'],'记下能和原文对上的要点数（0–2），以及漏掉的那一点。'],
  'read-transfer': ['用书里的一个观点解释今天的一件事',6,['找出一个你能复述的观点，写下它适用的条件。','用它解释今天遇到的一件小事，再举一个它解释不了的情形。'],'留下一个例子和一个边界，明天找人看能否分辨两者。'],
  'read-notes': ['把一条摘抄改成一个问题',3,['打开最近的笔记，挑一条只抄了原话的记录。','把原话改写成问题，盖住原句，试着作答。'],'写下你的问题，以及答对或漏掉的一个关键词。'],
  'work-skills': ['把过去的一件事贴到岗位要求上',8,['选一个你愿意尝试的职位，抄下一条具体任务。','找出过去做过的一件相似的事，写下自己的动作和结果。'],'标出一条有实例支持的能力，或一项暂时找不到实例的缺口。'],
  'work-gap': ['把技能缺口缩小到一项任务',5,['选定一个职位，把招聘说明里最不熟悉的一项任务圈出来。','找一份该任务的公开样例，写下自己能完成的第一步。'],'留下任务名称、样例链接和一个待补技能。'],
  'work-talk': ['准备一个从业者可以具体回答的问题',5,['写下你对目标岗位日常工作的一条假设。','把它改成关于上周真实任务的问题，给愿意交流的从业者留作访谈提纲。'],'记录一个能被事实确认或推翻的假设。'],
  'run-routine': ['给下一次出门找一个明确的开始信号',4,['回想上一次打算跑步却中断的那天，写下当时正在做的事。','选定明天一个已有习惯，写下它结束后你会在哪里拿起跑鞋。'],'到时记录是否拿起跑鞋，以及实际发生的阻碍。'],
  'run-place': ['从门口到出发点，走一遍准备流程',4,['选平日最方便的出发点，先确认路线和场地是否可用。','记录从决定出门到准备好的耗时，再列一个雨天备选地点。'],'记下耗时和最容易让你放弃的一步。'],
  'run-time': ['在日历里对照两个出门时段',3,['查看明天真正空着的早晚两个时段。','分别写下时间冲突，保留一个最容易开始的时段。'],'到时段结束后记录是否能按计划开始。'],
  'mind-unity': ['在一句认同的话旁边记下一件事',5,['写下一条你认同、今天就有机会用到的原则。','回想最近一次面对类似选择时的具体动作，比较两者。'],'留下原则、当时的行为，以及下一次要观察的一个细节。'],
  'mind-context': ['把两种解释放进同一件小事',5,['选一个你最近做过的决定，记下当时的判断。','在原问题里找两条不同解释，各写一句它如何描述这个决定。'],'留下两条解释的分歧和一件可以帮助区分它们的事实。']
};

const byId = new Map(corpus.map(item => [item.id,item]));
const normalize = s => String(s ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const clean = (s,limit=300) => String(s ?? '').trim().slice(0,limit);
const unique = values => [...new Set(values.filter(Boolean))];
const matched = (text,words) => words.filter(word => text.includes(normalize(word)));
const sourceUrl = query => 'https://www.zhihu.com/search?type=content&q=' + encodeURIComponent(query);
const gramStop = /如何|怎样|怎么|什么|可以|自己|一个|问题|的|了|吗|呢|我|是|有|在|和|以前|知乎|感觉|记得|看过|有没有|能不能|怎么办|想问/g;

// Keep the matching vocabulary separate from source summaries. These phrases
// describe the reader's intent; a topic name alone does not answer a question.
const paraphrases = {
  'read-recall':['留在脑子里','脑子一片空白','复述不出来','一看就懂一合就忘','闭上书','合书','读后回忆','过目就忘','想不起内容'],
  'read-transfer':['活学活用','学以致用','不会运用','用不到现实','用在生活','应用到实际','联系生活','读了用不出来'],
  'read-notes':['读书笔记','书摘','划重点','做批注','摘记','笔记范例'],
  'work-skills':['换行','跨行业','转职业','带到新岗位','老本行','原行业','之前的经验','积累还有用','技能迁移'],
  'work-gap':['没基础','从头学','从头开始','补短板','补齐技能'],
  'work-talk':['约人聊','请教业内','打听岗位','了解工作内容','行内人'],
  'run-routine':['老是中断','跑不下去','跑几天就放弃','养成习惯','跑了两天','容易放弃'],
  'run-place':['室内还是室外','户外和室内','操场和跑步机'],
  'run-time':['清晨跑','早晨跑','夜里跑','几点跑','哪个时间段','什么时候跑'],
  'mind-unity':['知易行难','知而未行','知道却做不到','知和行','知同行','知道和做到'],
  'mind-context':['心学主张','致良知','心即理','阳明学说']
};
const topicOnly = new Set(['读书','阅读','跑步','王阳明','心得','知识','讨论','日常','经验','时间','背景','应用','实例','入门','准备','学习','问题','岗位','技能','方法','申请','毕业','博士','研究生','硕士','英语','英文','考研','编程','工作','面试']);
const topicAliases = {
  read:['合书','书摘','读到的','读懂的','闭上书','书一关','阅读完','读完一本','书看完','看了一本','这本书'],
  work:['跨行业','换行','职业转换','跳行业','老本行','新岗位','简历','外企','招聘','企业面试'],
  run:['清晨跑','早晨跑','夜里跑','跑几天','跑了两天','跑了几次','出去跑'],
  mind:['心学','阳明先生','知与行','知易行难'],
  phd:['硕士','博士','申博','考博','读博','直博','转博','研究生毕业'],
  study:['背单词','英语','考研','英文','文献','论文','复试','词汇','听力','单词'],
  focus:['拖延','迟迟不开始','提不起劲','拖到最后'],
  tech:['python','编程','写代码','学代码']
};
// Match a requested property against the *source* rather than rewarding a
// neighbouring subject. For instance, a treadmill comparison has no price.
const facets = [
  /尺码|鞋码|几码/, /多少钱|价格|价位|售价|学费|费用/, /品牌|牌子|型号/,
  /出生|生于|故乡|籍贯|老家|出生地/, /哪一年|哪一天|哪天|几月几[日号]|截止|报名时间|开放时间/,
  /软件|app|应用程序|小程序/, /奖学金|补助|薪水|工资|薪资/,
  /受伤|膝盖疼|膝盖痛|膝痛|疼痛|骨折|肌腱炎/, /签证|户口|社保/,
  /排名|排行榜/, /配速|心率|最大摄氧量/, /录取率|成功率/, /报错|错误代码|安装失败|环境变量/,
  /维修|修理|坏了|保修|异响/, /分数线|国家线|复试线|最低分/, /作者是谁|谁写的|谁提出|出自哪里/
];
const sourceTerms = item => unique([...(item.clues || []),...(item.tags || []),...(paraphrases[item.id] || [])]);
// For a narrow answer, match its actual subject *and* the task it covers.
// For example, vocabulary recall and auditory recognition both mention words.
const answerScope = {
  'study-vocab': [/单词|词汇|词根|词缀|近义词/u, /背|记|忘|复习|词根|造句|积累|扩大|近义词/u],
  'study-reading': [/英语|英文|外语|考研|真题/u, /阅读|读文章|读不懂|猜词|熟词|上下文/u, /生词|单词|认不出|不认识|词义|猜词|熟词|词汇/u],
  'study-listening': [/英语|英文|外语|听力|精听/u, /听|连读|弱读/u],
  'study-papers': [/论文|文献/u, /读|看|筛选|入门/u],
  'study-reexam': [/考研|硕士入学|研究生(?:入学|复试|面试)/u, /复试|面试/u, /介绍|开场/u],
  'work-interview': [/外企|应聘|求职|招聘/u, /面试|应聘|开场/u, /英文|英语|外企/u, /介绍|开场/u],
  'work-resume': [/程序员|java|技术|编程|开发|软件工程/u, /简历|履历/u],
  'tech-python': [/python|派森|编程/u, /自学|怎么学|怎样学|如何学|从哪学|从哪开始|零基础|入门|学编程|学python|练手/u]
};

function positiveClue(query) {
  const portions=String(query).split(/[，,；;。]/u);
  return portions
    .map(part=>part.replace(/(?:不是(?:想问|问|要找)?|不问|不想问|不用讲).+?(?:而是|是想问|想问)/u,''))
    .filter(part=>!/^\s*(?:不是(?:想问|问|要找)?|不问|不想问|不用讲)/u.test(part))
    .join(' ');
}

function coversFacets(query, source) {
  return facets.every(facet=>!facet.test(query) || facet.test(source));
}

function grams(text) {
  // Split on common grammatical words so removed words cannot produce a spurious bigram.
  const parts = normalize(text).split(gramStop).filter(Boolean);
  return new Set(parts.flatMap(part => part.length > 1 ? Array.from({length:part.length-1},(_,i)=>part.slice(i,i+2)) : []));
}

function overlap(a,b) {
  let count=0;
  for (const token of a) if (b.has(token)) count++;
  return count;
}

function topicFor(text) {
  const input = normalize(text);
  let best = '', high = 0;
  for (const topic of new Set([...Object.keys(topics),...Object.keys(topicAliases)])) {
    const keys=[...(topics[topic]?.keys || []),...(topicAliases[topic] || [])];
    const score = matched(input,keys).reduce((sum,term)=>sum+term.length,0);
    if (score > high) {best=topic; high=score;}
  }
  return best;
}

function getFeedback(value) {
  if (!value || !['helped','stuck','mismatch'].includes(value.outcome)) return null;
  return {outcome:value.outcome,note:clean(value.note,300),sourceId:clean(value.sourceId,300),
    rejectedUrls:Array.isArray(value.rejectedUrls)?value.rejectedUrls.filter(url=>typeof url==='string'):[]};
}

function displayPaths(query,topic,feedback) {
  const data=topics[topic];
  if (data) {
    const paths = data.actions.map((id,i)=>({id,label:byId.get(id).angle,query:data.queries[i],why:data.motives[i]}));
    const prior = feedback?.sourceId;
    if (prior) paths.sort((a,b)=>Number(a.id===prior)-Number(b.id===prior));
    return paths;
  }
  if (!query) return [];
  const subject = query.replace(/[？?！!。]+$/u,'');
  if (/(谁|哪颗|哪座|哪一?年|多少|多大|多长|最大|最小|什么是|是什么|为什么|原理)/u.test(subject)) {
    return [
      {label:'核对解释',query:subject+' 定义 原理',why:'先找能说明结论从何而来的回答。'},
      {label:'追溯依据',query:subject+' 来源 数据',why:'查找可核对的出处或测量条件。'},
      {label:'厘清范围',query:subject+' 范围 例外',why:'看条件改变后结论是否依然成立。'}
    ];
  }
  if (/(对比|区别|如何选|哪个好|怎么选|相比|差别)/u.test(subject)) {
    return [
      {label:'明确比较条件',query:subject+' 使用场景',why:'先确认比较的是哪一种使用情境。'},
      {label:'核对取舍',query:subject+' 优缺点',why:'寻找同一条件下的具体差别。'},
      {label:'看实际体验',query:subject+' 实际体验',why:'核对用户经验与自己的条件是否相似。'}
    ];
  }
  return [
    {label:'找相同情境',query:subject + ' 亲身经历',why:'比较原作者遇到的条件是否相似。'},
    {label:'找适用边界',query:subject + ' 反例 适用条件',why:'寻找可能改变结论的例外。'},
    {label:'找具体做法',query:subject + ' 实践 步骤',why:'挑出可以验证的一步。'}
  ];
}

function localRanking(query,feedback,intent,focus) {
  const positive = positiveClue(query);
  const text=normalize(positive), titleQuery=grams(positive), note=normalize(feedback?.note);
  const literal=normalize(query), link=publicLink(query), topic=topicFor(positive);
  const verified=topic==='phd' ? admissionAnswer(query) : null;
  const previous=feedback?.sourceId;
  const scoreItem = item => {
    const title=normalize(item.title);
    const isExact = Boolean(literal) && (literal===title || (link && (link===item.url || link===item.evidenceUrl)));
    if(matchesRejectedSource(item.evidenceUrl || item.url,feedback?.rejectedUrls) || matchesRejectedSource(item.url,feedback?.rejectedUrls))return null;
    if (feedback?.outcome==='mismatch' && previous===item.id) return null;
    if (!isExact && item.relatedOnly) return null;
    if(focus){
      if(!assessIntent(intent,item.title+' '+(item.answerText || '')).eligible ||
        !assessIntent(intent,[item.title,item.answerText,item.excerpt].join(' ')).matchesConditions)return null;
      const fit=measureFocus(focus,item);
      return fit.supported ? {item,isExact:false,score:fit.score,terms:fit.terms} : null;
    }
    if (!isExact && item.topic==='phd' && !verified) return null;
    if (!isExact && answerScope[item.id]?.some(pattern=>!pattern.test(text))) return null;
    const evidence=[item.title,item.answerText,item.excerpt].filter(Boolean).join(' ');
    const coverage=assessIntent(intent,evidence);
    if(!coverage.direct)return null;
    const source=normalize(evidence);
    if (!isExact && !coversFacets(text,source)) return null;
    const vocabulary=sourceTerms(item);
    const terms=matched(text,vocabulary).filter(term=>!topicOnly.has(term));
    const common=overlap(titleQuery,grams(item.title));
    const inTopic=Boolean(topic && topic===item.topic);
    const specificClue=terms.some(term=>term.length>=4);
    const titleCoverage=common / Math.max(titleQuery.size,1);
    // A short keyword (e.g. "坚持") needs the right subject. A near-title
    // match needs more than a shared entity (e.g. "王阳明" or "读书节").
    const noteMatches=inTopic ? matched(note,vocabulary).filter(term=>!topicOnly.has(term)) : [];
    const specificTopicMatch=inTopic && Boolean(terms.length || noteMatches.length);
    const closeTitle=common>=3 && titleCoverage>=.52 && (!topic || inTopic || specificClue);
    const hasScope=!topic || inTopic || Boolean(answerScope[item.id]);
    const targeted=Boolean(intent.target && coverage.direct);
    if (!isExact && !targeted && !specificTopicMatch && !closeTitle && !(hasScope && specificClue)) return null;
    const score=(isExact?1000:0) + (inTopic?2:0) + common*1.3 + terms.reduce((a,t)=>a+Math.min(t.length,6),0)*1.6 +
      noteMatches.length*8 + (previous===item.id && feedback?.outcome==='stuck'?-7:0) +
      (previous===item.id && feedback?.outcome==='helped'?4:0);
    return {item,isExact,score,terms:unique([...(targeted?[intent.target,intent.action]:[]),...noteMatches,...terms])};
  };
  return corpus.map(scoreItem).filter(Boolean).sort((a,b)=>b.score-a.score);
}

function localHit(item,kind,terms=[]) {
  const evidence = item.answerKind==='answer' && Boolean(item.answerText);
  return {id:item.id,title:item.title,url:item.url,evidenceUrl:item.evidenceUrl,angle:item.angle,
    tags:[...(item.tags || [])], excerpt:item.excerpt, author:item.author || '',
    answerKind:evidence?'answer':'question', answerText:item.answerText || item.excerpt || '',
    sourceLabel:evidence?'知乎回答 · 内容转述':'知乎问题 · 编辑导读',
    matchKind:kind,matchedTerms:terms.slice(0,4),
    reason:kind==='exact'?'题名或链接吻合。':kind==='adjacent'?'同一主题下的延伸阅读。':
      terms.length?'匹配线索「'+terms.slice(0,2).join('」「')+'」。':'提问与原标题有多处相同表述。'};
}

/** Expand retrieval using the original wording and distinct, inspectable follow-ups. */
export function planQueries(input, options={}) {
  const query=clean(input), feedback=getFeedback(options.feedback);
  if (!query) return [];
  if(options.focusQuestion?.trim())return keywordPlan(query,options).queries;
  const intent=searchIntent(query,options);
  if(intent.target || intent.conditions.length || intent.notes.length) {
    const subject=queryWithFeedback(query,feedback);
    const text=intent.conditions.some(c=>c.polarity==='exclude')?positiveSearchText(subject):subject;
    return unique([text,text.replace(/；/gu,' '),...keywordPlan(subject,options).queries,text+' 相关经验']).slice(0,3);
  }
  const ranked=localRanking(query,feedback,intent);
  const paths=resultPaths(query,ranked[0]?.item,feedback,admissionAnswer(query),intent);
  const variants=[];
  if(feedback?.note) variants.push(query + ' ' + feedback.note);
  if(ranked.length && !ranked[0].isExact) variants.push(ranked[0].item.title);
  variants.push(...paths.map(path=>path.query));
  return unique([query,...variants]).slice(0,3);
}

function queryWithFeedback(query,feedback){
  return feedback?.note && !query.includes(feedback.note)?query+'；'+feedback.note:query;
}

function resultPaths(query,item,feedback,verified,intent) {
  if(intent.target || intent.conditions.length || intent.notes.length)
    return displayPaths(queryWithFeedback(query,feedback),'',feedback);
  if (verified?.followups?.length) return verified.followups.map(label=>({
    label,query:label,why:'继续核对该校当年的招生简章。'
  }));
  const topic=topics[item?.topic]?.actions.includes(item.id) ? item.topic : '';
  return displayPaths(query,topic,feedback);
}

function publicLink(value) {
  try {
    const link=new URL(value);
    if (link.protocol!=='https:' || link.username || link.password || link.port ||
        !['www.zhihu.com','zhihu.com','zhuanlan.zhihu.com','m.zhihu.com','en.zhihu.com'].includes(link.hostname)) return '';
    if (!/^\/(?:en\/)?(?:question\/\d+|answer\/\d+|article\/\d+|p\/\d+|pin\/\d+|video\/\d+|tardis\/(?:bd|sogou|zm|landing\/yidian)\/(?:ans|qus|art)\/\d+)(?:\/|$)/.test(link.pathname)) return '';
    return link.origin+link.pathname.replace(/\/$/,'');
  } catch {return '';}
}

function liveRanking(query,rows,feedback,intent,focus) {
  const groups=new Map(), positive=positiveClue(query), q=grams(positive), note=grams(feedback?.note);
  const localIds=new Set(focus ? [] : localRanking(query,feedback,intent).map(row=>row.item.id));
  for (const [i,row] of rows.entries()) {
    const url=publicLink(row?.url), title=clean(row?.title);
    if (!url || !title || matchesRejectedSource(url,feedback?.rejectedUrls)) continue;
    const source=url.match(/\/question\/(\d+)/);
    const key=source ? 'q-'+source[1] : url;
    if(feedback?.outcome==='mismatch' && feedback.sourceId===key && !feedback.rejectedUrls.length) continue;
    const excerpt=clean(row.excerpt,260);
    const coverage=assessIntent(intent,title+' '+excerpt);
    const fit=focus && measureFocus(focus,{title,excerpt});
    if(focus ? !coverage.eligible || !fit.supported : !coverage.direct)continue;
    const titleTokens=grams(title);
    const exact=!focus && (normalize(query)===normalize(title) || publicLink(query)===url);
    const excerptTokens=grams(excerpt), evidenceTokens=new Set([...titleTokens,...excerptTokens]);
    const shared=overlap(q,evidenceTokens);
    const supported=corpus.some(item=>localIds.has(item.id) && (item.title===title || item.evidenceUrl===url || item.url===url));
    if (!focus && !exact && (!coversFacets(normalize(positive),normalize(title+' '+excerpt)) ||
        (!supported && !intent.target && (!shared || (q.size>3 && shared<2) || shared/Math.max(1,q.size)<.16)))) continue;
    const score=focus ? fit.score : (exact?1000:0)+overlap(q,titleTokens)*3 + overlap(q,excerptTokens) + overlap(note,evidenceTokens)*4 +
      (key===feedback?.sourceId && feedback.outcome==='stuck'?-4:0) + 1/(i+1);
    const previous=groups.get(key);
    if (previous && previous.score>=score) continue;
    const hit={id:key,title,url,evidenceUrl:url,excerpt,author:clean(row.author,80),sourceLabel:'知乎实时检索',
      answerKind:excerpt?'snippet':'question',answerText:excerpt,matchKind:exact?'exact':'clue',
      matchedTerms:fit ? fit.terms.slice(0,4) : [...q].filter(token=>evidenceTokens.has(token)).slice(0,4),
      angle:'相关线索',tags:[],reason:exact?'题名或链接完全吻合。':'按知乎返回的题名和摘要核对检索线索。'};
    groups.set(key,{score,exact,hit});
  }
  return [...groups.values()].sort((a,b)=>b.score-a.score);
}

function makeExperiment(hit,feedback) {
  const sourceIds=hit ? [hit.id] : [];
  if(!hit) return {title:'补上一条能辨认原题的线索',minutes:2,steps:['记下原题中一个特别的词，或当时遇到它的具体场景。','把这条线索加入搜索框，再试一次。'],measure:'留下一个能区分相似问题的词。',sourceIds};
  const exercise=byId.get(hit.id)?.experiment;
  if(feedback?.outcome==='stuck') {
    const first=exercise?.steps[0] || experiments[hit.id]?.[2]?.[0];
    return {title:'只试第一步，找出卡住的位置',minutes:2,
      steps:[first || '打开第一条结果，只读与自己处境最接近的一段。','圈出这一小步所缺的一个条件，把它写进反馈。'],
      measure:'记下一个已经完成的动作，或一项仍然缺少的条件。',sourceIds};
  }
  if(feedback?.outcome==='helped') {
    return {title:'换一个情境，再验证一次',minutes:4,steps:['写下上次奏效的具体做法和当时的条件。','换一个条件尝试同样的做法，记录结果是否改变。'],measure:'留下两次结果和改变的那一个条件。',sourceIds};
  }
  if (exercise) return {...exercise,steps:[...exercise.steps],sourceIds};
  const action=experiments[hit.id];
  if(action) return {title:action[0],minutes:action[1],steps:[...action[2]],measure:action[3],sourceIds};
  return {title:'拿一个自己的例子核对原文',minutes:4,steps:['打开第一条来源，挑出一条带有适用条件的说法。','把你的情境逐项对照，标出相同处和一个关键差别。'],measure:'写下一条吻合的条件，或一条值得继续搜的分歧。',sourceIds};
}

export function search(input, options={}) {
  const query=clean(input), feedback=getFeedback(options.feedback), live=Array.isArray(options.liveResults);
  const language=preferredSourceLanguage(query,options);
  const intent=searchIntent(query,options);
  const selectedFocus=compileFocus(options.focusQuestion,intent);
  const rejected=options.refinement?.rejectedUrls;
  const available=row=>row && !matchesRejectedSource(row.evidenceUrl || row.url,rejected) && !matchesRejectedSource(row.url,rejected);
  const ranked=query && !live && language!=='en' ? localRanking(query,feedback,intent,selectedFocus).filter(row=>available(row.item)) : [];
  const online=query && live ? liveRanking(query,options.liveResults.filter(row=>available(row) && matchesSourceLanguage(row,language)),feedback,intent,selectedFocus) : [];
  const hits=live ? online.map(r=>r.hit).slice(0,6) : ranked.slice(0,4).map(({item,isExact,terms})=>localHit(item,isExact?'exact':'clue',terms));
  // Sibling topics remain available for a deliberate change of angle. They
  // can never create a result on their own or become the default answer.
  if (!selectedFocus && ranked.length && hits.length<3 && !intent.target && !intent.conditions.length && !intent.notes.length) {
    const ids=new Set(ranked.map(r=>r.item.id));
    const first=ranked[0].item;
    const siblingIds=topics[first.topic]?.actions || [];
    const siblings=siblingIds.includes(first.id) ? corpus.filter(item=>siblingIds.includes(item.id) && !ids.has(item.id) &&
      !(feedback?.outcome==='mismatch' && item.id===feedback.sourceId) &&
      !matchesRejectedSource(item.evidenceUrl || item.url,feedback?.rejectedUrls) && !matchesRejectedSource(item.url,feedback?.rejectedUrls)) : [];
    hits.push(...siblings.slice(0,3-hits.length).map(item=>localHit(item,'adjacent')));
  }
  const mode=!hits.length ? 'empty' : (ranked[0]?.isExact || online[0]?.exact) ? 'exact' : 'related';
  const topic=ranked[0]?.item.topic || topicFor(query);
  const verifiedAnswer=query && !selectedFocus && language!=='en' ? admissionAnswer(queryWithFeedback(query,feedback)) : null;
  const paths=resultPaths(query,ranked[0]?.item,feedback,verifiedAnswer,intent);
  const target=hits.find(hit=>hit.id===options.selectedId) || hits[0];
  const focus=mode==='exact'?'找到题名或链接吻合的原题。':mode==='empty'?
    (verifiedAnswer?'可在高校招生简章中核对原文和适用范围。':query?'当前检索范围里没有足够吻合的线索。':'写下一个问题，或你记得的几个词。'):
    target.reason.startsWith('匹配线索')?'从「'+target.angle+'」找回你描述的问题。':
    (live?'从知乎返回的来源中核对哪一条最贴近你的处境。':'先看「'+target.angle+'」，再比较相邻的问题。');
  const note=feedback?.note;
  let nextQuery=paths[0]?.query || query, feedbackNote='';
  if(feedback) {
    feedbackNote={helped:'沿用有效线索，把下次检索移到适用边界。',stuck:'缩短行动，并优先寻找另一个切入点。',mismatch:'已重新选择候选，先核对与上一条不同的线索。'}[feedback.outcome];
    if(options.feedback?.kind==='personal' && feedback.outcome==='mismatch')feedbackNote='这次行动与预期不符，接着核对做法的适用条件。';
    if(note) {
      nextQuery=clean(queryWithFeedback(query,feedback),600);
      feedbackNote+=' 已纳入你补充的「'+note+'」。';
    } else if(feedback.outcome==='helped') nextQuery=(topics[topic]?.name || query)+' '+(target?.angle || '')+' 适用条件 反例';
  }
  let experiment=makeExperiment(target,options.focusQuestion ? null : feedback);
  if (verifiedAnswer && !target) experiment={title:'核对目标项目的报考资格',minutes:5,
    steps:['打开目标院校与年份对应的博士招生简章。','核对学位、招生方式、专业要求，以及该院系的材料清单。'],
    measure:'留下招生简章链接，并记下一条自己还要核实的条件。',sourceIds:[]};
  const outbound=selectedFocus && keywordPlan(query,options).queries[0];
  return {edition:SEARCH_EDITION,query,source:live?'live':'local',mode,focus,hits,paths,verifiedAnswer,experiment,nextQuery:outbound || nextQuery,feedbackNote,searchUrl:sourceUrl(outbound || query)};
}
