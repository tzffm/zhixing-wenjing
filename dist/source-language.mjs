const languageName = '(?:简体中文|繁体中文|中文|汉语|英文|英语)';
const sourceNoun = '(?:版(?:本)?|原版|原文|资料|来源|答案|回答|文章|内容|结果|文档|链接)';
const clauseEnd = '(?=$|[\\s，。！？；、,.!?;])';
// Keep ordinary topics such as “怎么读英文文献” and “英语面试” intact.
const directive = new RegExp([
  '(?:请(?:给我|提供|推荐|找)?|给我|提供|推荐|优先(?:看|搜|找)?|只(?:想)?(?:看|要|找|搜|接受)|仅(?:看|要|限|找)|我想看|改(?:看|用|成|为)|不要(?:看)?|不想看|排除|别给我)\\s*'+languageName+'(?:版?的?)?(?:'+sourceNoun+'|'+clauseEnd+')',
  '(?:请|只|改|优先|麻烦)?用\\s*'+languageName+'(?:来)?(?:回答|作答|回复|搜索|检索|呈现)'+clauseEnd,
  '(?:^|[，,；;。])\\s*'+languageName+'(?:版?的?)?'+sourceNoun+clauseEnd,
  '\\b(?:(?:answer|respond|reply|search) in (?:English|Chinese)|(?:English|Chinese)(?:-language)? (?:sources|answers|results) only|only (?:English|Chinese)(?:-language)? (?:sources|answers|results))\\b'
].join('|'),'giu');

export function stripSourceLanguageRequest(value) {
  return String(value || '').replace(directive,' ').replace(/^[\s，,；;。]+|[\s，,；;。]+$/gu,'').trim();
}

export function preferredSourceLanguage(query, options={}) {
  const root = options.refinement?.rootQuestion || String(query || '').split(/[；;]/u)[0];
  const feedback = typeof options.feedback === 'string' ? options.feedback : options.feedback?.note;
  // The refinement history contains the current turn. feedback.note may still
  // describe the previous rating, especially after reopening a saved question.
  const turns = [root,query,feedback,...(options.refinement?.turns || [])];
  for (const turn of turns.reverse()) {
    const request = Array.from(String(turn || '').matchAll(directive)).at(-1)?.[0];
    if (!request) continue;
    const english = /英文|英语|English/iu.test(request);
    const excluded = /不要|不想看|排除|别给我/u.test(request);
    return english !== excluded ? 'en' : 'zh';
  }
  const text = String(root || '').trim();
  if (!text) return '';
  if (/^https?:\/\/[^\s]+$/iu.test(text)) return '';
  if (/\p{Script=Han}/u.test(text)) return 'zh';
  // An isolated brand, role or acronym in this Chinese interface is a topic.
  const words = text.match(/[a-z]+/giu) || [];
  if (words.length >= 2 && /\b(?:how|why|what|when|where|which|who|can|does|do|is|are|should|with|for|vs|to|the|and)\b/iu.test(text)) return 'en';
  return words.length >= 3 && words.some(word=>/^[a-z]{3}/u.test(word)) ? 'en' : 'zh';
}

function textLanguage(value) {
  const text = String(value || '').replace(/https?:\/\/\S+/giu,' ')
    .replace(/\s*[-–—|｜]\s*(?:知乎|zhihu|[^-–—|｜]{1,28}的回答)\s*$/iu,'').trim();
  const han = (text.match(/\p{Script=Han}/gu) || []).length;
  const words = text.match(/[a-z]+/giu) || [];
  // Many Chinese technical titles quote long API names. Count words, not Latin characters.
  const prose = words.filter(word=>word.length >= 2 && word !== word.toUpperCase());
  const lowercaseWords = prose.filter(word=>/^[a-z]/u.test(word)).length;
  if (han && (han >= prose.length || prose.length < 3 || han >= 2 && han > lowercaseWords)) return 'zh';
  if (prose.length >= 3 || prose.length >= 2 && lowercaseWords) return 'en';
  if (words.length >= 2 && /\b(?:how|why|what|is|are|when|where|the)\b/iu.test(text)) return 'en';
  return '';
}

export function matchesSourceLanguage(row, language) {
  if (!language) return true;
  if (!row) return false;
  const mirror = /^https?:\/\/(?:en\.zhihu\.com(?:\/|$)|(?:[\w-]+\.)?zhihu\.com\/en(?:\/|$))/iu;
  if (language === 'zh' && (mirror.test(row.url) || mirror.test(row.evidenceUrl))) return false;
  const title = textLanguage(row.title);
  const excerpt = textLanguage(row.excerpt || row.text);
  return (!title || title === language) && (!excerpt || excerpt === language) &&
    (title === language || excerpt === language);
}
