import { search, SEARCH_EDITION } from "./engine.mjs";
import { openHistory, newSearchNode, withSnapshot, withAction, makePersonalAction, completedAction, selectedAction, describeNode } from "./history.mjs";
import { renderTree } from "./tree-view.mjs";
import { officialReading, communityReading, searchBeyond, refinementForm, pageKind, webReading } from "./reading-view.mjs";
import { keywordPlan } from "./keyword-search.mjs";
import { relatedAnswers } from "./related-answers.mjs";
import { findZhihuPages } from "./reference-search.mjs";
import { openProfiles } from "./profiles.mjs";
import { buildRefinement } from "./refinement.mjs";
import { matchesRejectedSource, sourceIdentity } from "./search-intent.mjs";
import { recommendNextStep } from "./next-step.mjs";
import { bestFocusedSource } from "./focus.mjs";
import { createNextCard } from "./next-card.mjs";
import { preferredSourceLanguage, matchesSourceLanguage } from "./source-language.mjs";

const el = (name, className, value) => {
  const node = document.createElement(name);
  if (className) node.className = className;
  if (value !== undefined) node.textContent = value;
  return node;
};
const byId = (id) => document.getElementById(id);
let config = { searchConfigured: false, oauthConfigured: false };
let local,tab;
try {local=window.localStorage;} catch {}
try {tab=window.sessionStorage;} catch {}
// A tab opened from another tab can inherit sessionStorage. Resume only a
// reload of the same history entry, never an ordinary visit to the link.
const entryKey="zhixing.visits.v2.page";
function ownsPageEntry(){
  try{return Boolean(history.state?.wenjingVisit && tab?.getItem(entryKey)===history.state.wenjingVisit);}
  catch{return false;}
}
const isReload=performance.getEntriesByType("navigation")[0]?.type==="reload";
const profiles=openProfiles(local,tab,{resumeVisit:isReload && ownsPageEntry(),visitId:history.state?.wenjingVisit});
function markVisit(){
  try{
    history.replaceState({...history.state,wenjingVisit:profiles.visitId},"");
    tab?.setItem(entryKey,profiles.visitId);
  }catch{}
}
markVisit();
let historyStore,booted=false,configRequest=0,accountCheck,sessionTimer;
const authSignal="zhixing.profiles.v1.session-change";
const webSearchEdition = 8;
let mapSelection = null;
let branchParent = null;
let current = null;
let generation = 0;
let view = "map";
let activeRequest;
let webRequest;
let webState;
let nextState;
let actionDraft;
const pendingChecks = new Set();
const outcomes = { helped: "验证有效", stuck: "遇到阻碍", mismatch: "问题不符" };
const personalOutcomes = {...outcomes,mismatch:"与预期不符"};

function notify(message) {
  byId("live-status").textContent = [message,(historyStore?.limited || profiles.memoryOnly) ? "浏览器存储不可用，新记录暂存于当前页面。" : ""].filter(Boolean).join(" ");
}
function safeZhihuUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && (url.hostname === "zhihu.com" || url.hostname.endsWith(".zhihu.com"))) return url.href;
  } catch {}
  return "";
}
function externalLink(label, href, className = "original") {
  const url = safeZhihuUrl(href);
  if (!url) return el("span", className, label);
  const link = el("a", className, label);
  link.href = url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  return link;
}
function button(label, style, onClick) {
  const node = el("button", style, label);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}
function journalRecords() {
  return historyStore.all().flatMap(node => node.actions.map(record => ({...record,nodeId:node.id})))
    .sort((a,b) => b.date.localeCompare(a.date));
}
function drawTree() {
  if(!historyStore)return;
  const nodes = historyStore.all().map(node => describeNode(node,historyStore.get));
  mapSelection = historyStore.get(mapSelection)?.id || nodes.at(-1)?.id || null;
  renderTree(byId("route-tree"), {nodes, selectedId:mapSelection,profileKey:profiles.current.key,profileName:profiles.current.name,storage:profiles.storage,
    onSelect(id) {mapSelection=id;}, onReopen:reopenNode, onBranch:beginBranch, onRecord:openActionEditor});
  byId("journal-count").textContent = journalRecords().length;
}
function clearBranch() {
  branchParent = null;
  byId("branch-context").hidden = true;
  byId("branch-parent").textContent = "";
}
function beginBranch(id) {
  const node=historyStore.get(id);
  if (!node) return;
  resetHome(false);
  mapSelection = id;
  branchParent = id;
  byId("branch-context").hidden = false;
  byId("branch-parent").textContent = node.query;
  byId("search-submit").textContent = "提交追问";
  drawTree();
  byId("query").focus();
}
function goMap() {
  resetHome(false);
  showView("map");
  drawTree();
  byId("route-tree").focus();
}
function rankedSnapshot(query,options) {
  const result=search(query,options);
  if(options.liveResults?.length && !result.hits.length){
    const local=search(query,{...options,liveResults:undefined});
    if(local.hits.length)return {result:local,liveResults:undefined};
  }
  return {result,liveResults:options.liveResults};
}
// A new observation can resolve one side of the preceding question. Keep its
// wording in the route, but let the new evidence lead the first retrieval.
function retrievalFocus(ctx){
  return ctx.turnKind==="refine" || (ctx.turnKind==="feedback" && ctx.feedback?.note) ? undefined : ctx.focusQuestion;
}
const readingKey=ctx=>JSON.stringify([ctx.lookupQuery || ctx.query,ctx.refinement,ctx.feedback,ctx.focusQuestion || "",ctx.turnKind || ""]);

