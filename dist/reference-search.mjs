import { employerNames, keywordPlan } from './keyword-search.mjs';
import { assessIntent, matchesRejectedSource, searchIntent } from './search-intent.mjs';
import { compileFocus, measureFocus } from './focus.mjs';
import { preferredSourceLanguage, matchesSourceLanguage, stripSourceLanguageRequest } from './source-language.mjs';

function subject(query) {
  const words = String(query || '').normalize('NFKC').trim().replace(/^(?:我想知道|请问一下|请问|什么是)/u, '').replace(/[？?。！!]+$/u, '');
  const entity = words.match(/^(.{2,24}?)(?:的(?:出生地|生平|自转|公转|主要成就)|出生在|出生于|诞生于|是什么|指什么|是哪里人|是哪国人)/u);
  return (entity?.[1] || words).slice(0,160);
}

export async function findReferences(query, {signal} = {}) {
  const term = subject(query);
  if (!term) return [];
  const url = new URL('https://zh.wikipedia.org/w/api.php');
  url.search = new URLSearchParams({
    action: 'query', generator: 'search', gsrsearch: term, gsrlimit: '4', gsrnamespace: '0',
    prop: 'extracts', exintro: '1', explaintext: '1', exchars: '190', exlimit: '4',
    format: 'json', formatversion: '2', origin: '*', converttitles: '1', variant: 'zh-cn'
  });
  const response = await fetch(url, {signal,credentials:'omit',referrerPolicy:'no-referrer'});
  if (!response.ok) throw Error('Encyclopedia unavailable');
  const data = await response.json();
  if (data.error) throw Error('Encyclopedia search unavailable');
  return (data.query?.pages || []).filter(page => typeof page.title === 'string' && !page.missing)
    .sort((a,b) => a.index - b.index).map(page => ({
      title: page.title,
      url: 'https://zh.wikipedia.org/wiki/' + encodeURIComponent(page.title.replaceAll(' ', '_')),
      excerpt: String(page.extract || '').replace(/\s+/gu,' ').trim().slice(0,200),
      source: '中文维基百科'
    }));
}

function searchPayload(raw) {
  const text = raw.trim();
  if (text.startsWith('{')) return JSON.parse(text);
  for (const event of text.split(/\r?\n\r?\n/u)) {
    const body = event.split(/\r?\n/u).filter(line=>line.startsWith('data:')).map(line=>line.slice(5).trimStart()).join('\n');
    if (!body || body === '[DONE]') continue;
    const message = JSON.parse(body);
    if (message.result || message.error) return message;
  }
  throw Error('Incomplete search response');
}

// MCP may keep its event stream open after delivering the JSON-RPC result.
// A complete event is sufficient, including when its UTF-8 spans chunks.
async function responsePayload(response) {
  if (!/text\/event-stream/i.test(response.headers?.get('content-type') || '') || !response.body?.getReader)
    return searchPayload(await response.text());
  const reader=response.body.getReader(), decoder=new TextDecoder();
  let buffer='';
  try {
    while (true) {
      const {value,done}=await reader.read();
      buffer+=decoder.decode(value,{stream:!done});
      let boundary;
      while ((boundary=/\r?\n\r?\n/u.exec(buffer))) {
        const event=buffer.slice(0,boundary.index);
        buffer=buffer.slice(boundary.index+boundary[0].length);
        if (!event.trimStart().startsWith('data:') && !event.includes('\ndata:')) continue;
        const message=event.split(/\r?\n/u).filter(line=>line.startsWith('data:')).map(line=>line.slice(5).trimStart()).join('\n');
        if (!message || message==='[DONE]') continue;
        const payload=JSON.parse(message);
        if (payload.result || payload.error) return payload;
      }
      if (done) return searchPayload(buffer);
    }
  } finally { reader.cancel().catch(()=>{}); }
}

