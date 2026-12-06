import { findReferences } from "./reference-search.mjs";

function element(tag, style, text) {
  const item = document.createElement(tag);
  if (style) item.className = style;
  if (text) item.textContent = text;
  return item;
}

function link(label, href, allowed, style = "reading-link") {
  try {
    const url = new URL(href);
    if (url.protocol !== "https:" || url.username || url.password || url.port || !allowed(url.hostname)) throw Error();
    const item = element("a", style, label);
    item.href = url.href;
    item.target = "_blank";
    item.rel = "noopener noreferrer";
    return item;
  } catch {
    return element("span", style, label);
  }
}

const zhihu = host => host === "zhihu.com" || host.endsWith(".zhihu.com");
const admissions = host => ["yzb.sjtu.edu.cn", "gs.bjtu.edu.cn"].includes(host);
const wiki = host => host === "zh.wikipedia.org";

function readableExcerpt(text,...labels) {
  const compact = value => String(value || "").normalize("NFKC").toLowerCase()
    .replace(/(?:^标题[:：]|[-–—|｜]\s*知乎\s*$)/gu,"")
    .replace(/[\p{P}\p{Z}\s]/gu,"");
  const candidate=compact(text);
  if (!candidate || labels.map(compact).some(label => label && (label===candidate ||
    (candidate.length>=8 && label.includes(candidate))))) return "";
  return text;
}

function control(label, style, act) {
  const item = element("button", style, label);
  item.type = "button";
  item.addEventListener("click", act);
  return item;
}

export function officialReading(answer, onFollowup) {
  const wrap = element("section", "policy-reading");
  const reading = element("div", "reading-main policy-answer");
  reading.append(element("p","read-kind","招生简章核对"), element("h3","read-heading",answer.title),
    element("p","read-answer",answer.answerText));
  if (answer.scope) reading.append(element("p","read-scope",answer.scope));
  const followups = answer.followups || (answer.sources?.some(source => source.url.startsWith("https://yzb.sjtu.edu.cn/"))
    ? ["上交大申博要准备哪些材料", "上交大申博什么时候报名"] : []);
  if (followups.length) {
    const paths = element("div","policy-followups");
    paths.append(element("h4","rail-heading","接着问"));
    for (const query of followups) paths.append(control(query,"reading-link",()=>onFollowup(query)));
    reading.append(paths);
  }
  const sources = element("aside","policy-sources");
  sources.append(element("h3","rail-heading","核对学校原文"));
  for (const source of answer.sources || []) {
    const row = element("div","policy-source");
    row.append(link(source.label,source.url,admissions));
    if (source.note) row.append(element("p","",source.note));
    sources.append(row);
  }
  wrap.append(reading,sources);
  return wrap;
}

export function communityReading(result, chosen, select) {
  const box = element("div","reading-stack");
  const article = element("article","reading-main hit picked");
  const snippet = chosen.answerKind === "snippet" || result.source === "live";
  const hasAnswer = chosen.answerKind === "answer" && Boolean(chosen.answerText);
  const text = hasAnswer ? chosen.answerText : snippet ? readableExcerpt(chosen.excerpt || chosen.answerText,chosen.title,result.query) : chosen.excerpt;
  const kind = hasAnswer ? "回答要点 · 编辑整理" : snippet && text ? "知乎实时检索摘要" : "原题线索 · 尚无回答摘录";
  article.append(element("p","read-kind",chosen.matchKind === "adjacent" ? "延伸阅读 · " + kind : kind));
  const title = element("h3","read-heading");
  title.tabIndex = -1;
  title.append(link(chosen.title,chosen.url,zhihu,"read-title-link"));
  article.append(title);
  if (text) article.append(element("p","read-answer",text));
  else article.append(element("p","read-scope","打开知乎原文，可以核对具体回答和讨论条件。"));
  const source = element("div","read-cite");
  if (chosen.author) source.append(element("span","cite-author","答主 " + chosen.author));
  const url = chosen.evidenceUrl || chosen.url;
  source.append(link(hasAnswer ? "阅读知乎原回答" : snippet ? "打开摘要来源" : "打开知乎原文",url,zhihu));
  if (hasAnswer && chosen.url !== url) source.append(link("问题页",chosen.url,zhihu));
  article.append(source);
  const terms = Array.isArray(chosen.matchedTerms) ? chosen.matchedTerms.filter(Boolean).slice(0,3) : [];
  if (terms.length || chosen.reason) {
    const reasons = element("div","read-cues");
    reasons.append(element("span","cue-label","匹配依据"));
    if (terms.length) for (const term of terms) reasons.append(element("span","cue-word",term));
    else reasons.append(element("span","",chosen.reason));
    article.append(reasons);
  }
  box.append(article);
  const others = result.hits.filter(hit => hit.id !== chosen.id);
  for (const [label, items] of [
    ["其他匹配",others.filter(hit => hit.matchKind !== "adjacent")],
    ["同主题的其他问题",others.filter(hit => hit.matchKind === "adjacent")]
  ]) {
    if (!items.length) continue;
    const group = element("div","read-alternates");
    group.append(element("h4","rail-heading",label));
    for (const hit of items) {
      const btn = control("","read-choice",() => select(hit.id));
      btn.append(element("strong","",hit.title),element("span","",hit.angle || "查看来源"));
      group.append(btn);
    }
    box.append(group);
  }
  return box;
}

