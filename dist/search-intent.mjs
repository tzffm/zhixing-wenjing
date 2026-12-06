import { stripSourceLanguageRequest } from './source-language.mjs';

const tidy=value=>String(value??'').normalize('NFKC').trim();
const compact=text=>tidy(text).toLowerCase().replace(/\s+/gu,'');
const career=/转行|转岗|转做|转职|改行|换行(?:业)?|入行|跨行(?:业)?|转到|转向|转型(?:做|成为|到|为|(?=ai|大模型|人工智能|前端|后端|数据分析))/iu;
const careerEvidence=/转行|转岗|入行|改行|跨行|转型|转职|转做|转向|求职|面试|招聘|就业|入门路线|学习路线|学习路径|职业路径|岗位要求|成为.{0,15}工程师|从.{0,12}到.{0,14}(?:开发|工程师)/u;

// A destination is one concept. Independent mentions of "AI" and "开发"
// elsewhere on a page do not establish a match for application development.
const aiField='(?:ai(?:gc)?|人工智能|大(?:语言)?模型|llm)';
const implementation='(?:开发|工程(?:师)?|构建|搭建|落地|实战)';
const roles=[
  {name:'AI 应用开发', alternative:'大模型应用开发',
    pattern:new RegExp(aiField+'(?:驱动的?|的)?应用(?:程序)?(?:层)?'+implementation+'|'+aiField+'(?:agent|智能体)'+implementation+'|(?:应用开发|应用工程师)(?:方向)?(?:基于|使用)'+aiField,'iu'),
    evidence:new RegExp('(?:rag|检索增强生成|agent|智能体)(?:应用|系统|工作流|助手|项目)?'+implementation+'|(?:开发|构建|搭建)(?:一个|一套)?(?:rag|检索增强生成|智能体)(?:应用|系统|项目|助手)','iu')},
  {name:'数据分析',pattern:/数据分析(?:师)?|商业数据分析|dataanalyst/iu},
  {name:'产品经理',pattern:/产品经理|产品管理岗位|productmanager/iu},
  {name:'前端开发',pattern:/前端(?:开发|工程师)?|frontend(?:engineer|developer)/iu},
  {name:'后端开发',pattern:/后端(?:开发|工程师)?|backend(?:engineer|developer)/iu},
  {name:'算法工程师',pattern:/算法岗|算法工程师|算法开发/u}
];
const genericTarget=/^(?:了|后|时|吗|有|难|容易|但|不知|想|该|要|可|能|从|如何|怎么|怎样|什么|哪些|哪个|哪里|选|需要|准备|注意|没有|过去|之前|经验|一般|一个|换|的|还是|学什么|做什么|找工作|新工作|新岗位|其他行业|其他岗位|别的行业|别的岗位|其他方向)/u;
function destination(question) {
  const text=compact(question);
  if(!career.test(text))return null;
  const after=text.slice(text.search(career)).replace(career,'').replace(/^(?:到|去|成为|做|为|进入|当)/u,'')
    .split(/[，,。；;？！?！]|但是|但我|不要|不考虑|怎么|如何|需要|应该|可行吗|可以吗|有前途吗|难不难|有没有/u)[0]
    .replace(/(?:这个|这一)?(?:岗位|方向|领域|行业)$/u,'');
  const known=roles.find(role=>role.pattern.test(after));
  if(known)return known;
  if(after.length>=2 && after.length<=22 && !genericTarget.test(after)){
    const name=after.replace(/(?:合适吗|好吗|行吗|吗|呢|了)$/u,'');
    if(name.length>=2)return {name};
  }
  // A role before the verb can be the original occupation. Only accept it
  // here in destination-first question frames such as「数据分析怎么入行」.
  const before=text.slice(0,text.search(career));
  if((/入行/u.test(text) || /想(?:做|当|成为)|希望(?:成为|做)|目标(?:是|岗位)/u.test(before)) &&
    !/^(?:从|目前|以前|本来|原来|现在是|我是)/u.test(before)){
    return roles.find(role=>role.pattern.test(before)) || null;
  }
  return null;
}