function clearNext() {
  nextState?.controller?.abort();
  nextState=null;
}
function earlierQuestions(id) {
  const questions=[],seen=new Set();
  for(let node=historyStore.get(id);node && !seen.has(node.id);node=historyStore.get(node.parentId)){
    seen.add(node.id);
    questions.push(node.query);
    if(node.snapshot.focusQuestion)questions.push(node.snapshot.focusQuestion);
  }
  return questions;
}
function saveNext(context,step){
  const node=historyStore.get(context.nodeId);
  if(!node)return;
  if(node.nextStep?.question!==step.question)historyStore.put({...node,nextStep:step});
  const feedback=context.feedback;
  if(context.turnKind!=="feedback" || !feedback?.actionId)return;
  const origin=historyStore.get(feedback.originId);
  const record=origin?.actions.find(a=>a.id===feedback.actionId);
  if(record && record.outcome===feedback.outcome && record.note===feedback.note && record.nextQuery!==step.question)
    historyStore.put({...origin,actions:origin.actions.map(a=>a.id===record.id ? {...a,nextQuery:step.question,nextQueryKind:"recommended"} : a)});
}
function renderNext(){
  const mount=byId("next-slot");
  if(!mount || !current || !webState || view!=="search")return;
  const selected=current.turnKind==="next";
  if(!selected && !current.feedback && !current.refinement?.turns?.length)return;
  const key=current.nodeId+"|"+webState.requestKey+"|"+(current.turnKind || "");
  let state=nextState;
  if(state?.key!==key){clearNext();state=nextState={key,rows:[],phase:"idle"};}
  const evidenceIds=webState.items.map(row=>row.url).join("|");
  if(!state.step || (!selected && evidenceIds && evidenceIds!==state.evidenceIds)){
    state.evidenceIds=evidenceIds;
    const step=selected ? {question:current.focusQuestion,reason:""} :
      recommendNextStep(current,{pages:webState.items,asked:earlierQuestions(current.nodeId)});
    if(step?.question && step.question!==state.step?.question){
      if(state.step){
        clearNext();
        state=nextState={key,rows:[],phase:"idle",evidenceIds};
      }
      state.step=step;
      if(!selected)saveNext(current,step);
      state.card=createNextCard(step,selected,()=>{
        if(nextState!==state)return;
        if(step.clarify){byId("refine-input")?.focus();return;}
        run(step.question,{parentId:current.nodeId,turnKind:"next",focusQuestion:step.question,seedPages:state.rows});
      },source=>practiceFocusedSource(source,state));
      const options={...current,focusQuestion:step.question};
      state.local=step.clarify ? [] : search(current.lookupQuery || current.query,{...options,liveResults:undefined}).hits;
    }
  }
  if(!state.step)return;
  if(mount.firstChild!==state.card.element)mount.replaceChildren(state.card.element);
  if(state.step.clarify)return;
  const ctx=current,question=state.step.question;
  if(!selected && state.phase==="idle" && navigator.onLine!==false && location.protocol!=="file:"){
    state.phase="loading";
    const controller=new AbortController();
    state.controller=controller;
    const timer=setTimeout(()=>controller.abort(),30000);
    const add=rows=>{
      if(nextState!==state || controller.signal.aborted)return;
      const merged=new Map([...state.rows,...rows].map(row=>[row.url,row]));
      state.rows=Array.from(merged.values());
      renderNext();
    };
    const subject=ctx.lookupQuery || ctx.query;
    const tasks=[findZhihuPages(subject,{refinement:ctx.refinement,feedback:ctx.feedback,focusQuestion:question,
      signal:controller.signal,onResults:add}).then(add)];
    if(config.searchConfigured)tasks.push(fetchSources(subject,controller.signal,question).then(data=>{
      if(nextState!==state || controller.signal.aborted)return;
      state.official=search(subject,{...ctx,focusQuestion:question,liveResults:data.items}).hits;
      renderNext();
    }));
    Promise.allSettled(tasks).finally(()=>{
      clearTimeout(timer);
      if(nextState===state){state.phase="done";renderNext();}
    });
  }
  const best=bestFocusedSource(question,[...state.local,...ctx.result.hits,...(state.official || []),...state.rows,...webState.items],ctx);
  state.card.update(best,selected ? webState.phase==="loading" : state.phase==="loading");
}
function practiceFocusedSource(source,state){
  if(!source || nextState!==state)return;
  const url=source.evidenceUrl || source.url;
  const hit=current.result.hits.find(item=>(item.evidenceUrl || item.url)===url) ||
    {...source,id:source.id || "public:"+url,url,evidenceUrl:url,answerKind:"snippet",answerText:source.excerpt || ""};
  if(!hit.id || !safeZhihuUrl(url))return;
  const subject=current.lookupQuery || current.query;
  const selected=search(subject,{...current,selectedId:hit.id});
  const experiment=selected.hits.some(item=>item.id===hit.id) ? selected.experiment : {
    title:"用自己的例子验证这条方案",steps:[
      "打开《"+hit.title+"》，找到能用于“"+state.step.question+"”的一条具体做法，记下它的适用条件。",
      "选一个符合条件的例子试一次，记录你原先预期的结果和实际观察到的结果。"
    ],measure:"留下一条原文依据和一次实际观察，作为下一次反馈。",sourceIds:[hit.id]
  };
  current.selectedId=hit.id;
  current.result={...current.result,hits:[hit,...current.result.hits.filter(item=>item.id!==hit.id)],experiment};
  historyStore.put(withSnapshot(historyStore.get(current.nodeId),current));
  drawResults();drawTree();
  document.querySelector(".experiment h3")?.focus();
}
function present(context) {
  current = context;
  const subject = context.lookupQuery || context.query;
  const plan = keywordPlan(subject,{...context,focusQuestion:retrievalFocus(context)});
  const language=preferredSourceLanguage(subject,context);
  const record = historyStore.get(context.nodeId)?.webReading;
  const requestKey=readingKey(context);
  const saved = record?.edition===webSearchEdition && record.requestKey===requestKey && Array.isArray(record.items)
    ? record.items.filter(row=>row && typeof row.url === "string" && typeof row.title === "string" && matchesSourceLanguage(row,language) &&
      (!plan.subjectPhrase || [row.title,row.excerpt].some(text=>text?.includes(plan.subjectPhrase)))) : [];
  const direct = context.result.hits.some(hit => hit.matchKind !== "adjacent" &&
    (hit.answerKind === "answer" || (hit.excerpt && pageKind({url:hit.evidenceUrl || hit.url}) === "answer")));
  const sufficient = direct && (context.result.mode === "exact" || context.result.source === "live");
  const cached = !record?.partial && saved.length && (saved.some(row =>
    pageKind(row) === "answer" && row.matchKind !== "related" && row.excerpt) ||
    Date.now() - Date.parse(record.date) < 24*60*60*1000);
  const needsSearch = (!sufficient || Boolean(context.focusQuestion)) && !cached;
  webState = {nodeId:context.nodeId,requestKey,plan,language,direct,phase:"idle",items:saved,attempt:"",
    related: direct ? [] : relatedAnswers(subject,plan.keywords,context)};
  clearBranch();
  byId("query").value = context.query;
  byId("search-form").removeAttribute("aria-busy");
  byId("search-submit").textContent = "重新检索";
  document.body.classList.add("has-results");
  byId("results").hidden = false;
  drawResults();
  drawTree();
  if (view === "search") byId("result-title").focus();
  if (needsSearch) searchPublic();
  if (config.searchConfigured && historyStore.get(context.nodeId)?.officialPending===requestKey)
    supplementOfficial(context);
}

function updateWebPanel() {
  const old = byId("public-zhihu");
  if (!old || !current || webState?.nodeId !== current.nodeId) return;
  const used = new Set([...webState.items.map(row=>sourceIdentity(row.url)),...current.result.hits.map(hit=>sourceIdentity(hit.evidenceUrl || hit.url))]);
  old.replaceWith(webReading({...webState,query:current.lookupQuery || current.query,related:webState.related.filter(row=>!used.has(sourceIdentity(row.url))),
    keywords:webState.plan.queries[0] || current.query,retry:searchPublic}));
  const more = document.querySelector(".search-beyond .extra-web-search");
  if (more) more.disabled = webState.phase === "loading";
  renderNext();
}

