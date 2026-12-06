import test from 'node:test'
import assert from 'node:assert/strict'
import { research } from '../agent.mjs'

const first = {title:'问题甲',url:'https://www.zhihu.com/question/123'}
const second = {title:'问题乙',url:'https://www.zhihu.com/question/456'}

test('generic model rewrite and generic first-page results cannot discard the named destination',async()=>{
  const query='如何转行到 AI 应用开发；只看 RAG 项目实战'
  const generic=[1,2,3].map(id=>({title:'转行方法'+id,url:'https://www.zhihu.com/answer/'+id,excerpt:'把简历和意向岗位要求做对照。'}))
  const useful={title:'转行大模型应用开发怎样做项目',url:'https://www.zhihu.com/answer/4',excerpt:'RAG 项目实战从模型接口与文档检索开始。'}
  const terms=[]
  const result=await research(query,async term=>{terms.push(term);return terms.length===1?generic:[useful]},async()=>({query:'如何转行'}))
  assert.equal(terms[0],query)
  assert.equal(terms.length,2)
  assert.ok(terms.every(term=>term.includes('应用开发') && term.includes('RAG')))
  assert.deepEqual(result.items,[useful])
})

test('model-free mode uses original query and preserves source order', async () => {
  const result = await research('一个问题', async () => [first,second], async () => null)
  assert.deepEqual(result.items,[first,second])
  assert.deepEqual(result.trace.queries,['一个问题'])
})

test('sparse rewritten search retries original clue and ranks only retrieved IDs', async () => {
  const result = await research('书一合上就想不起来', async q => q === '阅读 遗忘' ? [first] : [first,second],
    async (_, payload) => payload.evidence ? {order:[8,1,1,'0']} : {query:'阅读 遗忘'})
  assert.deepEqual(result.items,[second,first])
  assert.deepEqual(result.trace.queries,['阅读 遗忘','书一合上就想不起来'])
})

test('an optional second retrieval failure preserves usable evidence', async () => {
  const result = await research('忘了书的内容', async q => {
    if (q === '阅读 遗忘') return [first]
    throw Error('unavailable')
  }, async () => ({query:'阅读 遗忘'}))
  assert.deepEqual(result.items,[first])
})

test('without a model an empty first result triggers one alternate query', async () => {
  const calls = []
  const result = await research('书一合上就忘了', async q => {
    calls.push(q)
    return calls.length === 2 ? [first] : []
  }, async () => null)
  assert.equal(calls.length,2)
  assert.notEqual(calls[1],calls[0])
  assert.deepEqual(result.items,[first])
})

test('mixed Chinese questions retry in Chinese when the provider returns only English sources', async () => {
  const query='华为od好进吗'
  const calls=[]
  const english=[1,2,3].map(id=>({title:'Huawei OD interview experience',
    excerpt:'The hiring process includes interviews and coding tests.',url:'https://www.zhihu.com/answer/'+id}))
  const chinese={title:'华为 OD 面试有哪些难点？',excerpt:'作者回顾了机试及面试中的技术追问。',url:'https://www.zhihu.com/answer/9'}
  const result=await research(query,async term=>{
    calls.push(term)
    return calls.length===1 ? english : [...english,chinese]
  },async()=>({query:'How hard is it to join Huawei OD?'}))
  assert.equal(calls.length,2)
  assert.ok(calls.every(term=>term.includes('华为') && /od/iu.test(term)))
  assert.deepEqual(result.items,[chinese])
  const generic=await research(query,async()=>[chinese],async()=>({query:'华为入职难度'}))
  assert.equal(generic.trace.queries[0],query)
})
