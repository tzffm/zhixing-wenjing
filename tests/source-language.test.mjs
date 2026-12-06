import test from 'node:test';
import assert from 'node:assert/strict';
import {preferredSourceLanguage, matchesSourceLanguage, stripSourceLanguageRequest} from '../dist/source-language.mjs';

test('acronyms and topics about English preserve the Chinese reading language',()=>{
  for (const query of ['华为od好进吗','Huawei OD 好进吗','AI 应用开发怎么转行','英语面试怎么准备','研究生怎么读英文文献','OD','Java RAG']) {
    assert.equal(preferredSourceLanguage(query),'zh',query);
    assert.equal(stripSourceLanguageRequest(query),query);
  }
  assert.equal(preferredSourceLanguage('https://www.zhihu.com/tardis/bd/ans/317'),'');
  assert.equal(preferredSourceLanguage('How do I prepare for a Huawei OD interview?'),'en');
  assert.equal(preferredSourceLanguage('如何准备华为OD面试，只看英文资料'),'en');
  assert.equal(stripSourceLanguageRequest('如何准备华为OD面试，只看英文资料'),'如何准备华为OD面试');
  const refinement={rootQuestion:'如何准备华为 OD 面试',turns:['只看英文资料','改用中文回答']};
  assert.equal(preferredSourceLanguage(refinement.rootQuestion,{refinement,feedback:{note:'只看英文资料'}}),'zh');
  assert.equal(preferredSourceLanguage('什么是 RAG',{feedback:{note:'不要英文回答'}}),'zh');
});

test('display language checks titles, excerpts and actual mirror URLs',()=>{
  const mixed={title:'Java、RAG 与 Spring Boot 的实战',excerpt:'用 Spring Boot 构建 RAG 知识库，先将文档分段再检索。'};
  const foreign={title:'How hard is it to join 华为 OD? - 知乎',excerpt:'Applicants report that the coding assessment is challenging.'};
  assert.equal(matchesSourceLanguage(mixed,'zh'),true);
  assert.equal(matchesSourceLanguage(mixed,'en'),false);
  assert.equal(matchesSourceLanguage({title:'Spring Boot vs Quarkus 对比'},'zh'),true);
  assert.equal(matchesSourceLanguage({title:'Huawei OD',excerpt:'我投递的是软件开发岗位。'},'zh'),true);
  assert.equal(matchesSourceLanguage(foreign,'zh'),false);
  assert.equal(matchesSourceLanguage(foreign,'en'),true);
  assert.equal(matchesSourceLanguage({title:mixed.title,excerpt:foreign.excerpt},'zh'),false);
  for(const url of ['https://en.zhihu.com/question/11','https://www.zhihu.com/en/answer/312']){
    assert.equal(matchesSourceLanguage({...mixed,url},'zh'),false);
  }
});