async function searchPublic() {
  const state=webState;
  if (!state || state.phase === "loading" || state.nodeId !== current?.nodeId) return;
  if (navigator.onLine === false) {
    state.phase="offline"; updateWebPanel(); return;
  }
  const controller=new AbortController();
  webRequest?.abort();
  webRequest=controller;
  const sequence=generation;
  const {lookupQuery,query,refinement,feedback,focusQuestion}=current;
  const fastStart=!state.direct && !state.related.length && !current.result.hits.length && !current.result.verifiedAnswer;
  const primaryFocus=retrievalFocus(current);
  const subject=lookupQuery || query;
  const accepted=rows=>rows.filter(row=>!matchesRejectedSource(row.url,feedback?.rejectedUrls));
  const relevant=()=>state===webState && sequence===generation && view==="search";
  state.phase="loading";
  state.attempt=state.plan.queries[0] || "";
  updateWebPanel();
  const timer=setTimeout(()=>controller.abort(),36000);
  let received=false;
  try {
    const lookup=focus=>findZhihuPages(subject,{signal:controller.signal,refinement,feedback,focusQuestion:focus,fastStart,
      onAttempt(term) {
        if (relevant()) {state.attempt=term; updateWebPanel();}
      },
      onResults(rows) {
        if (!relevant() || controller.signal.aborted || !rows?.length) return;
        const arrived=accepted(rows);
        if(!arrived.length)return;
        const links=new Set(arrived.map(row=>sourceIdentity(row.url)));
        state.items=[...arrived,...state.items.filter(row=>!links.has(sourceIdentity(row.url)))];
        received=true;
        // Keep the actual cards already displayed if the visitor leaves this
        // question before the slower request completes.
        const node=historyStore.get(state.nodeId);
        if(node)historyStore.put({...node,webReading:{date:new Date().toISOString(),edition:webSearchEdition,requestKey:state.requestKey,items:state.items,partial:true}});
        updateWebPanel();
      }
    });
    let retrieved=await lookup(primaryFocus);
    if(focusQuestion && !primaryFocus && !retrieved.some(row=>row.matchKind==="direct") && relevant() && !controller.signal.aborted){
      const extra=await lookup(focusQuestion).catch(()=>[]);
      const seen=new Set(retrieved.map(row=>row.url));
      retrieved=[...retrieved,...extra.filter(row=>!seen.has(row.url))];
    }
    if (!relevant() || controller.signal.aborted) return;
    const items=accepted(retrieved);
    state.phase=items.length ? "done" : "empty";
    if (items.length) {
      state.items=items;
      received=true;
    }
  } catch {
    if (relevant()) state.phase=navigator.onLine === false ? "offline" : "error";
  } finally {
    clearTimeout(timer);
    if (webRequest===controller) webRequest=null;
    if (relevant()) {
      if (controller.signal.aborted) state.phase="error";
      if (received) {
        const node=historyStore.get(state.nodeId);
        if (node) historyStore.put({...node,webReading:{date:new Date().toISOString(),edition:webSearchEdition,requestKey:state.requestKey,items:state.items,
          partial:state.phase==="error" || state.phase==="offline"}});
        drawTree();
      }
      updateWebPanel();
    }
  }
}
function reopenNode(id, message = "已打开当时保存的检索结果。") {
  let node=historyStore.get(id);
  if (!node) return;
  const saved = node.snapshot;
  if (saved.result.source!=="archive" && saved.result.edition!==SEARCH_EDITION) {
    const context=buildRefinement("",node,historyStore.get);
    const next={...saved,...context,query:node.query};
    const ranked=rankedSnapshot(next.lookupQuery,next),result=ranked.result;
    const selectedId=result.hits.find(hit=>hit.id===saved.selectedId)?.id || result.hits[0]?.id || null;
    const record=node.webReading;
    const language=preferredSourceLanguage(next.lookupQuery,next);
    const retained=record?.edition===7 && record.requestKey===readingKey(next) && Array.isArray(record.items)
      ? record.items.filter(row=>row && matchesSourceLanguage(row,language)) : [];
    node=historyStore.put({...withSnapshot(node,{...next,...ranked,selectedId}),webReading:{
      date:record?.date,edition:webSearchEdition,requestKey:readingKey(next),items:retained
    }});
    message="已按完整问题重新筛选这个足迹的来源。";
  }
  generation++;
  clearNext();
  activeRequest?.abort();
  webRequest?.abort();
  mapSelection=node.id;
  showView("search");
  present({...node.snapshot,query:node.query,nodeId:node.id});
  notify(message);
}
function showView(nextView) {
  view = nextView;
  document.body.dataset.workspace = view;
  byId("page-title").textContent = view === "search" ? "问径搜索" : "问径图";
  byId("workspace-description").textContent = view === "search" ? "用自己的话提问，找回知乎上的回答。" : "沿一个问题出发，回看它长出的追问与行动。";
  const isSearch = view !== "journal";
  byId("search-view").hidden = !isSearch;
  byId("journal-view").hidden = isSearch;
  for (const name of ["map","search","journal"]) {
    const nav = byId("nav-" + name);
    nav.classList.toggle("active", view === name);
    if (view === name) nav.setAttribute("aria-current", "page");
    else nav.removeAttribute("aria-current");
  }
  if (!isSearch) { drawJournal(); byId("journal-title").focus({preventScroll:true}); }
}
function resetHome(focus = true) {
  generation++;
  clearNext();
  activeRequest?.abort();
  webRequest?.abort();
  webState=null;
  current = null;
  clearBranch();
  showView("search");
  document.body.classList.remove("has-results");
  byId("results").hidden = true;
  byId("query").value = "";
  byId("search-submit").textContent = "搜知乎回答";
  byId("search-form").removeAttribute("aria-busy");
  notify("");
  if (focus) byId("query").focus();
}
byId("nav-journal").addEventListener("click", () => {
  clearNext();
  generation++; activeRequest?.abort(); webRequest?.abort();
  byId("search-form").removeAttribute("aria-busy");
  showView("journal");
});
byId("nav-search").addEventListener("click", () => resetHome());
byId("nav-map").addEventListener("click", goMap);
byId("branch-cancel").addEventListener("click", () => {
  clearBranch(); byId("search-submit").textContent="搜知乎回答"; byId("query").focus();
});
document.querySelector(".brand").addEventListener("click", event => { event.preventDefault(); goMap(); });
byId("search-form").addEventListener("submit", event => {
  event.preventDefault();
  const value = byId("query").value.trim();
  if (!value) { byId("query").setCustomValidity("请先输入问题或记忆线索"); byId("query").reportValidity(); return; }
  if(!branchParent && (current?.refinement?.turns?.length || current?.focusQuestion) && value===current.query){
    const node=historyStore.get(current.nodeId);
    if(node){run(value,{parentId:node.parentId,updateId:node.id,feedback:current.feedback});return;}
  }
  run(value, {parentId:branchParent});
});
byId("query").addEventListener("input", () => byId("query").setCustomValidity(""));
byId("query").addEventListener("focus",()=>{
  if(location.protocol!=="https:" && location.protocol!=="http:")return;
  const link=document.createElement("link");
  link.rel="preconnect";link.href="https://mcp.exa.ai";link.crossOrigin="anonymous";
  document.head.append(link);
},{once:true});

