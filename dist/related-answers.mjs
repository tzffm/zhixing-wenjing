import { corpus } from './corpus.mjs';
import { assessIntent, matchesRejectedSource, searchIntent } from './search-intent.mjs';
import { compileFocus, measureFocus } from './focus.mjs';
import { employerNames } from './keyword-search.mjs';
import { preferredSourceLanguage, matchesSourceLanguage } from './source-language.mjs';

const generic = new Set('问题 经验 回答 知乎 办法 方法 一个 哪个 怎样 怎么 如何 为什么 可以 需要 建议 有没有 可能 大家 什么 影响 有什么 时候 有没有 一点 我想 现在 开始 选择 自己 真的 如果 什么样 有人 工作 时间 毕业 新手 初学者 原因 区别 对比 申请 推荐 价格 多少 条件 入门 短期 长期 国内 国外'.split(' '));
const normalize = value => String(value || '').normalize('NFKC').trim().toLowerCase();

// This index only suggests authored answers for further reading. A related
// source can share a subject without answering the user's specific question.
const documents = corpus.filter(item=>item.answerKind === 'answer' && item.evidenceUrl && item.answerText)
  .map(item=>({item, fields:[item.title,...item.tags,...item.clues].map(normalize)}));

export function relatedAnswers(query, keywords = [], options = {}) {
  const input=normalize(query);
  if (!input) return [];
  const intent=searchIntent(query,options);
  const focus=compileFocus(options.focusQuestion,intent);
  const language=preferredSourceLanguage(query,options);
  const employers=[...employerNames].filter(names=>names.some(name=>input.includes(name)));
  const context=[input,...keywords].join(' ');
  const words=new Set(keywords.map(normalize));
  // A compound such as 跑步机 is more informative than an isolated verb such as 跑.
  for (const {item} of documents) {
    for (const value of [...item.tags,...item.clues]) {
      const cue=normalize(value);
      if (cue.length>=2 && input.includes(cue)) words.add(cue);
    }
  }
  const recognized=[...words].filter(t=>t.length>=2 && !generic.has(t) && !/^[\d\s]+$/u.test(t))
    .map(term=>({term, frequency:documents.filter(doc=>doc.fields.some(field=>field.includes(term))).length}))
    .filter(({frequency})=>frequency>0 && frequency<=documents.length/3);
  const terms=recognized.filter(({term})=>!recognized.some(other=>other.term!==term && other.term.includes(term)));
  const scored=documents.filter(({item,fields})=>matchesSourceLanguage({title:item.title,excerpt:item.answerText,url:item.evidenceUrl},language) &&
    (!item.relatedScope || item.relatedScope.every(pattern=>pattern.test(context))) &&
    employers.every(names=>names.some(name=>fields.some(field=>field.includes(name)))) &&
    !matchesRejectedSource(item.evidenceUrl,options.feedback?.rejectedUrls) &&
    !matchesRejectedSource(item.evidenceUrl,options.refinement?.rejectedUrls) &&
    assessIntent(intent,[item.title,item.answerText,item.excerpt].join(' ')).eligible).map(({item,fields})=>{
    if(focus){
      const fit=measureFocus(focus,item);
      return {item,hits:fit.terms,score:fit.supported ? 10+fit.score : 0};
    }
    const matches=terms.filter(({term})=>fields.some(field=>field.includes(term)));
    const hits=matches.map(({term})=>term);
    let score=0;
    for (const {term,frequency} of matches) {
      score+=Math.log(1+documents.length/frequency) * (fields.includes(term)?1.4:1) * Math.min(term.length,5);
    }
    return {item,hits,score};
  }).filter(row=>row.score>=5).sort((a,b)=>b.score-a.score);
  return scored.slice(0,3).map(({item,hits})=>({
    kind:'answer',title:item.title,url:item.evidenceUrl,excerpt:item.answerText,author:item.author || '',
    matchedTerms:hits.slice(0,4),source:'已核对的知乎原回答 · 编辑整理'
  }));
}
