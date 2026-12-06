import http from 'node:http'
import {createHash,randomBytes} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {dirname, extname, resolve, sep} from 'node:path'
import {fileURLToPath, pathToFileURL} from 'node:url'
import {modelConfigured, research} from './agent.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), 'dist')
const mime = {'.html':'text/html', '.css':'text/css', '.js':'text/javascript', '.mjs':'text/javascript', '.json':'application/json', '.svg':'image/svg+xml', '.png':'image/png', '.webp':'image/webp', '.ico':'image/x-icon', '.woff2':'font/woff2'}
const searchEndpoint = 'https://developer.zhihu.com/api/v1/content/zhihu_search'
const authHost = 'https://openapi.zhihu.com'
const flowCookie = 'zx_flow'
const sessionCookie = 'zx_session'
const randomKey = () => randomBytes(32).toString('base64url')

class Problem extends Error {
  constructor(status, code, message) {
    super(message)
    this.status = status
    this.code = code
  }
}

function json(res, status, body) {
  res.writeHead(status, {'Content-Type':'application/json; charset=utf-8'})
  res.end(JSON.stringify(body))
}

function textOnly(value) {
  return typeof value === 'string' ? value.replace(/<[^>]*>/g, '').replace(/&(?:amp|lt|gt|quot|#39|nbsp);/g, entity =>
    ({'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&#39;':"'",'&nbsp;':' '}[entity])).trim() : ''
}

export async function retrieveZhihu(query, secret, fetcher = fetch) {
  const endpoint = new URL(searchEndpoint)
  endpoint.search = new URLSearchParams({Query:query, Count:'10'})
  const response = await fetcher(endpoint, {
    redirect:'error', signal:AbortSignal.timeout(8000),
    headers:{Authorization:'Bearer ' + secret, 'X-Request-Timestamp':String(Math.floor(Date.now()/1000)), 'Content-Type':'application/json'}
  })
  const payload = await response.json().catch(() => null)
  if (response.status === 429 || Number(payload?.Code) === 30001)
    throw new Problem(429, 'RATE_LIMITED', '知乎检索额度或频率已达上限，请稍后重试。')
  if ([401,403].includes(response.status) || Number(payload?.Code) === 20001)
    throw new Problem(502, 'UPSTREAM_AUTH', '知乎未接受当前搜索凭证，请检查开放平台 Access Secret。')
  if (!response.ok || Number(payload?.Code) !== 0 || !Array.isArray(payload?.Data?.Items))
    throw new Problem(502, 'UPSTREAM_ERROR', '知乎检索暂时不可用，请稍后重试。')
  const items = []
  for (const entry of payload.Data.Items) {
    let link
    try { link = new URL(entry.Url) } catch { continue }
    if (link.protocol !== 'https:' || !/^(?:[\w-]+\.)*zhihu\.com$/i.test(link.hostname) || link.username || link.password) continue
    const title = textOnly(entry.Title)
    if (title) items.push({title, url:link.href, excerpt:textOnly(entry.ContentText), author:textOnly(entry.AuthorName)})
  }
  return items
}

function callbackConfig(env) {
  if (!env.ZHIHU_OAUTH_APP_ID || !env.ZHIHU_OAUTH_APP_KEY || !env.ZHIHU_REDIRECT_URI) return null
  try {
    const callback = new URL(env.ZHIHU_REDIRECT_URI)
    const local = callback.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(callback.hostname)
    if ((callback.protocol !== 'https:' && !local) || callback.pathname !== '/auth/zhihu/callback' || callback.search || callback.hash || callback.username || callback.password) return null
    return callback
  } catch { return null }
}

function readCookie(req, name) {
  return (req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith(name+'='))?.slice(name.length+1)
}

function cookie(name, value, seconds, https) {
  return name+'='+value+'; HttpOnly; SameSite=Lax; Path=/; Max-Age='+seconds+(https ? '; Secure' : '')
}

function boundedSet(store, key, value, limit = 512) {
  store.delete(key)
  if (store.size >= limit) store.delete(store.keys().next().value)
  store.set(key, value)
}

function unexpired(store, key) {
  const item = store.get(key)
  if (item?.until > Date.now()) return item
  store.delete(key)
}

export function createApp(env = process.env, fetcher = fetch) {
  const callback = callbackConfig(env)
  const https = callback?.protocol === 'https:'
  const flows = new Map(), sessions = new Map(), results = new Map(), pending = new Map(), rates = new Map()

  async function search(q, client, focusQuestion) {
    if (!env.ZHIHU_ACCESS_SECRET) throw new Problem(503, 'NOT_CONFIGURED', '部署者尚未配置知乎站内搜索。')
    const key = JSON.stringify([q,focusQuestion])
    const cached = unexpired(results, key)
    if (cached) return cached.value
    if (pending.has(key)) return pending.get(key)
    const count = unexpired(rates, client) ?? {count:0, until:Date.now()+60000}
    if (count.count >= 20 || pending.size >= 6) throw new Problem(429, 'RATE_LIMITED', '请求较多，请稍后重试。')
    count.count++
    boundedSet(rates, client, count)
    const job = research(q, query => retrieveZhihu(query, env.ZHIHU_ACCESS_SECRET, fetcher), undefined, {focusQuestion})
      .then(report => {
        const value = {...report, source:'zhihu'}
        boundedSet(results, key, {until:Date.now()+300000, value}, 128)
        return value
      }).finally(() => pending.delete(key))
    pending.set(key, job)
    return job
  }

  return http.createServer(async (req, res) => {
    res.setHeader('Cache-Control','no-store')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('X-Content-Type-Options','nosniff')
    try {
      const url = new URL(req.url, 'http://localhost')
      const path = url.pathname
      if (req.method === 'POST' && path === '/auth/logout') {
        if (!callback || req.headers.origin !== callback.origin) throw new Problem(403, 'ORIGIN', '请从应用内退出。')
        const id=readCookie(req,sessionCookie), current=unexpired(sessions,id)
        if(current && req.headers['x-wenjing-account'] && req.headers['x-wenjing-account']!==current.profileKey)
          throw new Problem(409,'ACCOUNT_CHANGED','当前登录账号已变更。')
        sessions.delete(id)
        res.setHeader('Set-Cookie', cookie(sessionCookie, '', 0, https))
        return json(res, 200, {signedIn:false})
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') throw new Problem(405, 'METHOD', '不支持该请求方法。')
      if (path === '/api/status') {
        const session=unexpired(sessions,readCookie(req,sessionCookie))
        const requested=req.headers['x-wenjing-account']
        const current=(!requested || requested===session?.profileKey) ? session : null
        return json(res, 200, {searchConfigured:Boolean(env.ZHIHU_ACCESS_SECRET),
          oauthConfigured:Boolean(callback), signedIn:Boolean(current), displayName:current?.name ?? '',
          ...(current ? {profileKey:current.profileKey,sessionExpiresAt:current.until} : {}), modelConfigured:modelConfigured(env)})
      }
      if (path === '/api/search') {
        const q = (url.searchParams.get('q') || '').trim()
        if (!q || q.length > 300) throw new Problem(400, 'BAD_QUERY', '请输入 1 至 300 字的搜索线索。')
        const focusQuestion = (url.searchParams.get('focus') || '').trim()
        if (focusQuestion.length>300) throw new Problem(400, 'BAD_QUERY', '下一问最多可输入 300 字。')
        return json(res, 200, await search(q, req.socket.remoteAddress, focusQuestion))
      }
      if (path === '/auth/zhihu' || path === '/auth/zhihu/callback') {
        if (!callback) throw new Problem(503, 'NOT_CONFIGURED', '部署者尚未配置知乎登录。')
        if (path === '/auth/zhihu') {
          const flowId = randomKey(), state = randomKey()
          boundedSet(flows, flowId, {state, until:Date.now()+600000})
          res.setHeader('Set-Cookie', cookie(flowCookie, flowId, 600, https))
          const authorize = new URL('/authorize', authHost)
          authorize.search = new URLSearchParams({app_id:env.ZHIHU_OAUTH_APP_ID, redirect_uri:callback.href, response_type:'code', state})
          res.writeHead(302, {Location:authorize.href})
          return res.end()
        }
        const id = readCookie(req, flowCookie)
        const flow = unexpired(flows,id)
        flows.delete(id)
        res.setHeader('Set-Cookie', cookie(flowCookie, '', 0, https))
        if (!flow || flow.state !== url.searchParams.get('state')) throw new Problem(400, 'INVALID_STATE', '无法确认这次授权来自当前浏览器。请回到首页重新登录。')
        const code = url.searchParams.get('authorization_code') || url.searchParams.get('code')
        if (!code) throw new Problem(400, 'NO_CODE', '未收到知乎授权码，请回到首页重试。')
        const exchange = await fetcher(authHost+'/access_token', {
          method:'POST', redirect:'error', signal:AbortSignal.timeout(8000),
          body:new URLSearchParams({app_id:env.ZHIHU_OAUTH_APP_ID, app_key:env.ZHIHU_OAUTH_APP_KEY,
            grant_type:'authorization_code', redirect_uri:callback.href, code})
        })
        const tokenResponse = await exchange.json().catch(() => ({}))
        const data = tokenResponse.data ?? tokenResponse
        if (!exchange.ok || typeof data.access_token !== 'string' || !data.access_token) throw new Problem(502, 'EXCHANGE_FAILED', '知乎登录未完成，请检查回调地址及应用凭证后重试。')
        const profileResponse = await fetcher(authHost+'/user', {
          redirect:'error', signal:AbortSignal.timeout(8000), headers:{Authorization:'Bearer '+data.access_token}
        })
        // Preserve 64-bit identifiers while leaving quoted strings intact.
        const raw = await profileResponse.text()
        const exact = raw.replace(/"(?:\\.|[^"\\])*"|-?\d+(?:\.\d+)?(?:[Ee][+-]?\d+)?/g,
          word => /^-?\d{16,}$/.test(word) ? JSON.stringify(word) : word)
        const parsed = JSON.parse(exact)
        const person = parsed.data ?? parsed
        const subject = (typeof person.hash_id === 'string' && person.hash_id.trim()) ||
          ((typeof person.uid === 'string' || Number.isSafeInteger(person.uid)) && /^[1-9]\d*$/.test(String(person.uid)) && String(person.uid))
        if (!profileResponse.ok || !subject) throw new Problem(502, 'PROFILE_FAILED', '无法确认授权账号，请重新登录。')
        // Keep a minimal session. Email, phone, token and other profile fields are discarded.
        const seconds = Math.max(1, Math.min(3600, Number(data.expires_in) || 3600))
        const session = randomKey()
        const profileKey=createHash('sha256').update(JSON.stringify([env.ZHIHU_OAUTH_APP_ID,subject])).digest('hex')
        boundedSet(sessions, session, {profileKey, name:textOnly(person.fullname).slice(0,80), until:Date.now()+seconds*1000})
        res.setHeader('Set-Cookie', [cookie(flowCookie,'',0,https), cookie(sessionCookie,session,Math.floor(seconds),https)])
        if((req.headers.accept || '').includes('text/html')){
          // Bind only the history entry that actually completed OAuth. The
          // public account identifier can never establish a server session.
          res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'})
          return res.end('<!doctype html><meta charset="utf-8"><title>正在返回知行问径</title><script>history.replaceState({wenjingLogin:"'+profileKey+'"},"","/");location.reload()</script>')
        }
        res.writeHead(303, {Location:'/'})
        return res.end()
      }
      const asset = resolve(root, '.' + decodeURIComponent(path === '/' ? '/index.html' : path))
      const type = mime[extname(asset).toLowerCase()]
      if (!asset.startsWith(root+sep) || !type) throw new Problem(404, 'NOT_FOUND', '此页面不存在。')
      const bytes = await readFile(asset).catch(() => { throw new Problem(404, 'NOT_FOUND', '此页面不存在。') })
      res.writeHead(200, {'Content-Type':type+(type.startsWith('text/') ? '; charset=utf-8' : '')})
      res.end(req.method === 'HEAD' ? undefined : bytes)
    } catch (error) {
      const known = error instanceof Problem
      json(res, known ? error.status : 502, {code:known ? error.code : 'SERVICE_ERROR', error:known ? error.message : '服务暂时无法响应，请稍后重试。'})
    }
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const port = Number(process.env.PORT || 3000)
  createApp().listen(port, process.env.HOST || '0.0.0.0', () => console.log('知行服务已启动，端口 '+port))
}