function showProfiles(){
  const profile=profiles.current, list=byId("profile-list");
  byId("profile-current").textContent=profile.name;
  byId("profile-toggle").setAttribute("aria-label","切换个人档案，当前为"+profile.name);
  byId("profile-description").textContent=profile.account ? "当前使用已登录的知乎档案。退出后，下一位访客从空白问径开始。" :
    profiles.memoryOnly ? "本次访问独立记录足迹，记录暂存在当前页面。" :
    ownsPageEntry() ? "刷新可继续本次访问。重新打开链接会从零开始。想在这个浏览器找回自己的足迹，可以先保存续访码。" :
    "本次访问独立记录足迹。请保存续访码，方便在这个浏览器再次找回。";
  byId("new-visitor").hidden=profile.account;
  byId("visit-tools").hidden=profile.account || !profiles.visitCode;
  byId("visit-code").value=byId("save-visit").open ? profiles.visitCode : "";
  list.replaceChildren();
  for(const p of profile.account?[profile]:profiles.locals()){
    const item=button(p.name,"profile-option",()=>{
      if(p.id!==profiles.current.id && profiles.selectLocal(p.id))loadProfile();
      byId("profile-dialog").close();
    });
    item.setAttribute("aria-current",String(p.id===profile.id));
    if(p.id===profile.id)item.append(el("span","","当前"));
    list.append(item);
  }
  byId("profile-form").hidden=profile.account;
}
function loadProfile(){
  closeActionEditor();
  markVisit();
  historyStore=openHistory(profiles.storage);
  pendingChecks.clear();
  mapSelection=historyStore.all().at(-1)?.id || null;
  resetHome(false);
  byId("records").replaceChildren();
  byId("results").replaceChildren();
  byId("profile-name").value="";
  byId("profile-error").textContent="";
  byId("restore-code").value="";
  byId("restore-error").textContent="";
  byId("copy-status").textContent="";
  byId("save-visit").open=false;
  byId("restore-visit").open=false;
  byId("query").setCustomValidity("");
  if(byId("profile-dialog").open)byId("profile-dialog").close();
  showProfiles();showView("map");drawTree();
}
byId("profile-toggle").addEventListener("click",()=>{
  showProfiles();byId("profile-error").textContent="";byId("profile-dialog").showModal();
});
byId("profile-close").addEventListener("click",()=>byId("profile-dialog").close());
byId("save-visit").addEventListener("toggle",()=>{
  byId("visit-code").value=byId("save-visit").open ? profiles.visitCode : "";
});
byId("profile-dialog").addEventListener("close",()=>{
  byId("save-visit").open=false;
  byId("restore-visit").open=false;
  byId("visit-code").value="";
  byId("restore-code").value="";
  byId("restore-error").textContent="";
  byId("copy-status").textContent="";
});
byId("copy-visit-code").addEventListener("click",async()=>{
  const code=profiles.visitCode;
  if(!code)return;
  try{
    await navigator.clipboard.writeText(code);
    if(code===profiles.visitCode)byId("copy-status").textContent="续访码已复制。";
  }catch{
    if(code!==profiles.visitCode)return;
    byId("visit-code").select();
    byId("copy-status").textContent="续访码已选中，可以手动复制。";
  }
});
byId("new-visitor").addEventListener("click",()=>{
  if(!profiles.newVisit())return;
  loadProfile();notify("已为下一位访客打开空白问径。");
});
byId("restore-form").addEventListener("submit",event=>{
  event.preventDefault();
  if(!profiles.restoreVisit(byId("restore-code").value)){
    byId("restore-error").textContent="此浏览器中没有对应的档案，请核对续访码。";
    return;
  }
  loadProfile();notify("已找回自己的档案。");
});
byId("profile-form").addEventListener("submit",event=>{
  event.preventDefault();
  const name=byId("profile-name").value.trim();
  if(!name){byId("profile-error").textContent="请输入档案名称。";return;}
  try {
    if(!profiles.create(name)){byId("profile-error").textContent="已有这个名称的档案，可以直接选择，或换个名字。";return;}
    loadProfile();
  }catch{byId("profile-error").textContent="浏览器未能保存档案，请检查可用存储空间。";}
});