function lookupControl(query, area, options) {
  const feedback = element("div","ref-results");
  feedback.setAttribute("aria-live","polite");
  let entries = Array.isArray(options.saved) ? options.saved : [];
  function display(status) {
    feedback.replaceChildren();
    if (status) feedback.append(element("p","ref-status",status));
    if (!entries.length) return;
    feedback.append(element("h4","rail-heading",options.heading));
    for (const row of entries) {
      const entry = element("article","ref-entry");
      entry.append(link(row.title,row.url,options.allowed));
      if (row.excerpt) entry.append(element("p","",row.excerpt));
      feedback.append(entry);
    }
  }
  display();
  const trigger = control(options.label,options.style,async () => {
    const active = new AbortController();
    trigger.disabled = true;
    display(options.progress);
    const timer = setTimeout(()=>active.abort(),options.timeout);
    try {
      const rows = await options.find(query,{signal:active.signal});
      if (rows.length) {
        entries = rows;
        options.onFound?.(rows);
      }
      if (area.isConnected) display(rows.length ? "" : options.empty);
    } catch {
      if (area.isConnected) display(options.error);
    } finally {
      clearTimeout(timer);
      trigger.disabled = false;
    }
  });
  return {trigger,feedback};
}

// Older footpaths only stored a title, URL and excerpt. Derive their source type from the link.
export function pageKind(row) {
  try {
    const url = new URL(row.url);
    if (!zhihu(url.hostname)) return "";
    if (/\/(?:answer|ans)\/\d+/u.test(url.pathname) || /[?&]answer_id=\d+/u.test(url.search)) return "answer";
    if (url.hostname === "zhuanlan.zhihu.com" || /^\/(?:p\/|(?:en\/)?article\/|tardis\/[^/]+\/art\/)/u.test(url.pathname)) return "article";
    return "question";
  } catch { return ""; }
}

function resultRow(row,kind,local,query,keywords) {
  const isAnswer = kind === "answer";
  const item = element("article",isAnswer ? "zhihu-answer" : "zhihu-source");
  item.dataset.kind = kind;
  const meta = isAnswer ? "知乎回答" : kind === "article" ? "知乎专栏" : "知乎问题";
  item.append(element("p","web-source-label",[meta,row.author].filter(Boolean).join(" · ")));
  const heading = element("h3","web-source-title");
  heading.append(link(row.title,row.url,zhihu,"read-title-link"));
  item.append(heading);
  const excerpt=readableExcerpt(row.excerpt,row.title,query,keywords);
  if (excerpt) item.append(element("p","web-excerpt",excerpt));
  const source = element("div","web-source-footer");
  if (excerpt) source.append(element("span","",local ? "根据原回答整理" : "网页检索摘录"));
  source.append(link(isAnswer ? "阅读知乎原回答" : kind === "article" ? "阅读知乎专栏" : "查看问题下的回答",row.url,zhihu));
  item.append(source);
  return item;
}

