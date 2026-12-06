import { assessIntent, matchesRejectedSource, searchIntent } from './search-intent.mjs';

const normalized = value => String(value || '').normalize('NFKC').toLowerCase().replace(/\s+/gu,' ').trim();
const segmenter = typeof Intl.Segmenter==='function' && new Intl.Segmenter('zh',{granularity:'word'});
const stop = new Set('如果 怎么 怎样 如何 需要 应该 可以 能够 应当 是否 为什么 什么 哪个 哪些 哪里 自己 用户 一个 一次 一条 一段 两道 每天 每次 才能 已经 还有 然后 之后 第一步 下一步 继续 针对 具体 实际 开始 进行 确定 找到 解决 问题 方案 方法 步骤 比较 选择 适合 最小 回答 答案 内容 参考 实践 项目 部分 一致 分别 哪种 判断 有效 标准 结果 应用 开发 时候 最先 明确 这个 那个 还是 环节 也能 同一 同样 同一套 这样 那样 究竟 哪一步 地方 一道'.split(' '));
// Concepts shared by different descriptions of an action. Unlisted subjects
// and technologies are retained verbatim by the word segmenter below.
const concepts = [
  ['引用出处','引用','出处','溯源','来源标注','原文依据','原句'],
  ['检索片段','检索片段','检索','召回','文档搜索','retrieval'],
  ['文档分段','分段','分块','切块','切分','chunking'],
  ['验证','验收','核对','验证','检查','测试','评测','标准答案','对照'],
  ['排查','排查','定位','区分','答错','错误','出了错','出错','诊断','调试'],
  ['无依据','无依据','缺少依据','没有依据','无法回答','无答案','拒答'],
  ['接口','接口','api'],['权限','权限','鉴权','访问控制'],['部署','部署','上线'],
  ['复述','复述','自己的话','日常说法','讲给','讲清楚','合上书','闭卷','盖住原文','主动回忆'],
  ['摘抄','摘抄','摘录','书摘','摘句','划线'],['读书笔记','读书笔记','阅读笔记','阅读记录'],
  ['自问','自问','自测','自我提问','改写成问题','改成问题','改成一个问题','改写成一个问题'],
  ['导师','导师','博导'],['推荐信','推荐信','推荐函'],['申请材料','申请材料','材料清单'],
  ['机试','机试','编程笔试','上机考试'],['作品集','作品集','项目集'],
  ['RAG','rag','检索增强生成'],['知识库','知识库','文档问答'],['模拟面试','模拟面试','面试模拟']
];
const genericAction = new Set(['验证','排查']);
const backgroundObjects=new Set(['RAG','知识库']);
const deliverables=new Set(['引用出处','文档分段','无依据','权限','部署','自问','摘抄','推荐信','申请材料','机试','作品集','模拟面试']);

function contains(text, term) {
  if (!/^[a-z0-9_]+$/u.test(term)) return text.includes(term);
  return new RegExp('(?<![a-z0-9_])'+term+'(?![a-z0-9_])','u').test(text);
}

export function compileFocus(question, intent) {
  const raw=String(question || '').trim().slice(0,300);
  if(!raw)return null;
  const text=normalized(raw), background=normalized([intent?.root,...(intent?.notes || [])].join(' '));
  let remainder=raw.toLowerCase();
  const groups=[];
  for(const [label,...terms] of concepts){
    if(!terms.some(term=>contains(text,term)))continue;
    groups.push({label,terms});
    for(const term of terms.sort((a,b)=>b.length-a.length))remainder=remainder.replaceAll(term,' ');
  }
  const words=segmenter?[...segmenter.segment(remainder)].filter(word=>word.isWordLike).map(word=>word.segment):
    remainder.match(/[a-z][a-z0-9_+#.-]*|[\p{Script=Han}]{2,}/gu) || [];
  for(const word of new Set(words)){
    if(word.length<2 || stop.has(word) || /^\d+$|^[零一二两三四五六七八九十]+[道种个项步天周次]$/u.test(word))continue;
    groups.push({label:word,terms:[word]});
  }
  for(const group of groups){
    group.background=group.terms.some(term=>contains(background,term));
    group.weight=group.background || backgroundObjects.has(group.label) ? .35 : genericAction.has(group.label) ? .6 : 1;
  }
  return {raw,groups,keywords:groups.slice(0,10).map(group=>group.label)};
}

export function measureFocus(focus, source) {
  const empty={supported:false,score:0,terms:[]};
  if(!focus || !source || source.answerKind==='question' || source.kind==='question')return empty;
  const rawBody=String(source.answerText || source.excerpt || '').trim();
  const body=normalized(rawBody),title=normalized(source.title);
  const questionOnly=/[？?]$/u.test(rawBody) && !/[。！!.]\s*\S/u.test(rawBody);
  if(body.length<12 || title.includes(body) || questionOnly)return empty;
  const hits=focus.groups.filter(group=>group.terms.some(term=>contains(body,term)));
  if(!hits.length)return empty;
  const newGroups=focus.groups.filter(group=>!group.background);
  const candidates=newGroups.length ? newGroups : focus.groups;
  const actions=candidates.filter(group=>!genericAction.has(group.label) && !backgroundObjects.has(group.label));
  const specific=actions.length ? actions : candidates;
  const matched=specific.filter(group=>hits.includes(group));
  const tasks=specific.filter(group=>deliverables.has(group.label));
  const bodyScore=hits.reduce((sum,group)=>sum+group.weight,0);
  const total=focus.groups.reduce((sum,group)=>sum+group.weight,0);
  const coverage=bodyScore/total;
  const supported=(!tasks.length || tasks.some(group=>hits.includes(group))) &&
    matched.length>=Math.min(2,Math.max(specific.length,1)) && coverage>=.34;
  const titleScore=hits.filter(group=>group.terms.some(term=>contains(title,term))).length/hits.length;
  const corroborated=hits.filter(group=>{
    const aliases=group.terms.filter(term=>contains(body,term));
    return aliases.some(term=>aliases.some(other=>!other.includes(term) && !term.includes(other)));
  }).length;
  return {supported,score:coverage+.06*titleScore+.12*corroborated/hits.length,terms:hits.map(group=>group.label)};
}

export function bestFocusedSource(focusQuestion, candidates, context={}) {
  const intent=searchIntent(context.lookupQuery || context.refinement?.rootQuestion || '',{...context,focusQuestion});
  const focus=compileFocus(focusQuestion,intent);
  let best=null, high=0;
  for(const source of candidates || []){
    const url=source?.evidenceUrl || source?.url;
    if(!url || matchesRejectedSource(url,context.feedback?.rejectedUrls) ||
      matchesRejectedSource(url,context.refinement?.rejectedUrls))continue;
    if(!assessIntent(intent,[source.title,source.answerText || source.excerpt].join(' ')).eligible ||
      !assessIntent(intent,[source.title,source.answerText,source.excerpt].join(' ')).matchesConditions)continue;
    const fit=measureFocus(focus,source);
    if(fit.supported && fit.score>high){best=source;high=fit.score;}
  }
  return best;
}