// The browser cookie identifies the server session. Only the history entry
// which completed that login may use its account workspace.
const loginReceipt=isReload && history.state?.wenjingLogin;
const savedBinding=isReload && history.state?.wenjingAccount;
let expectedAccount=loginReceipt || (savedBinding?.visitId===profiles.visitId && savedBinding.key) || null;
if(!/^[a-f0-9]{64}$/u.test(expectedAccount || ""))expectedAccount=null;
function rememberAccount(key){
  expectedAccount=key;
  try{
    const state={...history.state};
    delete state.wenjingLogin;
    if(key)state.wenjingAccount={visitId:profiles.visitId,key};
    else delete state.wenjingAccount;
    history.replaceState(state,"");
  }catch{}
}
if(history.state?.wenjingLogin || history.state?.wenjingAccount)rememberAccount(expectedAccount);
function leaveAccount(){
  if(!expectedAccount && !profiles.current.account)return;
  rememberAccount(null);
  if(profiles.current.account)profiles.setAccount(null);
  else profiles.newVisit();
  markVisit();
}
async function readConfig() {
  if (location.protocol === "file:") return;
  const seq=++configRequest;
  let oldKey;
  const previouslyConfigured=config.searchConfigured;
  try {
    const response = await fetch("/api/status", { signal: AbortSignal.timeout(3500),
      headers:{Accept:"application/json","X-Wenjing-Account":expectedAccount || "guest"},cache:"no-store" });
    if (!response.ok) throw new Error();
    const data = await response.json();
    if(seq!==configRequest)return;
    oldKey=profiles.current.key;
    const signedIn=Boolean(expectedAccount && data.signedIn===true && data.profileKey===expectedAccount);
    if(signedIn)profiles.setAccount(expectedAccount,data.displayName);
    else leaveAccount();
    config = { searchConfigured: data.searchConfigured === true, oauthConfigured: data.oauthConfigured === true };
    clearTimeout(sessionTimer);
    if(signedIn && Number.isFinite(data.sessionExpiresAt)){
      sessionTimer=setTimeout(checkAccount,Math.max(100,data.sessionExpiresAt-Date.now()+100));
    }
    byId("source-state").textContent = config.searchConfigured ? "知乎站内检索" : "知乎公开网页";
    if (config.searchConfigured) byId("search-disclosure").textContent="查询会发给知乎站内搜索；补查公开网页时，问径会把检索词发给 Exa。";
    document.querySelector(".connection").classList.toggle("is-live", config.searchConfigured);
    byId("auth-link").hidden = !config.oauthConfigured || signedIn;
    byId("sign-out").hidden = !signedIn;
    if(signedIn && !booted){try{local?.setItem(authSignal,String(Date.now()));}catch{}}
  } catch {
    if(seq!==configRequest)return;
    oldKey??=profiles.current.key;
    if(expectedAccount || profiles.current.account){
      leaveAccount();
      byId("sign-out").hidden=true;
      byId("auth-link").hidden=!config.oauthConfigured;
    }
  }
  if(booted && oldKey!==profiles.current.key)loadProfile();
  else if(booted && current && view==="search" && previouslyConfigured!==config.searchConfigured){
    const form=document.querySelector(".refine-form"), hadFocus=form?.contains(document.activeElement);
    drawResults(form);
    if(hadFocus)byId("refine-input")?.focus({preventScroll:true});
    if(config.searchConfigured && historyStore.get(current.nodeId)?.officialPending===readingKey(current))
      supplementOfficial(current);
  }
}
function checkAccount(){
  const request=readConfig();
  accountCheck=request;
  request.finally(()=>{if(accountCheck===request)accountCheck=null;});
  return request;
}
function openWorkspace(){
  booted=true;loadProfile();
  byId("home").inert=false;document.querySelector("nav").inert=false;byId("profile-toggle").disabled=false;
}
// A fresh guest has no account history to confirm. Private account visits
// still wait for the server identity check before exposing their workspace.
if(!expectedAccount && !profiles.current.account)openWorkspace();
else {byId("home").inert=true;document.querySelector("nav").inert=true;}
const ready = checkAccount().then(()=>{if(!booted)openWorkspace();});
byId("sign-out").addEventListener("click", async () => {
  const control = byId("sign-out");
  control.disabled = true;
  try {
    const response = await fetch("/auth/logout", {method:"POST",signal:AbortSignal.timeout(5000),
      headers:{"X-Wenjing-Account":expectedAccount || "guest"}});
    if(response.status===409){await checkAccount();return;}
    if (!response.ok) throw new Error();
    await checkAccount();
    try{local?.setItem(authSignal,String(Date.now()));}catch{}
  } catch {
    byId("source-state").textContent = "退出未成功，请重试";
  } finally { control.disabled = false; }
});


async function fetchSources(query,signal,focusQuestion) {
  const params=new URLSearchParams({q:query});
  if(focusQuestion)params.set("focus",focusQuestion);
  const response=await fetch("/api/search?"+params,{signal,headers:{Accept:"application/json"}});
  if (!response.ok) throw new Error("unavailable");
  const data=await response.json();
  if (!Array.isArray(data.items)) throw new Error("invalid");
  const items=data.items.filter(item => item && safeZhihuUrl(item.url) && typeof item.title === "string");
  return {items,trace:data.trace};
}

async function refreshSources(id) {
  const store=historyStore;
  const node=historyStore.get(id);
  if (!node || pendingChecks.has(node.id)) return;
  pendingChecks.add(node.id);
  const key=readingKey({...node.snapshot,query:node.query});
  let message;
  drawResults();
  try {
    const query=node.snapshot.lookupQuery || node.query;
    const scoped={...node.snapshot,focusQuestion:retrievalFocus(node.snapshot)};
    const data=await fetchSources(query,AbortSignal.timeout(32000),scoped.focusQuestion);
    const report=search(query,{...scoped,liveResults:data.items});
    const latest=store.get(node.id);
    if(store!==historyStore || !latest || readingKey({...latest.snapshot,query:latest.query})!==key)return;
    store.saveLiveCheck(node.id,report.hits);
    message=report.hits.length ? "已更新这个节点的知乎来源，原行动依据可在下方回看。" : "本次未查到匹配来源，原足迹与手记已保留。";
  } catch {message="知乎暂时无法刷新，请稍后重试。";}
  finally {if(store===historyStore)pendingChecks.delete(node.id);}
  if (store===historyStore && current?.nodeId === node.id && readingKey(current)===key && view === "search") {
    byId("official-source-check")?.replaceWith(liveCheckPanel(store.get(node.id)));
    notify(message);
  }
}

function liveCheckPanel(node) {
  const section=el("section","path-box");
  section.id="official-source-check";
  const header=el("div","section-head");
  header.append(el("h3","","在这个节点核对知乎新来源"));
  if (config.searchConfigured) {
    const pending=pendingChecks.has(node.id) || Boolean(node.officialPending && activeRequest && !activeRequest.signal.aborted);
    const refresh=button(pending ? "正在刷新…" : "刷新知乎来源","text-btn",()=>refreshSources(node.id));
    refresh.disabled=pending; header.append(refresh);
  }
  section.append(header);
  const check=node.liveCheck;
  if (!Array.isArray(check?.hits)) return section;
  const supported=search(node.snapshot.lookupQuery || node.query,{...node.snapshot,focusQuestion:retrievalFocus(node.snapshot),liveResults:check.hits}).hits;
  section.append(el("p","footnote","最近一次核对 · "+new Date(check.date).toLocaleString("zh-CN")));
  if (!supported.length) section.append(el("p","case-note","本次知乎检索没有匹配条目。"));
  for (const hit of supported) {
    const item=el("p","case-note"); item.append(externalLink(hit.title,hit.url));
    if (hit.excerpt) item.append(el("span",""," · "+hit.excerpt));
    section.append(item);
  }
  return section;
}

function rankTurn(subject,context,liveResults) {
  const primaryFocus=retrievalFocus(context);
  const options={...context,liveResults,focusQuestion:primaryFocus};
  let ranked=rankedSnapshot(subject,options);
  if(!ranked.result.hits.length && context.focusQuestion && !primaryFocus)
    ranked=rankedSnapshot(subject,{...options,focusQuestion:context.focusQuestion});
  return ranked;
}