// Each independently requested condition must occur in the same source.
// Negative clauses are matched separately so they cannot boost a result.
const filters=[
  ['RAG',/\brag\b|检索增强(?:生成)?/iu],
  ['项目实战',/实战|练手|作品集|项目(?:经验|经历|实践|开发|案例)?|动手(?:做|实现)|实操|实践案例/u],
  ['非全日制',/非全日制|非全硕士/u],['全日制',/(?<!非)全日制/u],
  ['算法岗',/算法岗|算法工程师|算法职位|算法研发/u],
  ['模型训练',/训练(?:大)?模型|模型(?:预)?训练|预训练/u],
  ['培训班',/培训班|培训机构|报班|培训课|课程推广|课程广告|课程营销|报名听课|招生推广/u],
  ['零基础',/零基础|没有(?:编程)?基础|无(?:编程)?基础|从零(?:开始)?|零经验/u],
  ['免费',/免费|零成本|不用花钱|不花钱/u],['付费',/付费|收费/u],
  ['Python',/python/iu],['Java 后端',/java(?:程序员|工程师|开发人员)?(?:后端|后台)|(?:后端|后台)(?:语言|技术栈)?java/iu],
  ['Java',/java(?!script|[a-z])/iu],['JavaScript',/javascript/iu],
  ['应届',/应届/u],['在职',/在职|边工作/u],['远程',/远程|居家办公/u],
  ['上海',/上海/u],['北京',/北京/u],['深圳',/深圳/u],['杭州',/杭州/u]
];
// On a follow-up whose subject is implicit, evidence still has to address the
// original question. Using aliases here also handles short queries like 申博.
const subjects=[
  /申博|考博|读博|博士/u,/考研|研究生入学考试/u,/跑步|跑者|晨跑|夜跑|慢跑/u,
  /阅读|读书|看书|书本|合上书|翻书|摘抄|书读完|读完(?:了)?(?:一[本部])?书|书一合上/u,/单词|词汇|生词/u,
  /面试|面谈/u,/租房|租赁住房|租住|租客/u,/装修|家装/u,
  /转行|换行|跨行|转岗|改行|转型/u,/华为|huawei/iu,
  /(?:^|[^a-z])od(?:$|[^a-z])/iu,/王阳明|阳明心学|知行合一/u
];
const segmenter=typeof Intl.Segmenter==='function'?new Intl.Segmenter('zh',{granularity:'word'}):null;
const commonWord=/^(?:我[想们的]?|大家|请问|一下|什么|为啥|为什么|怎样|如何|怎么|可以|能否|适合|哪个|哪些|一个|以后|之后|比较|最好|需要|如果|有没有|是否|值得|问题|选择|推荐|打算|办法|方法|想要|最近|这个|这种|自己|以前|觉得|还是|应该|才好|比较好)$/u;
function originalSubject(root) {
  const text=compact(root);
  const anchors=subjects.filter(pattern=>pattern.test(text));
  if(anchors.length)return {anchors,words:[]};
  const words=segmenter?[...segmenter.segment(tidy(root))].filter(s=>s.isWordLike && s.segment.length>=2 && !commonWord.test(s.segment)).map(s=>compact(s.segment)):[];
  return {anchors,words:[...new Set(words)]};
}
const negative=/^(?:我)?(?:不要(?:看|再)?|不想(?:看|要|做|学|考虑)|不考虑|排除|不包括|别(?:再)?(?:给我|推荐|讲)|不问|不是(?:想问|要找|问|要)?)/u;
const only=/(?:我)?(?:只(?:要|看|想(?:看|找|要|了解)?|考虑|接受)|仅(?:限于|限|看|考虑)|必须(?:是|有|包含)?|希望(?:有|看到|了解)|想(?:看|找|了解)|更关心(?:的是)?|重点(?:看|是)|最好(?:有|是))/u;
const splitClauses=text=>tidy(text).split(/[，,。；;？！?!\n]|(?:而是|但是|但要)|(?=(?:不考虑|排除|不要|不想看))/u).map(x=>x.trim()).filter(Boolean);
export function positiveSearchText(text) {
  return splitClauses(text).filter(part=>!negative.test(compact(part))).join(' ');
}
function collectConditions(question,notes,role) {
  const result=new Map();
  for(const [index,part] of [question,...notes].entries())for(const clause of splitClauses(part)){
    const text=compact(clause),exclude=negative.test(text),explicit=only.test(text);
    let found=false;
    for(const [label,pattern] of filters){
      if(!pattern.test(text) && !pattern.test(clause))continue;
      if(label==='Java' && /java(?:程序员|工程师|开发人员)?(?:后端|后台)|(?:后端|后台)(?:语言|技术栈)?java/iu.test(text))continue;
      if(role?.name===label && !exclude)continue;
      if(!index && !role && !explicit && !exclude)continue;
      const polarity=exclude?'exclude':'include';
      const opposite={'非全日制':'全日制','全日制':'非全日制','免费':'付费','付费':'免费'}[label];
      if(opposite && !exclude && index>0 && (explicit || /改为|改成|其实|实际/u.test(text)) && result.get(opposite)?.polarity==='include')result.delete(opposite);
      result.set(label,{label,pattern,polarity});found=true;
    }
    if((exclude || explicit && (index || role || /只|仅|必须/u.test(text))) && !found && !(role?.pattern?.test(text) && !exclude)) {
      const term=text.replace(negative,'').split(only).at(-1).replace(/^(?:的是|的是要|的是想|看|关于|与)/u,'').replace(/(?:的(?:内容|回答|资料)|相关(?:内容|回答)|就行|即可)$/u,'');
      if(term.length>=2 && term.length<=22 && !/泛泛|大而化之|上次|之前|上一条|这些|刚才|空话|太泛|太宽|具体一点|通用建议|泛谈|泛讲/u.test(term))
        result.set(term,{label:term,polarity:exclude?'exclude':'include'});
    }
  }
  return [...result.values()];
}

