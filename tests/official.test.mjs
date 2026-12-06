import {test} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {createApp, retrieveZhihu} from '../server.mjs'

async function serve(t, env, upstream) {
  const app = createApp(env, upstream)
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
  t.after(() => new Promise(done => app.close(done)))
  return 'http://127.0.0.1:' + app.address().port
}

test('search maps official fields, preserves attribution links and drops non-Zhihu URLs', async () => {
  const sample = {Title:'<em>学习</em>', Url:'https://www.zhihu.com/question/123?utm_source=official',
    ContentText:'阅读 &amp; 复述', AuthorName:'作者'}
  const result = await retrieveZhihu('复习', 'test-access', (url, opts) => {
    assert.equal(url.origin, 'https://developer.zhihu.com')
    assert.equal(url.searchParams.get('Query'), '复习')
    assert.equal(opts.headers.Authorization,'Bearer test-access')
    assert.match(opts.headers['X-Request-Timestamp'], /^\d{10}$/)
    return Response.json({Code:0, Data:{Items:[sample, {...sample, Url:'https://example.org/'}]}})
  })
  assert.deepEqual(result, [{title:'学习', url:sample.Url, excerpt:'阅读 & 复述', author:'作者'}])
})

test('mocked OAuth exchange, profile, session and logout', async t => {
  const callback = 'https://example.org/auth/zhihu/callback'
  const env = {ZHIHU_OAUTH_APP_ID:'demo-app', ZHIHU_OAUTH_APP_KEY:'test-key', ZHIHU_REDIRECT_URI:callback}
  let calls = 0
  const base = await serve(t, env, async (url, opts) => {
    calls++
    if (url.endsWith('/access_token')) {
      assert.equal(opts.body.get('code'), 'sample-code')
      assert.equal(opts.body.get('redirect_uri'), callback)
      return Response.json({code:20000, data:{access_token:'test-token', expires_in:900}})
    }
    assert.equal(url, 'https://openapi.zhihu.com/user')
    assert.equal(opts.headers.Authorization,'Bearer test-token')
    return new Response('{"uid":969570047710216201,"fullname":"测试用户","email":"private@example.org"}')
  })
  async function start() {
    const resp = await fetch(base+'/auth/zhihu', {redirect:'manual'})
    assert.equal(resp.status,302)
    const target = new URL(resp.headers.get('location'))
    assert.equal(target.origin, 'https://openapi.zhihu.com')
    assert.equal(target.searchParams.get('redirect_uri'),callback)
    return {state:target.searchParams.get('state'), cookie:resp.headers.getSetCookie()[0].split(';')[0]}
  }
  const first = await start()
  const denied = await fetch(base+'/auth/zhihu/callback?authorization_code=sample-code', {headers:{Cookie:first.cookie}})
  assert.equal(denied.status,400)
  assert.equal(calls,0)
  const active = await start()
  const target = base + '/auth/zhihu/callback?authorization_code=sample-code&state=' + active.state
  const ok = await fetch(target,{redirect:'manual',headers:{Cookie:active.cookie}})
  assert.equal(ok.status,303)
  assert.equal(calls,2)
  const session = ok.headers.getSetCookie().find(c => c.startsWith('zx_session=')).split(';')[0]
  const status = await (await fetch(base+'/api/status',{headers:{Cookie:session}})).json()
  assert.equal(status.signedIn,true)
  assert.equal(status.displayName,'测试用户')
  assert.match(status.profileKey,/^[a-f0-9]{64}$/)
  assert.ok(status.sessionExpiresAt>Date.now())
  assert.equal(JSON.stringify(status).includes('private@example.org'),false)
  assert.equal(JSON.stringify(status).includes('969570047710216201'),false)
  for(const expected of ['guest','a'.repeat(64),status.profileKey]){
    const view=await (await fetch(base+'/api/status',{headers:{Cookie:session,'X-Wenjing-Account':expected}})).json()
    assert.equal(view.signedIn,expected===status.profileKey)
    assert.equal(view.displayName,expected===status.profileKey?'测试用户':'')
  }
  const wrongLogout=await fetch(base+'/auth/logout',{method:'POST',
    headers:{Cookie:session,Origin:'https://example.org','X-Wenjing-Account':'a'.repeat(64)}})
  assert.equal(wrongLogout.status,409)
  assert.equal((await fetch(target,{redirect:'manual',headers:{Cookie:active.cookie}})).status,400)
  const logout = await fetch(base+'/auth/logout',{method:'POST',headers:{Cookie:session,Origin:'https://example.org'}})
  assert.equal(logout.status,200)
  const signedOut=await (await fetch(base+'/api/status',{headers:{Cookie:session}})).json()
  assert.equal(signedOut.signedIn,false)
  assert.equal(signedOut.profileKey,undefined)
  const explicit=await start()
  const handoff=await fetch(base+'/auth/zhihu/callback?authorization_code=sample-code&state='+explicit.state,
    {headers:{Accept:'text/html',Cookie:explicit.cookie}})
  assert.equal(handoff.status,200)
  const html=await handoff.text()
  assert.ok(html.includes('wenjingLogin:"'+status.profileKey+'"'))
  assert.doesNotMatch(html,/测试用户|private@example.org|test-token|sample-code|969570047710216201/)
})

test('unconfigured server keeps demo available and reports missing credentials', async t => {
  const base = await serve(t, {}, () => { throw Error('No upstream request expected') })
  assert.equal((await fetch(base+'/')).status,200)
  const disabled = await fetch(base+'/api/search?q=sample')
  assert.equal(disabled.status,503)
  assert.equal((await disabled.json()).code,'NOT_CONFIGURED')
  assert.equal((await fetch(base+'/api/search')).status,400)
  assert.equal((await fetch(base+'/server.mjs')).status,404)
})