async function supplementOfficial(context) {
  const store=historyStore, sequence=generation, key=readingKey(context);
  const controller=new AbortController(), initialSelection=current.selectedId;
  activeRequest?.abort();
  activeRequest=controller;
  const pending=store.get(context.nodeId);
  if(pending)byId("official-source-check")?.replaceWith(liveCheckPanel(pending));
  const relevant=()=>store===historyStore && generation===sequence && view==="search" &&
    current?.nodeId===context.nodeId && readingKey(current)===key;
  const timer=setTimeout(()=>controller.abort(),32000);
  let message;
  try {
    const subject=context.lookupQuery || context.query;
    const data=await fetchSources(subject,controller.signal,retrievalFocus(context));
    if(!relevant() || controller.signal.aborted)return;
    const ranked=rankTurn(subject,context,data.items);
    const official=ranked.result.source==="live" ? ranked.result.hits : [];
    let node=store.get(context.nodeId);
    if(!node || node.officialPending!==key)return;
    node=store.saveLiveCheck(node.id,official);
    const chosen=current.result.hits.find(hit=>hit.id===current.selectedId) || current.result.hits[0];
    const keepReading=chosen && (chosen.answerKind==="answer" || current.selectedId!==initialSelection ||
      node.actions.some(action=>action.sourceId===chosen.id));
    if(official.length && !keepReading) {
      const updated=withSnapshot(node,{...current,...ranked,selectedId:official[0].id,trace:data.trace});
      node=store.put({...updated,officialPending:null});
      current={...node.snapshot,query:node.query,nodeId:node.id};
      webState.direct=official.some(hit=>pageKind({url:hit.evidenceUrl || hit.url})==="answer" && Boolean(hit.excerpt));
      // The form can already contain the next condition while sources load.
      const form=document.querySelector(".refine-form");
      const hadFocus=form?.contains(document.activeElement);
      drawResults(form);
      if(hadFocus)byId("refine-input")?.focus({preventScroll:true});
    } else {
      store.put({...node,snapshot:{...node.snapshot,trace:data.trace || node.snapshot.trace},officialPending:null});
    }
    message=official.length ? "已补充核对知乎站内来源。" : "站内检索没有补充到符合条件的来源。";
  } catch {
    if(relevant())message="知乎站内检索暂时无法完成，可在当前问题下重新核对。";
  } finally {
    clearTimeout(timer);
    if(activeRequest===controller)activeRequest=null;
    if(relevant()){
      const node=store.get(context.nodeId);
      if(node)byId("official-source-check")?.replaceWith(liveCheckPanel(node));
      if(message)notify(message);
    }
  }
}

async function run(raw, {feedback, parentId=null, updateId=null, countRevisit=true, turnKind, focusQuestion, seedPages=[]} = {}) {
  if(!booted)await ready;
  else if(accountCheck && (expectedAccount || profiles.current.account)){
    const requestedFrom=historyStore;await accountCheck;
    if(requestedFrom!==historyStore)return;
  }
  const query = String(raw || "").trim().slice(0,300);
  if (!query) return;
  ++generation;
  const parent = historyStore.get(parentId);
  const updating=updateId && historyStore.get(updateId);
  turnKind??=updating?.snapshot.turnKind || (parent ? "refine" : "search");
  focusQuestion??=updating?.snapshot.focusQuestion || parent?.snapshot.focusQuestion;
  const clues=feedback?.kind==="personal" && turnKind==="feedback"
    ? [feedback.priorAction,feedback.note] : query;
  const {lookupQuery,refinement}=buildRefinement(updating || turnKind==="next" ? "" : clues,updating || parent,historyStore.get);
  const previous=updating || historyStore.match({query,lookupQuery,refinement,focusQuestion,parentId:parent?.id});
  if(feedback===undefined)feedback=parent?.snapshot.feedback || previous?.snapshot.feedback || null;
  const revisitMessage="问径图中已有这个问题，已回到原足迹，保留上次的行动与进展。";
  if (previous && !updateId && JSON.stringify(feedback)===JSON.stringify(previous.snapshot.feedback || null)) {
    if (countRevisit) historyStore.recordSearch(previous.id);
    reopenNode(previous.id,revisitMessage);
    return;
  }
  clearBranch();
  clearNext();
  activeRequest?.abort();
  webRequest?.abort();
  webState=null;
  current=null;
  showView("search");
  byId("query").value = query;
  byId("query").setCustomValidity("");
  byId("search-submit").textContent = "检索中…";
  byId("search-form").setAttribute("aria-busy", "true");
  byId("results").hidden = true;
  notify("正在梳理检索线索…");
  const scope={query,lookupQuery,refinement,feedback,focusQuestion,turnKind};
  const context={...scope,...rankTurn(lookupQuery,scope)};
  const candidate=previous ? withSnapshot(historyStore.get(previous.id) || previous,context) : newSearchNode(context,parent?.id);
  candidate.officialPending=(config.searchConfigured || accountCheck) ? readingKey(context) : null;
  if(seedPages.length)candidate.webReading={date:new Date().toISOString(),edition:webSearchEdition,requestKey:readingKey(context),items:seedPages};
  const node=historyStore.put(candidate);
  if ((previous || node.id !== candidate.id) && countRevisit) historyStore.recordSearch(node.id);
  mapSelection=node.id;
  present({...node.snapshot,query:node.query,nodeId:node.id});
  notify(node.id !== candidate.id ? revisitMessage : "本次搜索已记入问径图。");
}

