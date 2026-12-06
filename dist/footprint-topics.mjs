import { keywordPlan } from './keyword-search.mjs';

const normalize = text => String(text ?? '').normalize('NFKC').trim();
const key = text => normalize(text).toLowerCase().replace(/[\s，。！？、,?!：:；;]/gu,'');
const brands = /华为|荣耀|小米|腾讯|阿里巴巴|字节跳动|百度|美团|比亚迪|苹果|索尼|英伟达|微软|联想|小鹏|大疆/gu;
const latinNames = new Map(Object.entries({iphone:'iPhone',ipad:'iPad',macbook:'MacBook',od:'OD',hr:'HR',ai:'AI',python:'Python',java:'Java',javascript:'JavaScript',typescript:'TypeScript',rust:'Rust','c++':'C++','c#':'C#',mate:'Mate',pura:'Pura',pro:'Pro',max:'Max',ultra:'Ultra',su:'SU',se:'SE'}));
const canonical = value => normalize(value).replace(/([a-z])(?=\d)/giu,'$1 ').replace(/([\d])(?=[a-z])/giu,'$1 ')
  .replace(/[a-z]+(?:\+\+|#)?/giu,s=>latinNames.get(s.toLowerCase()) || s).replace(/\bSU\s+(?=\d)/gu,'SU').replace(/\s+/gu,' ');
const generic = new Set('好进 好考 考试 备考 报考 准备 申请 进去 有用 值得 容易 难度 推荐 如何 是什么 方法 价格 选择 区别 时候 时间 需要 怎么办 原因 入门 具体 影响 适合 不同 应该 新手 第一次 什么 怎么 哪个 可以 自己 大家 然后 有点 更好 正在 最近 问题 请问 有没有 有没有人 知道 办法 学习 学会 学好 想学 真的 好用 做好 了解 到底 想问 还是 比较 一般 通常 事情 情况 工作 拿到 以后 之后 毕业后 几年 多久 多长 参加 攻读 必要 learn'.split(' '));
const facets = new Set('材料 资料 申请材料 报名条件 条件 要求 岗位 笔试 面试 机试 复试 备考 报名 流程 考点 题型 难度 薪资 待遇 时间 多久 轮数 几轮 成本 费用 学费 价格 预算 优点 缺点 例子 举例 操作 步骤 做法 方法 成绩 期限 推荐信 简历 导师'.split(' '));
const domainTags = [
  [/申博|申请(?:攻读)?博士|博士(?:申请|报考)|报考博士|考博|读博|攻读博士/u,'博士申请'],
  [/考研|硕士(?:统考|研究生招生考试)|研究生入学考试/u,'考研'],
  [/公务员(?:考试|招考)|国考|省考|公考/u,'公务员考试'],
  [/雅思|IELTS/iu,'雅思'],[/托福|TOEFL/iu,'托福'],
  [/职场转型|换行业|换个行业|转行|改行/u,'转行'],
  [/读书笔记|读完书|合上书|书一合上|看完书|读过的书|阅读后|摘抄/u,'阅读'],
  [/晨跑|夜跑|跑步/u,'跑步'],[/阳明心学|王阳明|知行合一/u,'阳明心学'],
  [/编程|写代码|程序设计/u,'编程']
];

function distinct(values) {
  const seen=new Set();
  return values.filter(value=>{
    const id=key(value);
    if (!id || seen.has(id)) return false;
    seen.add(id);return true;
  });
}

function subjects(query) {
  // Drop the question's framing before tokenizing. “考华为” otherwise splits
  // into 考华 / 为, obscuring the name which identifies the two searches.
  const text=normalize(query).replace(/\bhuawei(?=\s|od\b)/giu,'华为').replace(/^(?:(?:请问(?:一下)?|我想知道|我想了解|我打算|我准备|我计划|我想|想要|想问|想|打算|报考|备考|考(?!研|博|公|试)|学(?!校|生|习)|学习|购买|买|了解)[，,:：\s]*)+/u,'');
  const keywords=keywordPlan(text).keywords.map(canonical);
  const labels=[];
  for (const word of text.matchAll(/[《「“]([^》」”]{2,32})[》」”]/gu)) labels.push(word[1]);
  for (const match of text.matchAll(brands)) {
    const tail=text.slice(match.index+match[0].length).trimStart();
    const product=/^(?:的\s*)?([a-z]+(?:[ -]?\d+(?:\.\d+)*)?(?:\s*(?:Pro Max|Pro|Max|Ultra|Plus))?|手机|平板|电脑|相机|耳机|手表|校招|社招|管培生|笔试|面试)/iu.exec(tail);
    if(product) {
      const model=canonical(product[1]);
      labels.push(match[0]==='苹果' && /^(?:iPhone|iPad|MacBook)/u.test(model) ? model : match[0]+(/[a-z]/iu.test(model)?' ':'')+model);
    } else labels.push(match[0]);
  }
  const institution=/^(?:在|去|申请|报考)?([\p{Script=Han}]{2,12}?(?:大学|学院|电网|研究院|研究所|银行|博物馆|出版社|证券|航空|招聘考试|通讯|集团|空间站|实验室))/u.exec(text);
  if (institution) {
    const code=/^\s*([a-z]{2,5})(?=\s|[^a-z\d]|$)/iu.exec(text.slice(institution[0].length));
    labels.push(institution[1]+(code?' '+canonical(code[1]):''));
  }
  const tech=keywords.filter(word=>/[a-z]/iu.test(word) && !/^(?:https?:|learn$|want$|how$)/iu.test(word));
  labels.push(...tech);
  const domains=domainTags.filter(([test])=>test.test(text)).map(([,name])=>name);
  labels.push(...domains);
  const strong=distinct(labels);
  const content=keywords.filter(word=>word.length>=2 && word.length<=30 && !generic.has(word) && !/^\d+(?:[年月日天元个次])?$/u.test(word) && !/^(?:https?:|www\.)/iu.test(word));
  return {strong,content};
}

function ownTopics(node) {
  const {strong,content}=subjects(node.query);
  const text=normalize(node.query);
  const parentRef=/^(?:那[么这]?|这[个种样条]|它|接下来|具体呢|然后|下一步|比如呢)/u.test(text) && content.every(word=>facets.has(word)||/^(?:那|这|接下来|下一步|后续|具体|还要|它|举个|有几|做起)/u.test(word));
  const procedural=content.every(word=>facets.has(word) || /^(?:有几|几个|多长|准备好|多少|怎么|如何|哪里|哪儿|需要|包含)/u.test(word));
  const source=(Array.isArray(node.sourceTags) ? node.sourceTags : []).filter(tag=>typeof tag==='string' && tag.length<=30 &&
    (key(text).includes(key(tag)) || /^https?:\/\//iu.test(text)));
  const explicit=(Array.isArray(node.tags)?node.tags:[]).filter(tag=>typeof tag==='string' && tag.trim()).map(canonical);
  const candidates=distinct([...explicit,...strong,...content,...source]);
  const own=candidates.filter((tag,index)=>!candidates.slice(0,index).some(prior=>key(prior).includes(key(tag)))).slice(0,3);
  return {own,inherit:!explicit.length && !strong.length && (parentRef || procedural)};
}

// Tags are derived from historical data on read. Node identity, parent links,
// saved results and action records stay attached to the exact original question.
export function tagFootprints(nodes) {
  const entries=new Map(nodes.map(node=>[node.id,{node,...ownTopics(node)}]));
  const tags=new Map();
  for (const id of entries.keys()) {
    const path=[],visited=new Set();
    let entry=entries.get(id);
    while (entry && !tags.has(entry.node.id) && !visited.has(entry.node.id)) {
      path.push(entry);visited.add(entry.node.id);
      entry=entry.inherit ? entries.get(entry.node.parentId) : null;
    }
    let inherited=entry ? tags.get(entry.node.id) || [] : [];
    for (const step of path.reverse()) {
      inherited=distinct([...inherited,...step.own]).slice(0,3);
      tags.set(step.node.id,inherited);
    }
  }
  return nodes.map(node=>({...node,tags:tags.get(node.id) || []}));
}

export function findFootprints(nodes, query, mode='question') {
  const text=normalize(query);
  const byTag=mode==='tag' || text.startsWith('#');
  const terms=text.replace(/^#+\s*/u,'').split(/\s+/u).map(key).filter(Boolean);
  if (!terms.length) return nodes.slice();
  return nodes.filter(node=>{
    const fields=byTag ? (node.tags || []).map(key) : [key(node.query)];
    return terms.every(term=>fields.some(field=>field.includes(term)));
  });
}