function zhihuPage(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
    const path = url.pathname.replace(/\/$/u,'');
    let kind, id;
    if (url.hostname === 'zhuanlan.zhihu.com') {
      id = /^\/p\/(\d+)$/u.exec(path)?.[1];
      kind = 'article';
    } else if (['zhihu.com','www.zhihu.com','m.zhihu.com','en.zhihu.com'].includes(url.hostname)) {
      const direct = /^\/(?:en\/)?(?:question\/\d+\/)?(answer|question|article)\/(\d+)$/u.exec(path);
      const mobile = /^\/tardis\/(?:landing\/)?[a-z]+\/(ans|qus|art)\/(\d+)$/u.exec(path);
      if (direct) [,kind,id] = direct;
      if (mobile) {
        kind = {ans:'answer',qus:'question',art:'article'}[mobile[1]];
        id = mobile[2];
      }
    }
    return id ? {key:kind+'-'+id,kind,url:url.origin+path} : null;
  } catch { return null; }
}

function unpackText(text) {
  if (/^\s*[\[{]/u.test(text)) {
    try {
      const json = JSON.parse(text);
      if (Array.isArray(json)) return json;
      if (Array.isArray(json.results)) return json.results;
    } catch { /* Some text results begin with an inline citation. */ }
  }
  const rows = [];
  let record = {lines:[]};
  for (const line of text.split(/\r?\n/u)) {
    const meta = /^\s*(?:[-*]\s*)?(?:\*\*)?(Title|URL|Author|Published(?: Date)?|Highlights?|Text)(?:\*\*)?\s*:\s*(?:\*\*)?\s*(.*?)\s*$/iu.exec(line);
    if (!meta) { record.lines.push(line); continue; }
    const name = meta[1].toLowerCase();
    if (name === 'title' || name === 'url') {
      if (record[name] || (record.title && record.url)) {rows.push(record);record={lines:[]};}
      record[name] = meta[2];
    } else if (name === 'author') record.author = meta[2];
    else if (!name.startsWith('published')) record.lines.push(meta[2]);
  }
  rows.push(record);
  return rows.map(row=>({...row,text:row.lines.join('\n')}));
}

const hiringStage = /机试|机考|上机考试|笔试|面试|测评|投递|简历筛选|招聘流程|入职流程|\b(?:interviews?|coding (?:tests?|rounds?|assessments?)|online (?:tests?|assessments?)|hiring process|recruitment process|resume screening)\b/iu;
const hiring = /招聘|招人|录用|求职|入职|校招|社招|应聘|\b(?:recruitment|recruiting|recruiter|hiring|job offer|applying)\b/iu;
const overallDifficulty = /(?:入职|录用|入围|录取|拿(?:到)?\s*offer|招聘)(?:概率|难度|门槛|率)|(?:不难|容易|很难|好|难)(?:被录用|拿(?:到)?\s*offer|入职)|(?:很难|不容易|比较容易|不难)进(?:入)?(?:这|华为|公司|岗位)|\b(?:easy|hard|difficult|competitive) (?:it is )?to (?:get (?:in(?:to)?|hired|an? offer)|land (?:a job|an? offer)|join)\b|\b(?:hiring bar|offer rate|chance of (?:being hired|getting an? offer))\b/iu;
const shortCode=/^[a-z]{1,3}$/u;
const employerForms = new Set([...employerNames.keys(),...employerNames.values()]);
function containsTerm(text, word) {
  if (!shortCode.test(word) && !(employerForms.has(word) && /^[a-z]+$/u.test(word))) return text.includes(word);
  // CJK text commonly touches an acronym, but another Latin letter or digit
  // belongs to the same identifier ("OD" in "model" is not a role).
  for (let i=text.indexOf(word);i!==-1;i=text.indexOf(word,i+1)) {
    if (!/[a-z0-9_]/u.test(text.charAt(i-1)) && !/[a-z0-9_]/u.test(text.charAt(i+word.length))) return true;
  }
  return false;
}

function wordEvidence(text, word) {
  if (containsTerm(text,word)) return 1;
  if (equivalentTerms.get(word)?.some(term=>containsTerm(text,term))) return .9;
  if (word==='入职难度' || word==='求职准备') {
    if (word==='入职难度' && overallDifficulty.test(text)) return .95;
    if (hiringStage.test(text)) return word==='入职难度' ? .62 : .85;
    return hiring.test(text) ? .24 : 0;
  }
  if (word.length < 3 || /[a-z0-9]/iu.test(word)) return 0;
  const pairs = Array.from({length:word.length-1},(_,index)=>word.slice(index,index+2));
  return .58 * pairs.filter(pair=>text.includes(pair)).length / pairs.length;
}

const equivalentTerms = new Map([
  ...Array.from(employerNames,([chinese,english])=>[chinese,[english]]),
  ...Array.from(employerNames,([chinese,english])=>[english,[chinese]]),
  ['申博',['申请博士','博士申请','报考博士']],['读博',['读博士','攻读博士']],['考博',['博士报考','报考博士']],
  ['怎么选',['选择','选购','挑选']],['怎么挑',['挑选','选择']],['多少钱',['价格','售价']],
  ['毕业后',['毕业以后','毕业之后','往届']],['尺码',['鞋码','尺寸']],
  ['原因',['为什么','为何','之所以','由于']],['为什么',['原因','为何','之所以','由于']],
  ['晚上',['夜间','夜晚','夜里']],['拍照片',['拍照','拍摄']],['拍夜景',['夜景','夜拍','夜间拍摄']],
  ['糊',['模糊','不清晰','不清楚','手抖','对焦不准']],['模糊',['不清晰','失焦']]
]);

const contextWords=new Set('原因 为什么 如何 区别 比较 经验 办法 方法 步骤 可以 选择 选购 推荐 入门 新手 初学者 第一次'.split(' '));
const genericAnchors=new Set('现在 最近 需要 问题 感觉 主要 相关 内容 有没有 有哪些 难不难 好不好 入职难度 求职准备 转行 使用 接入 准备 适合 可以吗 值得吗'.split(' '));
function chinesePageAnchor(original, words) {
  for (const [chinese,english] of employerNames) {
    if (original.includes(chinese) || containsTerm(original.toLowerCase(),english)) return chinese;
  }
  // An exact text requirement on a generated paraphrase like “入职难度”
  // loses originals phrased as “好进吗”. Prefer a subject in the question.
  const candidates = words.flatMap(word=>word.match(/[\p{Script=Han}]{2,10}/gu) || [])
    .filter(term=>original.includes(term) && !contextWords.has(term) && !genericAnchors.has(term));
  return candidates.sort((a,b)=>b.length-a.length)[0] || '';
}
function relevance(text, words) {
  const normalized = text.toLowerCase().normalize('NFKC');
  let hit=0, total=0;
  for (const word of words) {
    // “为何” and “入门” describe the form of an answer; they should not
    // outrank a source that actually discusses the user's subject or constraint.
    const weight=contextWords.has(word) ? .22 : 1;
    total+=weight;
    hit+=weight*wordEvidence(normalized,word);
  }
  return total ? hit/total : 0;
}

function snippet(record, title, words, intent, focus, language) {
  const highlights = Array.isArray(record.highlights) ? record.highlights.filter(s=>typeof s==='string').join('\n') : '';
  let page = typeof record.text==='string' ? record.text : '';
  const answerStart = /(?:\d+|[\d,.]+\s*万)\s*人赞同了该回答/u.exec(page);
  if (answerStart) page = page.slice(answerStart.index+answerStart[0].length);
  const candidates = [];
  const titleKey = title.replace(/[\s\p{P}\p{S}]/gu,'').toLowerCase();
  for (const paragraph of (highlights+'\n'+page).slice(0,18000).split(/\r?\n/u)) {
    if (/显示全部|\.css-[a-z\d]|^\s*(?:#+\s|!\[|\||https?:|关注问题|写回答|邀请回答|发布于|编辑于|知乎用户|默认排序|被浏览|继续浏览|本内容来源)|^\d+ 人赞同|^-{3}|\s[-–—]\s*(?:知乎|zhihu|.*?的回答)\s*$/iu.test(paragraph)) continue;
    const clean = paragraph.replace(/[\u200b-\u200f\uFEFF]/gu,'').replace(/\[([^\]]+)\]\([^)]*\)/gu,'$1')
      .replace(/[*_\x60]+/gu,'').replace(/^\s*(?:[-•]\s*|\d+[.、]\s*)/u,'').trim();
    if (/[:：]\s*$/u.test(clean) && !/[。！？!?]/u.test(clean)) continue;
    const sentences = clean.match(/[^。！？!?]+[。！？!?]*/gu) || [];
    for (let i=0;i<sentences.length;i++) {
      const part = sentences[i].trim();
      const key=part.replace(/[\s\p{P}\p{S}]/gu,'').toLowerCase();
      if (part.length<9 || !key || titleKey.includes(key) || /[？?]$|如果你遇到了这样的问题|希望.*有所帮助/u.test(part)) continue;
      if (part.length<48 && sentences[i+1] && !/[？?]/u.test(sentences[i+1])) candidates.push((part+sentences[i+1]).trim());
      candidates.push(part);
    }
  }
  const scoped=Boolean(intent.target || intent.conditions.length);
  const aboutHiring = words.includes('入职难度') || words.includes('求职准备');
  const readable = candidates.filter(excerpt=>matchesSourceLanguage({title,excerpt},language));
  // If a Chinese title leads to an English answer, suppress the record.
  // An actual title-only question can still be offered as a discussion.
  if (candidates.length && !readable.length) return null;
  const ranked = readable.map((line,index)=>{
    const evidence=scoped ? assessIntent(intent,title+' '+line) : null;
    const ownEvidence=scoped ? assessIntent(intent,line) : null;
    const bonus=evidence?.eligible ? .45*Number(evidence.direct)+.25*Number(ownEvidence.eligible) : 0;
    const fit=focus && measureFocus(focus,{title,excerpt:line});
    const focusScore=fit?.supported && assessIntent(intent,title+' '+line).eligible ? 3+fit.score*2 : 0;
    const hiringEvidence=aboutHiring && (overallDifficulty.test(line) || hiringStage.test(line) || hiring.test(line)) ? .5 : 0;
    const score=focusScore+relevance(line,words)+bonus+hiringEvidence+(line.length>=24 ? .07 : 0)+(index<4 ? .015 : 0)
      - (/资料齐全|点赞收藏|加我|私信|欢迎关注|欢迎报名|添加助教|限时免费|领取资料/u.test(line) ? .6 : 0);
    return {line,score};
  })
    .sort((a,b)=>b.score-a.score);
  const line = ranked[0]?.line || '';
  return line.length>130 ? line.slice(0,129)+'…' : line;
}

function normalize(record, words, intent, excludedConditions, focus, language) {
  const source = zhihuPage(record?.url);
  if (!source || typeof record.title !== 'string') return null;
  const originalTitle = record.title.trim();
  const title = originalTitle.replace(/\s+[-–—]\s*(?:知乎|zhihu|.{1,44}的回答|.{1,20}的\s*\.{3})\s*$/iu,'').slice(0,140);
  if (!title || title==='知乎') return null;
  if(excludedConditions.length) {
    const text=[title,record.text,...(Array.isArray(record.highlights)?record.highlights:[])].filter(value=>typeof value==='string').join('\n');
    if(!assessIntent({...intent,conditions:excludedConditions},text).matchesConditions)return null;
  }
  const excerpt = snippet(record,title,words,intent,focus,language);
  if (excerpt === null || !matchesSourceLanguage({...source,title,excerpt},language)) return null;
  const focused=focus && measureFocus(focus,{...source,title,excerpt});
  if(focus && !focused.supported)return null;
  const titleMatch = relevance(title,words);
  const summaryMatch = relevance(excerpt,words);
  const proof = (title+' '+excerpt).toLowerCase().normalize('NFKC');
  // A company and a short role code identify one subject. An unrelated company
  // with the same code, or an industry article about this employer, is a mismatch.
  const hiringIntent = words.find(word=>word==='入职难度' || word==='求职准备');
  if (hiringIntent && !focus) {
    const anchors = words.filter(word=>word!==hiringIntent).flatMap(word=>word.split(/\s+/u));
    const codes = anchors.filter(word=>shortCode.test(word));
    const namedEmployers = anchors.filter(word=>employerForms.has(word));
    if ([...codes,...namedEmployers].some(word=>wordEvidence(proof,word)<.8)) return null;
    const subjects = anchors.filter(word=>!shortCode.test(word) && !hiring.test(word) && !hiringStage.test(word));
    if (codes.length && subjects.length && !subjects.some(word=>wordEvidence(proof,word)>=.8)) return null;
    const asksEntry=/好不好进|好进吗|难不难进|容易进|录用门槛|入职难度/u.test(proof);
    const evidence = excerpt ? proof : [proof,record.text,...(Array.isArray(record.highlights)?record.highlights:[])].join(' ');
    if (!asksEntry && !overallDifficulty.test(evidence) && !hiringStage.test(evidence) && !hiring.test(evidence)) return null;
  }
  const fit=assessIntent(intent,proof);
  if(!fit.eligible)return null;
  const scoped=Boolean(intent.target || intent.conditions.length);
  // A role synonym or a more specific implementation skill can prove relevance
  // even when it shares no characters with the user's original job title.
  const coverage = focused ? focused.score : Math.max(relevance(proof,words),scoped ? (fit.direct ? .85 : .5) : 0);
  if (!focused && !scoped && titleMatch < .15 && summaryMatch < .62) return null;
  const conditions = words.filter(word=>/^(?:毕业后|往届|全日制|应届|在职|非|未|不|无|\d)/u.test(word));
  const conditionsMatch = scoped ? fit.matchesConditions : conditions.every(word=>wordEvidence(proof,word)>=.8);
  const score = focused ? focused.score : .50*coverage + .28*titleMatch + .14*summaryMatch
    + (source.kind==='answer' && excerpt ? .08 : 0) - (conditionsMatch ? 0 : .23);
  const answersIntent = !hiringIntent || (hiringIntent==='入职难度' ? overallDifficulty.test(excerpt) : hiringStage.test(excerpt));
  const body=assessIntent(intent,excerpt);
  const scopedEvidence=excerpt && (body.eligible || summaryMatch>=.24);
  const direct=scoped ? fit.direct && scopedEvidence : coverage>=.65 && (titleMatch>=.35 || summaryMatch>=.8);
  const matchKind=focused || direct && conditionsMatch && answersIntent ? 'direct' : 'related';
  let author = source.kind === 'answer' ? (/\s[-–—]\s*([^-–—]{1,28})的回答$/u.exec(originalTitle)?.[1] || record.author || '') : '';
  author = String(author).split(/\s*(?:\.css-|[|｜]|\u200b|​ 关注)/u)[0].trim();
  if (author==='N/A' || /^(?:关于作者\s*)?知乎用户$/u.test(author) || author.length>26) author='';
  return {...source,title,excerpt,author,source:'Exa · 知乎公开网页',matchKind,coverage,score};
}

const endpoint='https://mcp.exa.ai/mcp?tools=web_search_advanced_exa';
const questionPaths=['www.zhihu.com/question/','www.zhihu.com/answer/','www.zhihu.com/tardis/bd/ans/','www.zhihu.com/tardis/sogou/ans/','www.zhihu.com/tardis/landing/yidian/ans/'];

async function requestPages(query, domains, signal, basic, language, includeText, naturalQuestion, lite) {
  const tool=basic ? 'web_search_exa' : 'web_search_advanced_exa';
  const objective=language==='en' ? 'Find English-language Zhihu answers addressing the subject and constraints.' :
    '检索知乎中文原回答与讨论，优先用户提到的情境与条件。';
  const args=basic ? {query:'site:zhihu.com '+query,numResults:8,objective}
    : {query,numResults:8,includeDomains:domains,enableHighlights:true,highlightsMaxCharacters:naturalQuestion?250:750,textMaxCharacters:1500};
  if (!basic && !naturalQuestion) args.highlightsQuery=query;
  if (!basic && lite) args.type='lite';
  else if (!basic && includeText) args.includeText=[includeText];
  const response = await fetch(basic ? 'https://mcp.exa.ai/mcp' : endpoint,{
    method:'POST',credentials:'omit',referrerPolicy:'no-referrer',signal,
    headers:{'Content-Type':'application/json',Accept:'application/json, text/event-stream'},
    body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:tool,arguments:args}})
  });
  if (!response.ok) throw Object.assign(Error('Web search temporarily unavailable ('+response.status+')'),{recoverable:response.status>=500});
  const payload = await responsePayload(response);
  if (payload.error || payload.result?.isError) {
    const description=payload.error?.message || payload.result?.content?.[0]?.text || '';
    throw Object.assign(Error('Web search unavailable'),{recoverable:payload.error?.code===-32601 || /unknown tool|tool not found/iu.test(description)});
  }
  const result = payload.result;
  if (Array.isArray(result?.structuredContent?.results)) return result.structuredContent.results;
  if (!Array.isArray(result?.content)) throw Error('Unrecognized search response');
  return result.content.filter(item=>item?.type==='text').flatMap(item=>unpackText(item.text || ''));
}