function drawResults(existingRefinementForm) {
  const {result, query, trace} = current;
  const root = byId("results");
  root.replaceChildren();
  const head = el("div", "section-head result-tools");
  const stored=historyStore.get(current.nodeId);
  const chosen = result.hits.find(hit => hit.id === current.selectedId) || result.hits[0];
  const title = el("h2", "result-title", "知乎回答");
  title.id = "result-title"; title.tabIndex = -1;
  const actions=el("div","actions");
  const recordButton=button("记录我的行动","primary",() => openActionEditor(stored.id));
  recordButton.id="record-personal-action";
  recordButton.setAttribute("aria-haspopup","dialog");
  actions.append(recordButton,button("沿此追问","text-btn",() => beginBranch(current.nodeId)),button("回到问径图","text-btn",goMap));
  head.append(title,actions);
  root.append(head);
  const personal=stored.actions.filter(record=>record.kind==="personal").sort((a,b)=>b.date.localeCompare(a.date));
  if(personal.length){
    const latest=personal[0];
    const receipt=el("div","personal-receipt");
    receipt.append(el("b","","我的行动 · "+personal.length+" 条"),el("span","",latest.experiment),
      button("查看手记","text-btn",()=>{
        byId("nav-journal").click();
        byId("record-"+latest.id)?.focus();
      }));
    root.append(receipt);
  }
  const keywords=webState?.plan.keywords || [];
  if (keywords.length) {
    const chips=el("p","search-keywords");
    chips.append(el("span","","检索关键词"));
    for (const term of keywords) chips.append(el("strong","",term));
    root.append(chips);
  }
  if (current.refinement?.turns?.length || current.focusQuestion) {
    const scope=el("dl","search-context");
    scope.append(el("dt","","原问题"),el("dd","",current.refinement.rootQuestion));
    for(const [i,turn] of current.refinement.turns.entries())scope.append(el("dt","",i===0?"补充条件":"继续补充"),el("dd","",turn));
    if(current.focusQuestion && current.turnKind!=="next")scope.append(el("dt","","沿着这一问"),el("dd","",current.focusQuestion));
    root.append(scope);
  }
  if (result.feedbackNote) root.append(el("p", "result-note", result.feedbackNote));
  const nextSlot=el("div");
  nextSlot.id="next-slot";
  root.append(nextSlot);
  root.append(existingRefinementForm || refinementForm(clue=>run(clue,{parentId:current.nodeId})));
  const webSlot=el("section");
  webSlot.id="public-zhihu";
  if (!webState?.direct) root.append(webSlot);
  if (chosen) {
    const grid = el("div","reading-grid");
    grid.append(communityReading(result,chosen,id=>{
      const savedHit = result.hits.find(hit => hit.id === id);
      let report = search(current.lookupQuery || query,{...current,selectedId:id});
      if (!report.hits.some(hit => hit.id === id)) {
        const byTitle = search(savedHit.title,{liveResults:current.liveResults,selectedId:id});
        if (!byTitle.hits.some(hit => hit.id === id)) {
          notify("旧记录中的这个来源目前只保留了原文链接。");
          return;
        }
        report = {...result,experiment:byTitle.experiment};
      }
      current.selectedId = id;
      current.result = report;
      historyStore.put(withSnapshot(historyStore.get(current.nodeId),current));
      drawTree(); drawResults();
      const heading = document.querySelector(".reading-grid .read-heading");
      heading?.focus();
      notify("已切换阅读来源和对应行动。");
    }));
    if (result.experiment) grid.append(actionCard(chosen));
    root.append(grid);
  }
  if (webState?.direct) root.append(webSlot);
  updateWebPanel();
  if (result.verifiedAnswer) root.append(officialReading(result.verifiedAnswer,
    followup => run(followup,{parentId:current.nodeId})));
  const subject = current.lookupQuery || query;
  root.append(searchBeyond(subject, {
    allowReference:!result.verifiedAnswer && (!chosen || chosen.answerKind === "question"),
    keywords:webState?.plan.queries[0] || subject,retry:searchPublic,
    loading:webState?.phase==="loading",showWebSearch:true
  }));
  if (stored && (config.searchConfigured || stored.liveCheck)) root.append(liveCheckPanel(stored));
  if (chosen && result.paths?.length) {
    const routes = el("details", "path-box read-routes");
    routes.append(el("summary", "", "换个角度找"));
    const group = el("div", "paths");
    for (const path of result.paths) {
      const action = button("", "path", () => run(path.query, {parentId:current.nodeId}));
      action.append(el("strong", "", path.label + " · " + path.query),el("span", "", path.why));
      group.append(action);
    }
    routes.append(group); root.append(routes);
  }
  if (trace?.queries?.length && Array.isArray(trace.queries)) {
    const detail = el("details", "trace");
    detail.append(el("summary", "", "查看本次实时检索步骤"));
    const list = el("ol");
    for (const item of trace.queries) {
      const text = typeof item === "string" ? item : item?.query;
      if (text) list.append(el("li", "", text));
    }
    detail.append(list); root.append(detail);
  }
}

function openActionEditor(nodeId) {
  const node=historyStore.get(nodeId);
  if(!node)return;
  closeActionEditor();
  const id=globalThis.crypto?.randomUUID?.() || Date.now().toString(36)+Math.random().toString(36).slice(2);
  actionDraft={store:historyStore,nodeId,id};
  byId("action-question").textContent=node.query;
  byId("action-dialog").showModal();
  byId("action-text").focus();
}

function closeActionEditor(){
  actionDraft=null;
  if(byId("action-dialog").open)byId("action-dialog").close();
  byId("action-form").reset();
  byId("action-text").setCustomValidity("");
  byId("action-question").textContent="";
}
byId("action-close").addEventListener("click",closeActionEditor);
byId("action-dialog").addEventListener("cancel",event=>{event.preventDefault();closeActionEditor();});
byId("action-text").addEventListener("input",()=>byId("action-text").setCustomValidity(""));
byId("action-form").addEventListener("submit",event=>{
  event.preventDefault();
  if(actionDraft?.store!==historyStore)return;
  const node=historyStore.get(actionDraft.nodeId);
  if(!node){closeActionEditor();return;}
  const input=byId("action-text");
  const record=makePersonalAction(node,input.value,{
    id:actionDraft.id,note:byId("action-note").value.trim(),outcome:byId("action-outcome").value || undefined
  });
  if(!record){
    input.setCustomValidity("请写下你实际做过的事，最多 500 字。");input.reportValidity();return;
  }
  const shouldContinue=event.submitter?.value==="continue";
  historyStore.put(withAction(node,record));
  closeActionEditor();
  drawTree();
  if(shouldContinue){continueFromRecord({...record,nodeId:node.id});return;}
  if(current?.nodeId===node.id && view==="search"){
    drawResults();
    byId("record-personal-action")?.focus({preventScroll:true});
  }
  if(view==="map")document.querySelector(".wt-detail-actions .wt-primary")?.focus({preventScroll:true});
  notify("行动已记入这个问题，可在行动手记中回看。");
});

