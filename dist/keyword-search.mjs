import { searchIntent, positiveSearchText } from './search-intent.mjs';
import { compileFocus } from './focus.mjs';
import { stripSourceLanguageRequest, preferredSourceLanguage } from './source-language.mjs';

// Keep the query's meaning-bearing text in its original order. For Chinese
// questions, punctuation-free word boundaries alone often split proper names,
// abbreviations and units (e.g. 青铜|器, 申|博, 2027|年).
const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('zh',{granularity:'word'}) : null;
const fillers = new Set('我 我们 我想 想 知道 请问 一下 这个 那个 这样 那样 就是 到底 究竟 应该 应当 一些 一个 一种 一台 有什么 什么 怎么 怎么样 如何 怎样 哪些 能否 可否 是否 能不能 有没有 可以 能够 需要 才能 还能 还 能 能去 了 的 地 中的 吗 呢 么 啊 嘛 是 该 就 很 都 和 或者 与 并且 而且 但是 但 且 关于 对于 在 把 来 去 也 又 然后'.split(' '));
const prefix = /^(?:(?:你好|您好|请问(?:一下)?|麻烦问(?:一下|下)?|想请教(?:一下)?|想请问(?:一下)?|我(?:最近)?想(?:问一下|知道|了解一下)|有没有人知道|有谁知道|我记得(?:以前|之前)?(?:在知乎)?(?:看过|读过)(?:一篇|一个|一条)(?:知乎)?(?:回答|问题)[，,说的是]*)[，,：:\s]*)+/u;
const fillerPhrases = /怎么办|怎么才能|怎么样才能|有什么(?:办法(?:可以)?)?|可不可以|是不是|还有没有|能不能|应该如何|是怎样的|可以吗|有没有人(?:知道|能说说)|请问一下/gu;
const negation = /^(?:没有|无须|无需|不含|不靠|不带|不想|不能|不会|不是|不用|不去|不|未|非|免|无|避免|除外|排除)$/u;
const protectedChinese = /非全日制|全日制|在职|应届(?:生)?|往届(?:生)?|零基础|不通过|不需要|不使用|不依赖|不考虑|不包括|不含|没有|不用|无需|未满|至少|不超过|不低于|以上|以下|以内|以外|大于|小于|毕业后|申博(?!士)|考博(?!士)|考研(?!究)|读研(?!究)|读博(?!士)|多少钱|多长时间|为什么|优缺点|怎么选|怎么挑/gu;
const dateOrAmount = /(?:不超过|不低于|不到|至少|超过|低于|小于|大于|最多|约)?[0-9]+(?:[.,][0-9]+)*(?:[-~至到][0-9]+(?:[.,][0-9]+)*)?(?:万元|千元|万|元|岁|年|月|日|天|周|小时|分钟|秒|公里|千米|米|公斤|毫升|毫克|%)(?:以内|以下|以上|以外|之前|之后)?/gu;
const tech = /(?:\.NET|[a-z][a-z\d]*(?:(?:[-._/][a-z\d]+)+|\+\+|#)?|\d+[a-z][a-z\d]*|\d+(?:\.\d+)*)(?:[ \t]+(?:(?:[A-Z][a-zA-Z\d.+#-]*|\d+(?:\.\d+)*))\b)*/giu;
const englishFillers = new Set('a an the is are was were to of for on in at and or which what how can i my should do does could would'.split(' '));
const translated = new Map([['申博','申请博士'],['考博','博士报考'],['读研','读研究生'],['读博','攻读博士'],['多少钱','价格'],['多长时间','时长'],['为什么','原因'],['怎么选','选择'],['怎么挑','挑选']]);
const intentWords = new Map([['为什么','原因'],['为啥','原因'],['怎么选','选择'],['怎么挑','选择'],['还是','比较'],['哪种','选择'],['哪个好','选择'],['刚学','入门'],['初学','入门'],['刚入门','入门']]);
const intentsLast = new Set('原因 入门 推荐 比较 选择 区别 差别 利弊 价格'.split(' '));
const conversational = new Set('有 做 上 问题 大家 相关 事情 我家 我们家 给 让 让它 它 它们 它的 里 从 用 总是 老是 常常 经常 一直 这么 那么 自己 不明白 想问'.split(' '));
const shortVerb = /^(?:拍|剪|养|背|种|配|修|租|省|搭|练|洗|磨|铺|测|煮|炖)$/u;
const institutionEnd = /(?:大学|学院|医院|博物馆|研究所|研究院|交大|师大|理工|公园)$/u;
const institutionBoundary = /^(?:申请|报考|考入|入读|就读|能上|上|选|有|和|还是|硕士|博士|本科|工作|就医|毕业|参观|访问|推荐|查找|咨询|来自)$/u;
const boundEnding = /^[馆器率表库房证校站制机码费性法者版图日界]$/u;
const technicalOrQuote = new RegExp(['《[^《》]{1,60}》','“[^“”]{1,60}”','「[^「」]{1,60}」','"[^"\n]{1,60}"','[A-Za-z](?:股|站|卷|型|级|盘)',dateOrAmount.source,tech.source,protectedChinese.source].join('|'),'giu');

export const employerNames = new Map([
  ['华为','huawei'],['腾讯','tencent'],['微软','microsoft'],['谷歌','google'],
  ['阿里巴巴','alibaba'],['字节跳动','bytedance'],['英伟达','nvidia']
]);
const employers = [...employerNames.keys(),...employerNames.values()];
const entryQuestion = /(?:好不好进|容不容易进|难不难进|好进|容易进|难进|入职难度)(?:吗|么|啊|呢)?$/u;
const englishEntryQuestion = /^(?:how (?:hard|difficult|easy|competitive) is it|is it (?:hard|difficult|easy)) to (?:get into|join|get hired (?:at|by)|get a job at)\s+/iu;
const examPrefix = /^(?:我(?:现在|最近)?(?:想|准备|打算)|想|准备|打算)(?:报考|考)(?!研|博|虑|试|察|证)(?=[\p{L}\d])/u;
function hiringTerms(question) {
  const lower=question.toLowerCase();
  const explicitHiring=/招聘|求职|入职|校招|社招|面试|岗位|(?:^|[^a-z\d])(?:od|hr|sde)(?![a-z\d])/iu.test(question);
  const employer=employers.some(name=>lower.includes(name)) || /公司|集团/u.test(question);
  const otherTarget=/认证|证书|园区|场馆|大门|网站|官网|大学|学院|俱乐部/u.test(question);
  const employment=explicitHiring || (employer && !otherTarget);
  const asksEntry=employment && (entryQuestion.test(question) || englishEntryQuestion.test(question));
  const wantsExam=examPrefix.test(question);
  const subjectText=question.replace(examPrefix,'');
  const terms=wordsOf(asksEntry ? subjectText.replace(entryQuestion,'').replace(englishEntryQuestion,'') : subjectText).flatMap(word=>{
    const pair=/^([a-z]+)\s+([a-z]{2,3})$/iu.exec(word);
    return employment && pair && employers.includes(pair[1].toLowerCase()) ? pair.slice(1) : [word];
  });
  if (asksEntry) terms.push('入职难度');
  else if (wantsExam) terms.push(employment ? '求职准备' : '报考');
  return terms;
}

function splitChinese(span) {
  if (!span) return [];
  if (!segmenter) {
    // Without ICU, prefer a longer fragment to cutting a proper name in two.
    return span.split(/(?:有没有|怎么样|应该|如何|怎么|是否|可以|以及|还有|并且|的|吗|呢|啊)/u).filter(Boolean);
  }
  const groups=[];
  let group=[];
  function flush() {
    if (!group.length) return;
    const parts=[];
    for (const token of group) {
      if (institutionEnd.test(token) && token.length<=3 && parts.length) {
        let start=parts.length;
        while(start && parts.length-start<3 && !institutionBoundary.test(parts[start-1]) && !institutionEnd.test(parts[start-1])) start--;
        parts.push(parts.splice(start).join('')+token);
      } else if (parts.length && (boundEnding.test(token) || shortVerb.test(parts.at(-1)) || (parts.at(-1).length===1 && token.length===1 && !shortVerb.test(token)))) {
        parts[parts.length-1]+=token;
      } else parts.push(token);
    }
    groups.push(...parts);
    group=[];
  }
  for (const {segment, isWordLike} of segmenter.segment(span)) {
    if (!isWordLike || fillers.has(segment)) flush();
    else group.push(segment);
  }
  flush();
  return groups;
}

function wordsOf(text) {
  const words=[];
  const rest = fragment => {
    for (const block of fragment.replace(fillerPhrases,' ').match(/[\p{Script=Han}]+/gu) || []) {
      words.push(...splitChinese(block));
    }
  };
  let start=0;
  for (const match of text.matchAll(technicalOrQuote)) {
    rest(text.slice(start,match.index));
    const word=match[0];
    // Keep product/version names together, but drop English question framing.
    if (/^[a-z]/iu.test(word) && /\s/u.test(word) && word.split(/\s+/u).some(part=>englishFillers.has(part.toLowerCase()))) {
      words.push(...word.split(/\s+/u).filter(part=>!englishFillers.has(part.toLowerCase())));
    } else if (!englishFillers.has(word.toLowerCase())) words.push(word);
    start=match.index+word.length;
  }
  rest(text.slice(start));
  const merged=[];
  for(let i=0;i<words.length;i++) {
    const word=words[i];
    if ((negation.test(word) || /^(?:不通过|不需要|不使用|不依赖|不包括|不考虑)$/u.test(word)) && words[i+1]) {
      merged.push(word+words[++i]);
    } else merged.push(word);
  }
  return merged;
}

// Match on a compact copy so "Java 后端" and "Java后端" are one span;
// preserve the original spacing of unmatched versions and technology names.
function removeConcepts(text,concepts) {
  const offsets=[];
  for(let i=0;i<text.length;i++)if(!/\s/u.test(text[i]))offsets.push(i);
  const dense=offsets.map(i=>text[i]).join('');
  const omit=new Uint8Array(text.length);
  for(const concept of concepts){
    if(concept.pattern){
      const pattern=new RegExp(concept.pattern.source,'giu');
      for(const hit of dense.matchAll(pattern))omit.fill(1,offsets[hit.index],offsets[hit.index+hit[0].length-1]+1);
    }else{
      const term=(concept.name || concept.label).replace(/\s/gu,'').toLowerCase();
      if(!term)continue;
      const lower=dense.toLowerCase();
      for(let i=lower.indexOf(term);i>=0;i=lower.indexOf(term,i+term.length))omit.fill(1,offsets[i],offsets[i+term.length-1]+1);
    }
  }
  return text.split('').map((c,i)=>omit[i]?' ':c).join('');
}

// Keep both ends of unusually long observations and questions. The upstream
// search transport accepts at most 300 UTF-16 code units per query.
function scopedQuery(...phrases) {
  const parts=[...new Set(phrases.filter(Boolean))];
  if(parts.join(' ').length<=300)return parts.join(' ');
  const budget=300-parts.length+1;
  let cap=Math.floor(budget/parts.length);
  while(parts.reduce((sum,part)=>sum+Math.min(part.length,cap+1),0)<=budget)cap++;
  return parts.map(part=>{
    if(part.length<=cap)return part;
    const half=Math.floor((cap-1)/2);
    return part.slice(0,half).replace(/[\uD800-\uDBFF]$/u,'')+'…'+part.slice(-(cap-half-1)).replace(/^[\uDC00-\uDFFF]/u,'');
  }).join(' ');
}

export function keywordPlan(input,options={}) {
  const raw=String(input || '').normalize('NFKC').trim().slice(0,300);
  if (!raw) return {keywords:[],queries:[]};
  if (/^https?:\/\/[^\s]+$/iu.test(raw)) return {keywords:[raw],queries:[raw]};
  const original=stripSourceLanguageRequest(raw).replace(prefix,'').replace(/[？?!！。\s]+$/u,'').trim();
  const intent=searchIntent(original,options);
  const focusQuestion=stripSourceLanguageRequest(options.focusQuestion || '').trim();
  if(focusQuestion){
    const focus=compileFocus(focusQuestion,intent);
    const base=keywordPlan(input,{...options,focusQuestion:''});
    const constraints=intent.conditions.filter(c=>c.polarity==='include').map(c=>c.label);
    const subject=intent.target || positiveSearchText(intent.root);
    const join=parts=>[...new Set(parts.filter(Boolean))].join(' ');
    const positive=base.keywords.filter(word=>!word.startsWith('排除'));
    const latest=intent.notes.map(text=>positiveSearchText(text)).filter(Boolean).at(-1) || '';
    const detail=wordsOf(latest).filter(word=>word.length>1 && !conversational.has(word)).slice(-8);
    return {
      keywords:[...new Set([...focus.keywords,...base.keywords])],
      queries:[...new Set([scopedQuery(join([subject,intent.action,...constraints]),latest,focus.raw),
        scopedQuery(join([...positive,...constraints]),join(detail),join(focus.keywords) || focus.raw)])]
    };
  }
  const excluded=intent.conditions.filter(c=>c.polarity==='exclude');
  const retry=excluded.length?positiveSearchText(original):original;
  let terms=hiringTerms(retry).filter(Boolean).map(word=>intentWords.get(word) || word);
  // A short noun before 的 can be a single named subject which ICU split
  // into a one-character fragment and an unrelated word (龟 / 背竹).
  const head=/^(?:我家的?|家里的?|这盆|这棵)?([\p{Script=Han}]{2,7})的/u.exec(retry)?.[1];
  const parts=head && wordsOf(head);
  const subjectPhrase=!intent.target && parts?.length>1 && parts.join('')===head &&
    parts.some(part=>part.length===1) && !/我|怎|为何|什么|可以|还是|出来|喜欢|一个|一本/u.test(head) ? head : '';
  if(subjectPhrase)terms=[subjectPhrase,...terms.filter(word=>!parts.includes(word))];
  if(!intent.target)terms.push(...excluded.map(c=>'排除'+c.label));
  if(intent.target) {
    const role=intent.role;
    // Re-tokenise the remainder so titles, technologies and durations outside
    // the destination survive. Preserve excluded topics as negative phrases.
    const positive=positiveSearchText([intent.root,...intent.notes].join('；'));
    const remainder=removeConcepts(positive,[role,...intent.conditions]).replace(/(?:转行|转岗|转做|转到|转向|转型|改行|入行)(?:到|去|做|为|成为|进入)?/gu,' ')
      .replace(/(?:我)?(?:只想看|只想要|只看|只要|希望进入|希望成为|希望看到|更关注|想看看?|想了解)/gu,' ');
    const extras=wordsOf(remainder).filter(word=>
      !['到','做','当','去','我想','了解','相关','方面','考虑','只','仅','要','想要','只想','只要','只看','只考虑','只接受','排除','不要','不考虑','实战','实践','项目','结合','主要','希望','看到','关注','更','只需要','做法'].includes(word));
    terms=[intent.target,intent.action,...intent.conditions.map(c=>(c.polarity==='exclude'?'排除':'')+c.label),...extras];
  }
  const hasSubject=terms.some(term=>term.length>1 && !['问题','大家','相关','情况','事情','办法'].includes(term));
  const unique=[...new Set(hasSubject ? terms.filter(word=>!conversational.has(word)) : terms)];
  const keywords=[...unique.filter(word=>!intentsLast.has(word)),...unique.filter(word=>intentsLast.has(word))];
  if (!keywords.length) return {keywords:[],queries:original ? [original] : []};
  const queryTerms=excluded.length ? keywords.filter(term=>!term.startsWith('排除')) : keywords;
  const precise=queryTerms.join(' ');
  const visual=/摄影|照片|拍照|相机|镜头|拍摄|拍夜景|画面/u.test(original);
  const expanded=queryTerms.map(word=>visual && word==='糊' ? '模糊' : translated.get(word) || word).join(' ')
    .replace(/入职难度$/u,'招聘 机试 面试 难度').replace(/求职准备$/u,'招聘 面试 准备')
    .replace(/出生 (?:在 )?(?:哪里|哪儿|哪)/u,'出生地').replace(/哪一 天/u,'日期');
  const compact=queryTerms.filter(word=>!['推荐','问题','方法','办法','事情','情况','相关','大家','比较'].includes(word)).join(' ');
  const alternateTarget=intent.role?.alternative?precise.replace(intent.target,intent.role.alternative):'';
  let localized=expanded;
  if(preferredSourceLanguage(raw,options)==='zh'){
    for(const [chinese,english] of employerNames){
      localized=localized.replace(new RegExp('\\b'+english+'\\b','giu'),chinese);
    }
  }
  const queries=[...new Set([precise,alternateTarget,localized,expanded,compact,retry].filter(Boolean))];
  return {keywords,queries,...(subjectPhrase ? {subjectPhrase} : {})};
}