export function searchIntent(query, options={}) {
  const settings=typeof options==='string'?{feedback:{note:options}}:options||{};
  const strip=value=>stripSourceLanguageRequest(tidy(value)).trim();
  const parts=tidy(query).split(/[；;]/u).map(strip).filter(Boolean);
  const root=strip(settings.refinement?.rootQuestion) || parts.shift() || '';
  const turns=settings.refinement?.turns || parts;
  const note=strip(settings.feedback?.note);
  const notes=[...new Set([...turns.filter(t=>typeof t==='string').map(strip).filter(Boolean),...(note && !root.includes(note)?[note]:[])])];
  let role=destination(root);
  for(const turn of notes) {
    for(const clause of splitClauses(turn)){
      if(negative.test(clause))continue;
      const newDestination=destination(clause);
      if(newDestination)role=newDestination;
      else if(career.test(root) && (!role || /其实|改为|改成|而是|目标是/u.test(clause))){
        const targetClause=compact(clause).match(/(?:希望进入|希望成为|想进入|想成为|想做|目标(?:岗位)?是|改为|改成)(.{2,25})/u);
        role=(targetClause && destination('转行到'+targetClause[1])) || roles.find(candidate=>candidate.pattern.test(compact(clause))) || role;
      }
    }
  }
  const conditions=collectConditions(root,notes,role);
  const from=role && compact(root).match(/从(?:做)?(.{2,18}?)(?:转行|转岗|转到|转做|转向|转型)/iu);
  if(from) {
    const origin=roles.find(candidate=>candidate.pattern.test(from[1]));
    if(origin && origin!==role && !conditions.some(condition=>condition.label===origin.name || condition.label==='Java 后端' && origin.name==='后端开发')){
      conditions.push({label:origin.name,pattern:origin.pattern,polarity:'include'});
    }
  }
  const subject=!role && (notes.length || settings.focusQuestion) ? originalSubject(root) : null;
  return {target:role?.name || '',action:role?'转行':'',role,root,notes,subject,conditions,focused:Boolean(settings.focusQuestion)};
}

// Zhihu has several public URL shapes for the same answer. Rejecting an
// answer excludes that answer rather than every author on the question.
export function sourceIdentity(value) {
  try {
    const url=new URL(value);
    if(!/^(?:www\.|m\.|en\.|zhuanlan\.)?zhihu\.com$/iu.test(url.hostname))return '';
    const path=url.pathname.replace(/\/$/u,'');
    const answer=/(?:\/answer|\/ans)\/(\d+)$/u.exec(path);
    return answer?'answer:'+answer[1]:url.hostname.replace(/^m\./u,'www.')+path;
  }catch{return '';}
}
export function matchesRejectedSource(url,rejectedUrls) {
  if(!url || !rejectedUrls?.length)return false;
  const id=sourceIdentity(url);
  return Boolean(id && rejectedUrls.some(value=>sourceIdentity(value)===id));
}

export function assessIntent(intent,evidenceText) {
  const text=compact(evidenceText), role=intent.role;
  const scope=intent.subject;
  const matchesOriginal=!scope || (scope.anchors.every(pattern=>pattern.test(text)) &&
    (!scope.words.length || scope.words.filter(word=>text.includes(word)).length>=Math.min(2,Math.ceil(scope.words.length/2))));
  const implementsAI=intent.focused && role?.name==='AI 应用开发' && /(?<![a-z0-9_])rag(?![a-z0-9_])|检索增强生成/iu.test(tidy(evidenceText)) &&
    /知识库|文档(?:检索|切分|问答)|向量检索|检索片段|检索出|分段|嵌入模型|召回|引用|模型接口/u.test(text);
  const matchesTarget=matchesOriginal && (!role || (role.pattern?role.pattern.test(text):text.includes(compact(role.name))) || Boolean(role.evidence?.test(text)) || implementsAI);
  const matchesAction=!intent.action || careerEvidence.test(text);
  const matchesConditions=intent.conditions.every(({label,pattern,polarity})=>{
    const appliedProject=intent.focused && label==='项目实战' && /知识库问答|文档问答|文档搜索系统/u.test(text) &&
      /验收题|测试题|样例请求|示例请求|响应样例|具体实现|部署步骤/u.test(text);
    const present=appliedProject || (pattern ? pattern.test(text) || pattern.test(tidy(evidenceText)) : text.includes(compact(label)));
    return polarity==='exclude'?!present:present;
  });
  const eligible=matchesTarget && matchesConditions;
  return {matchesTarget,matchesAction,matchesConditions,eligible,direct:eligible && matchesAction};
}