function actionCard(hit) {
  const experiment = current.result.experiment;
  const column = el("aside", "experiment");
  const top = el("div", "exp-head", "行 · 做一次验证");
  if (experiment.minutes) top.append(el("small", "", "约 " + experiment.minutes + " 分钟"));
  const heading = el("h3", "", experiment.title); heading.tabIndex = -1;
  column.append(top, heading);
  const steps = el("ol");
  for (const instruction of experiment.steps || []) steps.append(el("li", "", instruction));
  const measure = el("div", "measure");
  measure.append(el("b", "", "怎样知道有效"),el("span", "", experiment.measure));
  column.append(steps,measure, el("p", "footnote", "行动由问径生成。参考问题《" + hit.title + "》。"));
  const node = historyStore.get(current.nodeId);
  const saved = selectedAction(node);
  const record = saved && {...saved,nodeId:node.id};
  if (!record) {
    column.append(button("记入行动手记", "primary", () => {
      const id = globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2);
      const entry = {id, date:new Date().toISOString(), query:current.query,sourceId:hit.id, title:hit.title,url:hit.url,evidenceUrl:hit.evidenceUrl,experiment:experiment.title,minutes:experiment.minutes,steps:experiment.steps,measure:experiment.measure};
      historyStore.put(withAction(historyStore.get(current.nodeId),entry));
      drawTree(); drawResults();
      notify("已记入行动手记，节点进展已更新。");
      byId("outcome-first")?.focus({preventScroll:true});
    }));
  } else if (record.outcome) {
    column.append(el("p", "case-note", "上次验证结果 · " + outcomes[record.outcome]));
    if (record.note) column.append(el("p", "footnote", record.note));
    column.append(button("根据反馈再查", "primary", () => continueFromRecord(record)));
  } else column.append(feedbackForm(record));
  return column;
}
function feedbackForm(record) {
  const form = el("form", "feedback");
  const fields = el("fieldset");
  fields.append(el("legend","","做完后，你发现了什么？"));
  Object.entries(record.kind==="personal"?personalOutcomes:outcomes).forEach(([value, text], i) => {
    const lab = el("label");
    const radio = el("input"); radio.type = "radio"; radio.name = "outcome"; radio.value = value; radio.required = true;
    if (!i) radio.id = "outcome-first";
    lab.append(radio, el("span", "", text)); fields.append(lab);
  });
  const label = el("label", "", "观察记录（选填）"); label.htmlFor = "feedback-note";
  const note = el("textarea"); note.id = "feedback-note"; note.maxLength = record.kind==="personal"?500:200;
  note.value=record.note || ""; note.placeholder = "记下结果或遇到的具体困难";
  const submit = el("button", "primary", "保存反馈并继续找"); submit.type = "submit";
  form.append(fields,label,note,submit);
  form.addEventListener("submit", event => {
    event.preventDefault();
    const value = fields.querySelector("input:checked")?.value;
    if (!(value in outcomes)) return;
    const node=historyStore.get(record.nodeId);
    if (!node) return;
    const observation=note.value.trim();
    historyStore.put(completedAction(node,record.id,value,observation,""));
    drawTree();
    continueFromRecord({...record,outcome:value,note:observation});
  });
  return form;
}
function continueFromRecord(record) {
  const node=historyStore.get(record.nodeId);
  if(!node)return;
  const note=record.note?.trim() || "";
  const rejected=new Set(node.snapshot.feedback?.rejectedUrls || []);
  if(record.kind!=="personal" && record.outcome==="mismatch"){
    const original=node.snapshot.result.hits.find(hit=>hit.id===record.sourceId);
    const url=record.evidenceUrl || original?.evidenceUrl || record.url;
    if(url)rejected.add(url);
  }
  const feedback={outcome:record.outcome,note,...(record.kind==="personal" ? {kind:"personal"} : {sourceId:record.sourceId}),priorAction:record.experiment || "",
    originId:node.id,actionId:record.id,rejectedUrls:[...rejected]};
  if(note || record.kind==="personal")run(note || record.experiment,{parentId:node.id,feedback,turnKind:"feedback"});
  else run(node.query,{parentId:node.parentId,updateId:node.id,feedback,turnKind:"feedback",countRevisit:false});
}
function drawJournal() {
  const root = byId("records"); root.replaceChildren();
  const records=journalRecords();
  if (!records.length) {
    const empty = el("div", "empty");
    empty.append(el("h3","","手记还是空的"),el("p","case-note","搜索一个问题，点“记录我的行动”，写下你为这件事做过的第一步。"),button("去找一个问题","text-btn",() => {showView("search");byId("query").focus();}));
    root.append(empty); return;
  }
  root.append(el("p","footnote", historyStore.limited || profiles.memoryOnly ? "浏览器未能保存所有记录，请在当前页面继续。" : "手记保存在此浏览器的当前档案中。"));
  for (const record of records) {
    const article = el("article","record");
    article.id="record-"+record.id;
    article.tabIndex=-1;
    const personal=record.kind==="personal";
    const day = record.date ? new Date(record.date).toLocaleString("zh-CN",{year:"numeric",month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit"}) : "旧手记";
    const status=personal ? (personalOutcomes[record.outcome] || "已记录") : (outcomes[record.outcome] || "待验证");
    article.append(el("div","hit-meta",[personal?"我的行动":"验证方案",status,day].join(" · ")),
      el("h3","",record.experiment),el("p","footnote","所属问题 · " + record.query));
    if(!personal && record.title)article.append(externalLink(record.title,record.url));
    if(record.note)article.append(el("p","case-note","观察记录 · " + record.note));
    if(record.nextQueryKind==="recommended" && record.nextQuery)article.append(el("p","footnote","下一问 · " + record.nextQuery));
    const controls=el("div","actions");
    if (record.outcome) {
      controls.append(button("根据反馈再查","secondary",() => continueFromRecord(record)));
    } else {
      const detail = el("details","trace");
      detail.append(el("summary","",personal?"补记行动结果":"查看行动并记录反馈"));
      if(personal)controls.append(button("据此继续找","secondary",() => continueFromRecord(record)));
      else {
        const steps=el("ol");
        for(const item of record.steps || [])steps.append(el("li","",item));
        detail.append(steps);
        if(record.measure)detail.append(el("p","case-note",record.measure));
      }
      const form = feedbackForm(record);
      const note = form.querySelector("textarea"); note.id = "note-" + record.id;
      form.querySelector("label[for]").htmlFor = note.id;
      form.querySelector("#outcome-first")?.removeAttribute("id");
      detail.append(form); article.append(detail);
    }
    controls.append(button("在问径图查看","text-btn",() => {mapSelection=record.nodeId; goMap();}));
    article.append(controls);
    root.append(article);
  }
}

const linkedQuery = new URLSearchParams(location.search).get("q")?.trim();
if (linkedQuery && linkedQuery.length <= 300) {
  ready.then(()=>{byId("query").value=linkedQuery;});
}
window.addEventListener("storage", event => {
  if(local && event.storageArea && event.storageArea!==local)return;
  if(event.key===authSignal){if(config.oauthConfigured)checkAccount();return;}
  if(!booted)return;
  if(profiles.registryChanged(event.key)){showProfiles();return;}
  if(event.key===null){location.reload();return;}
  const change=profiles.storage.event(event);
  if (!change || !historyStore.sync(change)) return;
  drawTree();
  if (view === "journal") drawJournal();
  const node = current && historyStore.get(current.nodeId);
  if (node && view === "search" && !byId("results").hidden) {
    if (node.snapshot.result.edition===SEARCH_EDITION || node.snapshot.result.source==="archive")
      current = {...node.snapshot,query:node.query,nodeId:node.id};
    if (webState && node.webReading?.edition===webSearchEdition && node.webReading.requestKey===webState.requestKey && Array.isArray(node.webReading.items))
      webState.items=node.webReading.items.filter(row=>row && matchesSourceLanguage(row,webState.language));
    drawResults();
  }
});
window.addEventListener("focus",()=>{if(booted && config.oauthConfigured)checkAccount();});
function openLegacyMapLink() {
  if(location.hash!=="#example-tree")return;
  try{history.replaceState(history.state,"",location.href.split("#")[0]);}catch{}
  if(booted)goMap();
}
openLegacyMapLink();
window.addEventListener("hashchange",openLegacyMapLink);
window.addEventListener("pagehide",()=>{document.documentElement.dataset.visitSuspended="";});
window.addEventListener("pageshow",async event=>{
  if(event.persisted && !ownsPageEntry()){location.reload();return;}
  if(event.persisted && config.oauthConfigured)await checkAccount();
  delete document.documentElement.dataset.visitSuspended;
});