function visibleRows(rows) {
  const ranked = [...rows.values()].sort((a,b)=>Number(b.matchKind==='direct')-Number(a.matchKind==='direct') || b.score-a.score);
  const cutoff = Math.max(.28,(ranked[0]?.coverage || 0)*.48);
  return ranked.filter(row=>row.coverage>=cutoff && row.score>.20).slice(0,6)
    .map(({key,score,coverage,...row})=>row);
}

export async function findZhihuPages(query, {signal,onAttempt,onResults,refinement,feedback,focusQuestion,fastStart=false} = {}) {
  const original = String(query || '').trim();
  if (!original) return [];
  if (globalThis.navigator?.onLine===false) throw Error('Browser is offline');
  const plan = keywordPlan(original,{refinement,feedback,focusQuestion});
  const language = preferredSourceLanguage(original,{refinement,feedback});
  const intent = searchIntent(original,{refinement,feedback,focusQuestion});
  const focus = compileFocus(focusQuestion,intent);
  const excludedConditions=intent.conditions.filter(condition=>condition.polarity==='exclude');
  const words = (plan.keywords.length ? plan.keywords : [original]).map(word=>word.normalize('NFKC').toLowerCase());
  const precise = plan.queries[0] || original;
  const natural = stripSourceLanguageRequest(original);
  // For a mixed-language question, preserve contiguous names and the user's
  // wording on the first pass. A refined turn must keep its full search plan.
  const useNatural = language==='zh' && /\p{Script=Han}/u.test(natural) &&
    /[？?]|吗|么|如何|怎样|为何|有没|能否|是否|哪[个种里]|多少|好不好|难不难|我想/u.test(natural) &&
    !focusQuestion && !refinement?.turns?.length && !feedback?.note && !intent.conditions.length && !/[；;]/u.test(original);
  const first = useNatural ? natural : precise;
  const next = (useNatural && !/[a-z]/iu.test(natural) ? precise : plan.queries.find(value=>value!==precise && value!==first)) || (useNatural ? precise : original);
  const anchor = language==='zh' ? plan.subjectPhrase || chinesePageAnchor(natural,words) : '';
  // Cached (lite) search has no includeText filter. Use it only for an open
  // Chinese question without a local answer or strict entity/turn constraints.
  const lite=fastStart && useNatural && !plan.subjectPhrase && !intent.target && !intent.conditions.length &&
    !feedback && !focusQuestion && !refinement?.turns?.length && !/[a-z0-9]/iu.test(natural);
  const rows = new Map();
  let primaryFinished=false, broader, stagger;
  async function attempt(attempt,term,basic=false,cached=false) {
    if (signal?.aborted) throw signal.reason || Error('Search cancelled');
    onAttempt?.(term);
    const domains = attempt===0 ? [...questionPaths] : ['www.zhihu.com','zhuanlan.zhihu.com'];
    if (language==='en') domains.push('www.zhihu.com/en/','en.zhihu.com');
    // When the index offers only translations, require one original Chinese
    // term in the pages retrieved by the broader attempt. For an acronym-only
    // query, the ordinary prose particle avoids imposing an unrelated topic.
    const hasReadableAnswer = [...rows.values()].some(row=>row.kind==='answer' && row.excerpt);
    const chineseTerm = attempt===0 && useNatural && (plan.subjectPhrase || /[a-z]/iu.test(natural)) ? anchor :
      attempt && language==='zh' && !hasReadableAnswer ? anchor || '的' : '';
    const records=await requestPages(term,domains,signal,basic,language,chineseTerm,attempt===0 && useNatural,cached);
    if (signal?.aborted) throw signal.reason || Error('Search cancelled');
    for (const item of records) {
      if(matchesRejectedSource(item?.url,feedback?.rejectedUrls) || matchesRejectedSource(item?.url,refinement?.rejectedUrls))continue;
      const row = normalize(item,words,intent,excludedConditions,focus,language);
      if (!row || row.coverage<=0) continue;
      if (plan.subjectPhrase && ![row.title,row.excerpt].some(line=>line?.includes(plan.subjectPhrase))) continue;
      const previous = rows.get(row.key);
      if (!previous || (row.matchKind==='direct' && previous.matchKind!=='direct') ||
          (row.matchKind===previous.matchKind && row.score>previous.score)) rows.set(row.key,row);
    }
    const visible=visibleRows(rows);
    // If the other lookup is still pending, publish this batch immediately.
    if (visible.length && (attempt===0 || !primaryFinished)) onResults?.(visible);
    return visible.filter(row=>row.kind==='answer' && row.excerpt && row.matchKind==='direct').length;
  }
  const startBroader=(basic=false)=>{
    if (!broader) broader=attempt(1,next,basic).then(()=>null,error=>error);
    return broader;
  };
  try {
    // A quick strong first response uses just one request. A slow narrow
    // search no longer holds a useful result from the broader query hostage.
    stagger=setTimeout(()=>{if (!signal?.aborted) startBroader();},600);
    let direct=0, primaryError;
    try { direct=await attempt(0,first,false,lite); } catch (error) { primaryError=error; }
    primaryFinished=true;
    clearTimeout(stagger);
    if (signal?.aborted) throw signal.reason || Error('Search cancelled');
    if (primaryError && !primaryError.recoverable && !broader) throw primaryError;
    if (broader || direct<2) {
      const secondaryError=await startBroader(Boolean(primaryError?.recoverable));
      if (secondaryError && !rows.size) throw secondaryError;
      // When both indexes offered only adjacent discussions or nothing at all,
      // run the original full narrow lookup before declaring the search done.
      if (lite && !secondaryError && !primaryError && !visibleRows(rows).some(row=>
        row.kind==='answer' && row.matchKind==='direct' && row.excerpt)) {
        try { await attempt(0,first); }
        catch(error){if (!rows.size || signal?.aborted)throw error;}
      }
    }
  } finally {clearTimeout(stagger);}
  return visibleRows(rows);
}
