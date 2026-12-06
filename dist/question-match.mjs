// Only equivalent wording is rewritten. Residual words (names, numbers, times,
// negation, qualifiers, etc.) must still match, even when a topic is familiar.
function wording(value) {
  if (typeof value !== 'string') return '';
  return value.normalize('NFKC').trim()
    .replace(/^(?:(?:你好|您好)[,！!、\s]+|(?:麻烦(?:您|你)?|请问|我想请问|我想问)(?:一下|下)?[,，:\s]*)+/u,'')
    .replace(/[，,。.!！?？\s]+(?:谢谢(?:您|你)?|多谢)[。.!！?？\s]*$/u,'')
    .replace(/[?？!！。\s]+$/u,'')
    .replace(/(?<=[\p{Script=Han}])[,，\s]+(?=\p{Script=Han})/gu,'')
    .replace(/(?<=\p{Script=Han})\s+(?=[\p{Script=Latin}\d])|(?<=[\p{Script=Latin}\d])\s+(?=\p{Script=Han})/gu,'')
    .replace(/\s+/gu,' ').trim();
}

function intentKey(text) {
  // Preserve the spelling of quoted names as well as operators in technical queries.
  if (/[《》「」“”"‘’]/u.test(text) || /(?:https?:\/\/|[+*=<>#])/iu.test(text)) return text;
  const plain = text
    .replace(/华为\s*od(?![a-z0-9])/giu,'华为OD')
    .replace(/(?:以前|之前|曾经)看过(?:一个|一道)(?:知乎)?问题(?:大意是|大概是|说的是|说|是)[:：]?/u,'')
    .replace(/(?:怎么样才能|怎样才能|如何才能|怎么才能|怎样|如何)/gu,'怎么')
    .replace(/为啥/gu,'为什么')
    .replace(/(?:怎么着|如何是好|该咋办|咋办)/gu,'怎么办')
    .replace(/(?:该|应该)怎么办/gu,'怎么办')
    .replace(/(?:呢|呀|啊)$/u,'')
    .replace(/(?:看|读)完(?:了)?(?:一本)?书(?:之?后|以后)?|(?:书一合上|合(?:起|上)书)(?:之?后|以后)?/gu,'读完书')
    .replace(/读完书(?:时|了)?(?:总是|老是|总|经常|很快就|就|又)?(?:什么都记不住|记不住(?:了)?|忘(?:光|掉|记)?(?:了)?)/gu,'读完书记不住')
    .replace(/(?:换(?:个)?行业|改行)/gu,'转行')
    .replace(/(?:先前|之前|过往|原来)的(?:工作)?经验/gu,'过去的经验')
    .replace(/怎么学习(?=\p{Script=Han})/gu,'怎么学');
  const entry = /^(.+?)(?:好进吗|容易进吗|容易进去吗|好不好进|容不容易进)$/u.exec(plain);
  if (entry) return '进入难度@'+entry[1];
  // Common paraphrases that change word order. The anchored expressions cannot
  // absorb a constraint such as 晚上、三公里、初中生 or a different question type.
  if (/^(?:我)?(?:读完书记不住(?:内容)?(?:了)?(?:怎么办)?|怎么(?:才能)?记住(?:自己)?读过的书(?:的内容)?|怎么记住读完的书)$/u.test(plain)) return '阅读@读后记忆方法';
  if (/^(?:我)?(?:怎么(?:让自己|养成)?坚持跑步(?:的习惯)?|怎么养成跑步(?:的)?习惯|跑步怎么(?:才能)?坚持(?:下去)?|跑步坚持不下去(?:了)?怎么办)$/u.test(plain)) return '跑步@保持习惯的方法';
  if (/^(?:想|我想)?转行(?:了|时|后)?(?:但不知道)?过去的经验(?:还能|能|可以)?(?:用在(?:哪|哪里|哪儿)|怎么用|怎么迁移)$/u.test(plain)) return '转行@迁移已有经验';
  // Merge generic eligibility paraphrases while keeping schools, years and other constraints distinct.
  const doctoral = plain.replace(/(?:硕士研究生|硕士生|研究生)/gu,'硕士')
    .replace(/(?:申请(?:攻读)?博士(?:研究生)?|读博(?:士)?|攻读博士|考博(?:士)?|报考博士)/gu,'申博')
    .replace(/(?:毕业了|毕业以后|毕业之后|毕业后)/gu,'毕业')
    .replace(/(?:可不可以|能不能|能否|是否可以|还能|还可以|能够|可以|能)/gu,'可');
  if (/^(?:我)?(?:已经|已)?硕士毕业(?:了)?(?:可(?:再|继续)?)?申博(?:可)?(?:吗|不|么)?$/u.test(doctoral)) return '硕士毕业@博士申请资格';
  if (/^什么是.+/u.test(plain)) return plain.slice(3)+'是什么';
  // For questions outside the sample corpus, align common question frames.
  // Every subject/qualifying word is preserved.
  const method = plain.replace(/^(?:该怎么|有什么(?:办法|方法)(?:可以|能)?|用什么方法(?:可以|能)?)/u,'怎么')
    .replace(/^(.+?)(?:有什么(?:办法|方法)|的方法(?:是什么|有哪些))$/u,'怎么$1')
    .replace(/^(.+?)怎么(提高|提升|改善|改进|学习|记住|保护|保存|安装|更新)$/u,'怎么$2$1')
    .replace(/^怎么提升/u,'怎么提高');
  const cause = /^(.*?)为什么(.+)$/u.exec(method);
  if (cause) return '因@'+cause[1]+cause[2];
  const causeSuffix = /^(.+?)的原因(?:是什么|有哪些)$/u.exec(method);
  return causeSuffix ? '因@'+causeSuffix[1] : method;
}

function sourceIds(value) {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    const raw = value.trim();
    const explicitId = /^(?:知乎问题(?:编号|ID)?|问题\s*ID)\s*[:：#]?\s*(\d+)$/iu.exec(raw);
    if (explicitId) return {question:explicitId[1]};
    if (!/^(?:https?:\/\/|www\.zhihu\.com\/)/iu.test(raw)) return null;
    const url = new URL(raw.startsWith('www.zhihu.com/') ? 'https://'+raw : raw);
    if (!['http:','https:'].includes(url.protocol) || url.username || url.password || url.port ||
      !['zhihu.com','www.zhihu.com','m.zhihu.com'].includes(url.hostname)) return null;
    const path = url.pathname.replace(/\/$/,'');
    const question = /^\/question\/(\d+)(?:\/answer\/(\d+))?$/u.exec(path);
    if (question) return {question:question[1],answer:question[2]};
    const answer = /^\/(?:answer|tardis\/(?:bd|sogou)\/ans)\/(\d+)$/u.exec(path);
    if (answer) return {answer:answer[1]};
    const mobile = /^\/tardis\/(?:bd|sogou)\/qus\/(\d+)$/u.exec(path);
    if (mobile) return {question:mobile[1]};
  } catch { /* Normal search text is not a URL. */ }
  return null;
}

function identity(node) {
  const direct = sourceIds(node.query);
  if (direct) return direct;
  const result = node.snapshot?.result || node.result;
  const first = result?.hits?.[0];
  // A related result, or a title merely quoted as part of a longer question,
  // does not identify what the user asked. Only a direct title match does.
  if (result?.mode !== 'exact' || !first?.title || wording(node.query) !== wording(first.title)) return null;
  const original = sourceIds(first.url);
  const evidence = sourceIds(first.evidenceUrl);
  return original && evidence?.answer && (!evidence.question || original.question === evidence.question)
    ? {...original,answer:evidence.answer} : original || evidence;
}

function linked(a,b) {
  if (!a || !b) return false;
  if (a.question && b.question) return a.question === b.question;
  return Boolean(a.answer && a.answer === b.answer);
}

function expandedContext(node, query) {
  const expanded = wording(node.lookupQuery || node.snapshot?.lookupQuery);
  if (!expanded || expanded === query) return '';
  // Free-form child queries expand as "child parent". Feedback can also use
  // "original observation". Removing only an exact edge leaves the referent.
  if (expanded.startsWith(query)) return intentKey(expanded.slice(query.length).trim());
  if (expanded.endsWith(query)) return intentKey(expanded.slice(0,-query.length).trim());
  return intentKey(expanded);
}

function refersBack(text) {
  if (/^(?:那么|然后|接下来|那(?:么)?怎|这又|它|这个|那个|这种|那种|上一步|下一步)|(?:这个|那个|这些|那些|这件|这条|这样|那样|这种|那种|它的|前面说的|刚才说的)/u.test(text)) return true;
  // Remove short follow-up phrases in one forward pass. Any remaining subject
  // is meaningful (e.g. 跑步、英语、王阳明), so this shortcut does not apply.
  const remainder=text.replace(/能不能|有没有|有什么|我应该|我该|下一步|为什么|怎么办|怎么|具体|比如|类似|举个|举一|举|可以|能|请|别的|其他|更多|再|还有|想要|给我|给个|给|一个|换个|一下|一直|确实|可能|还是|觉得|知道|试了|之前|有点|不同|需要|多久|几次|多少|分钟|几天|意思|例子|原因|证据|办法|方法|建议|步骤|验证|开始|有效|成功|案例|效果|失败|不行|困难|细节|例|吗|说说|详细|点|每天|做|用|看|个|吗|了|呢|呀|啊|的|要|该|我|有|没|不|很|太|更|仍|然|是|试|讲|说|会/gu,'');
  return remainder === '';
}

function isVerifiedTitle(node, id, otherQuery) {
  const result=node.snapshot?.result || node.result;
  const hit=result?.hits?.[0];
  return result?.mode==='exact' && wording(hit?.title)===otherQuery &&
    (linked(id,sourceIds(hit?.url)) || linked(id,sourceIds(hit?.evidenceUrl)));
}

/** Broad index buckets only. Candidates in a bucket still need sameQuestion(). */
export function questionKeys(value) {
  if (!value) return [];
  const node=typeof value==='string'?{query:value}:value;
  const text=wording(node.query);
  if (!text) return [];
  const keys=new Set(['t:'+intentKey(text)]);
  const id=identity(node);
  if (id?.question) keys.add('q:'+id.question);
  if (id?.answer) keys.add('a:'+id.answer);
  const result=node.snapshot?.result || node.result;
  const title=wording(result?.hits?.[0]?.title);
  if (id && title && isVerifiedTitle(node,id,title)) keys.add('t:'+intentKey(title));
  return [...keys];
}

/** Compare two saved nodes or incoming {query,lookupQuery,parentId,result} objects. */
export function sameQuestion(left,right) {
  if (!left || !right) return false;
  const a = typeof left === 'string' ? {query:left} : left;
  const b = typeof right === 'string' ? {query:right} : right;
  const qa = wording(a.query), qb = wording(b.query);
  if (!qa || !qb) return false;
  const ia=identity(a), ib=identity(b);
  if (ia && ib) return linked(ia,ib);
  if (ia && isVerifiedTitle(a,ia,qb) || ib && isVerifiedTitle(b,ib,qa)) return true;
  if (sourceIds(a.query) || sourceIds(b.query)) return false;
  const ka=intentKey(qa), kb=intentKey(qb);
  if (!ka || ka !== kb) return false;
  const ca=expandedContext(a,qa), cb=expandedContext(b,qb);
  if (!ca && !cb && !refersBack(qa) && !refersBack(qb)) return true;
  if (ca && cb && ca === cb) return true;
  if (ca && cb) return false;
  return (a.parentId || null) === (b.parentId || null) && Boolean(a.parentId || (!ca && !cb));
}