export function webReading({items, related, phase, attempt, query, keywords, retry, direct, language}) {
  const box = element("section","web-reading");
  box.id = "public-zhihu";
  box.setAttribute("aria-label","知乎网页检索结果");
  const status = element("p","web-status");
  status.setAttribute("role","status");
  const responses = items.filter(row => pageKind(row) === "answer");
  const supporting = items.filter(row => ["question","article"].includes(pageKind(row)));
  if (phase === "loading") status.textContent = attempt ? "正在查找知乎回答 · " + attempt : "正在按关键词查找知乎回答…";
  if (phase === "error") status.textContent = items.length ? "补充检索暂时中断，已取得的来源如下。" : "暂时连不上网页检索服务。";
  if (phase === "offline") status.textContent = "当前处于离线状态。";
  if (phase === "empty") {
    const label = language === "zh" ? "中文" : language === "en" ? "英文" : "";
    status.textContent = direct ? "本轮联网检索没有补充到符合条件的新来源。" : "本次网页检索未找到与这些关键词匹配的"+label+"来源。";
  }
  if (status.textContent) box.append(status);
  if (["error","offline","empty"].includes(phase)) {
    const actions=element("div","web-recovery");
    actions.append(link("在知乎搜这些关键词","https://www.zhihu.com/search?type=content&q="+encodeURIComponent(keywords),zhihu),
      control("重新联网检索","reading-link",retry));
    box.append(actions);
  }
  for (const row of responses.filter(row=>row.matchKind!=="related")) box.append(resultRow(row,"answer",false,query,keywords));
  const adjacent=responses.filter(row=>row.matchKind==="related");
  if (adjacent.length) {
    const group=element("section","related-zhihu");
    group.append(element("h3","rail-heading","相关知乎回答"));
    for (const row of adjacent) group.append(resultRow(row,"answer",false,query,keywords));
    box.append(group);
  }
  if (related.length) {
    const group = element("section","matched-local");
    group.append(element("h3","rail-heading","同关键词的知乎回答"));
    for (const row of related) {
      const item=resultRow(row,"answer",true);
      if (row.matchedTerms?.length) item.prepend(element("p","local-overlap","部分匹配 · "+row.matchedTerms.join("、")));
      group.append(item);
    }
    box.append(group);
  }
  if (supporting.length) {
    const group=element("section","zhihu-supporting");
    group.append(element("h3","rail-heading","相关问题与专栏"));
    for (const row of supporting) group.append(resultRow(row,pageKind(row),false,query,keywords));
    box.append(group);
  }
  return box;
}

export function refinementForm(refine) {
  const form = element("form","refine-form");
  const label = element("label","","补充筛选条件");
  label.htmlFor = "refine-input";
  const row = element("div","refine-row");
  const input = element("input");
  input.id = "refine-input"; input.maxLength = 200; input.required = true;
  input.placeholder = "写下你的背景、想看的内容，或要排除的方向";
  const submit = element("button","secondary","结合原问题再找"); submit.type = "submit";
  row.append(input,submit); form.append(label,row);
  form.addEventListener("submit",event=>{
    event.preventDefault();
    if(input.value.trim())refine(input.value.trim());
    else {input.setCustomValidity("请输入筛选条件");input.reportValidity();}
  });
  input.addEventListener("input",()=>input.setCustomValidity(""));
  return form;
}

export function searchBeyond(query, {allowReference, keywords, retry, loading, showWebSearch}) {
  const area = element("section","search-beyond");
  area.append(element("h3","rail-heading","继续查找来源"));
  const links = element("div","beyond-links");
  if (showWebSearch) {
    const search=control("搜索更多知乎网页","reading-link extra-web-search",retry);
    search.disabled=loading;
    links.append(search);
  }
  links.append(link("去知乎站内搜索","https://www.zhihu.com/search?type=content&q="+encodeURIComponent(keywords),zhihu),
    link("用必应查知乎页面","https://cn.bing.com/search?q="+encodeURIComponent("site:zhihu.com "+keywords),host=>host==="cn.bing.com"));
  if (allowReference) {
    const reference=lookupControl(query,area,{
      label:"查百科资料",style:"reading-link",find:findReferences,allowed:wiki,timeout:9000,
      progress:"正在中文维基百科查找相关条目…",heading:"中文维基百科 · 相关条目",
      empty:"百科没有返回相关条目，可以补充一个具体名称再查。",
      error:"暂时连不上百科服务。可以直接在知乎或必应继续搜索。"
    });
    links.append(reference.trigger);
    area.append(links,reference.feedback);
  } else area.append(links);
  return area;
}
