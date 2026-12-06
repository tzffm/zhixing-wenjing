import { sameQuestion, questionKeys } from "./question-match.mjs";
import { buildRefinement } from "./refinement.mjs";

// Each saved question owns its search snapshot and its action records. Separate
// keys let different tabs add branches without overwriting the whole forest.
const nodePrefix = "zhixing.path.v1.node:";
const redirectPrefix = "zhixing.path.v1.redirect:";
const activityPrefix = "zhixing.path.v1.activity:";
const personalPrefix = "zhixing.path.v1.personal:";
const oldJournal = "zhixing.journal.v1";
const outcomes = new Set(["helped","stuck","mismatch"]);
const isText = value => typeof value === "string" && Boolean(value.trim());
const makeId = () => globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2);
const isPersonal = action => action?.kind === "personal";
const actionTime = action => Date.parse(action.updatedAt || action.date) || 0;

export function makePersonalAction(node, text, {outcome, note = "", id = makeId(), date = new Date().toISOString()} = {}) {
  if (!isText(node?.id) || !isText(node.query) || !isText(text) || typeof note !== "string" ||
      !isText(id) || !isText(date) || !Number.isFinite(Date.parse(date))) return null;
  const experiment = text.trim(), observation = note.trim();
  if (experiment.length > 500 || observation.length > 500 || (outcome && !outcomes.has(outcome))) return null;
  return {kind:"personal", id, date, query:node.query, experiment, steps:[], note:observation,
    ...(outcome ? {outcome} : {})};
}

function usableAction(action) {
  return action && isText(action.id) && isText(action.query) &&
    typeof action.date === "string" && typeof action.experiment === "string" &&
    Array.isArray(action.steps) && action.steps.every(step => typeof step === "string") &&
    (!isPersonal(action) || (isText(action.experiment) && action.experiment.length <= 500 &&
      Number.isFinite(Date.parse(action.date)) &&
      (action.note == null || (typeof action.note === "string" && action.note.length <= 500)) &&
      (!action.outcome || outcomes.has(action.outcome))));
}

function usableNode(node) {
  const result = node?.snapshot?.result;
  return node && isText(node.id) && isText(node.query) && typeof node.date === "string" &&
    Array.isArray(node.actions) && node.actions.every(usableAction) &&
    Array.isArray(result?.hits) && result.hits.every(hit => hit && isText(hit.id) && isText(hit.title)) &&
    Array.isArray(result.paths) && result.paths.every(path => path && isText(path.query)) &&
    Array.isArray(result.experiment?.steps);
}

function takeSnapshot(context,previous={}) {
  const {result, feedback = null, trace = null, lookupQuery} = context;
  const selectedId = context.selectedId || result.hits[0]?.id || null;
  // The engine reads only title, link and a short excerpt when switching focus.
  const liveResults = context.liveResults?.map(row => ({
    title:String(row.title || "").slice(0,240), url:String(row.url || ""),
    excerpt:String(row.excerpt || "").slice(0,260), author:String(row.author || "").slice(0,100)
  }));
  const refinement=context.refinement || previous.refinement;
  const focusQuestion=context.focusQuestion ?? previous.focusQuestion;
  const turnKind=context.turnKind || previous.turnKind;
  return {result, feedback, trace, liveResults, selectedId, lookupQuery:lookupQuery || context.query,
    ...(focusQuestion ? {focusQuestion} : {}), ...(turnKind ? {turnKind} : {}),
    ...(refinement ? {refinement} : {})};
}

export function newSearchNode(context, parentId = null) {
  return {id:makeId(), parentId, query:context.query, date:new Date().toISOString(),
    snapshot:takeSnapshot(context), actions:[]};
}

export function withSnapshot(node, context) {
  return {...node, snapshot:takeSnapshot(context,node.snapshot)};
}

export function selectedAction(node) {
  return node?.actions.find(action => !isPersonal(action) && action.sourceId && action.sourceId === node.snapshot.selectedId) || null;
}

export function withAction(node, action) {
  if (!usableAction(action) || node.actions.some(other => other.id === action.id ||
      (!isPersonal(action) && !isPersonal(other) && action.sourceId && other.sourceId === action.sourceId))) return node;
  return {...node, actions:[action,...node.actions]};
}

export function completedAction(node, id, outcome, note, nextQuery) {
  const activity = node.actions.find(action => action.id === id);
  if (!activity || !outcomes.has(outcome)) return node;
  let snapshot = node.snapshot;
  if (isPersonal(activity) && (typeof note !== "string" || note.trim().length > 500)) return node;
  if (!isPersonal(activity) && snapshot.selectedId !== activity.sourceId && snapshot.result.hits.some(hit => hit.id === activity.sourceId)) {
    const experiment = {title:activity.experiment,minutes:activity.minutes,steps:activity.steps,
      measure:activity.measure,sourceIds:[activity.sourceId]};
    snapshot = {...snapshot,selectedId:activity.sourceId,result:{...snapshot.result,experiment}};
  }
  return {...node,snapshot,actions:node.actions.map(action => action.id === id ?
    {...action,outcome,note:isPersonal(action) ? note.trim() : note,nextQuery,updatedAt:new Date().toISOString()} : action)};
}

export function describeNode(node, getOrigin) {
  const {result,selectedId} = node.snapshot;
  const {feedback,turnKind} = node.snapshot;
  let cause;
  if (turnKind === "next" && feedback && (feedback.priorAction || feedback.note)) {
    const origin = typeof getOrigin === "function" && getOrigin(feedback.originId);
    cause = {question:origin?.query || node.snapshot.refinement?.rootQuestion || "",
      action:feedback.priorAction || "",note:feedback.note || ""};
  }
  const hit = result.hits.find(item => item.id === selectedId) || result.hits[0];
  const act = node.actions.reduce((latest, action) =>
    !latest || actionTime(action) > actionTime(latest) ? action : latest, null);
  const webSource = node.webReading?.items?.[0];
  const status = act ? (outcomes.has(act.outcome) ? act.outcome : isPersonal(act) ? "recorded" : "planned")
    : hit || result.verifiedAnswer || webSource ? "searched" : "empty";
  return {id:node.id, parentId:node.parentId, query:node.query, date:node.date, status,actionCount:node.actions.length,
    ...(isPersonal(act) ? {actionKind:"personal"} : {}), ...(cause ? {cause} : {}),
    searchCount:node.searchCount || 1, lastSearchedAt:node.lastSearchedAt || node.date,
    sourceTags:hit && hit.matchKind!=='adjacent' && Array.isArray(hit.tags) ? hit.tags : [],
    sourceTitle:(!isPersonal(act) && act?.title) || hit?.title || result.verifiedAnswer?.sources?.[0]?.label || webSource?.title || "", actionTitle:act?.experiment || (hit ? result.experiment.title : ""),
    note:act?.note || "", nextQuery:node.nextStep?.question || (act?.nextQueryKind==="recommended" ? act.nextQuery : "") || ""};
}

function importAction(record) {
  if (!record || isPersonal(record) || !isText(record.id) || !isText(record.query) || !isText(record.title)) return null;
  const sourceId = String(record.sourceId || record.id);
  const date = isText(record.date) && Number.isFinite(Date.parse(record.date)) ? record.date : "";
  const action = {...record,sourceId,date,experiment:String(record.experiment || "回看行动记录"),
    steps:Array.isArray(record.steps) ? record.steps.filter(step => typeof step === "string") : []};
  const hit = {id:sourceId,title:record.title,url:String(record.url || ""),sourceLabel:"从旧手记恢复",
    reason:"这是你保存行动时选中的原题。",tags:[]};
  const result = {query:record.query, source:"archive", mode:"related", focus:"回看当时保存的原题和行动。",
    hits:[hit],paths:[],experiment:{title:action.experiment,steps:action.steps,measure:action.measure || "",sourceIds:[sourceId]}};
  return {id:"journal-" + record.id, parentId:null,query:record.query,date,
    snapshot:{result, selectedId:sourceId,lookupQuery:record.query},actions:[action]};
}

const byAge = (a,b) => a.date.localeCompare(b.date);
const byIdentity = (a,b) => byAge(a,b) || a.id.localeCompare(b.id);

function mergeActions(first,second) {
  const actions = [...first];
  for (const added of second) {
    const index = actions.findIndex(known => known.id === added.id ||
      (!isPersonal(known) && !isPersonal(added) && known.sourceId && known.sourceId === added.sourceId && known.experiment === added.experiment &&
       (!known.outcome || !added.outcome || (known.outcome === added.outcome && known.note === added.note))));
    if (index < 0) actions.push(added);
    else {
      const current = actions[index];
      const hasNext = added.nextQuery && (!current.nextQuery ||
        (added.nextQueryKind === "recommended" && current.nextQueryKind !== "recommended"));
      if (isPersonal(current) && isPersonal(added)) {
        // A form retry with the same identity keeps the original creation
        // date. Only explicit feedback carries a modification timestamp.
        const currentEdit = Date.parse(current.updatedAt) || 0, addedEdit = Date.parse(added.updatedAt) || 0;
        if (addedEdit > currentEdit || (addedEdit === currentEdit &&
            (Date.parse(added.date) < Date.parse(current.date) ||
             (added.date === current.date && hasNext)))) actions[index] = added;
      } else if ((!current.outcome && added.outcome) || (current.id === added.id &&
          (actionTime(added) > actionTime(current) || (actionTime(added) === actionTime(current) && hasNext)))) {
        actions[index] = added;
      }
    }
  }
  return actions;
}

function mergeFootprints(first,duplicate) {
  const progress = node => node.actions.some(action => outcomes.has(action.outcome)) ? 2 : node.actions.length ? 1 : 0;
  const anchor = progress(duplicate) > progress(first) ? duplicate : first;
  const actions = mergeActions(anchor.actions, anchor === first ? duplicate.actions : first.actions);
  const hits = [...anchor.snapshot.result.hits];
  for (const node of [first,duplicate]) {
    for (const hit of node.snapshot.result.hits) if (!hits.some(known => known.id === hit.id)) hits.push(hit);
  }
  let snapshot = {...anchor.snapshot,result:{...anchor.snapshot.result,hits}};
  const suggested = actions.filter(action => !isPersonal(action) && action.sourceId);
  const observed = suggested.find(action => action.sourceId === snapshot.selectedId && action.outcome) ||
    suggested.find(action => action.outcome) || suggested.find(action => action.sourceId === snapshot.selectedId) || suggested[0];
  if (observed && hits.some(hit => hit.id === observed.sourceId)) {
    // Put the active observation first when more than one past experiment used this source.
    actions.splice(actions.indexOf(observed),1);
    actions.unshift(observed);
    snapshot = {...snapshot, selectedId:observed.sourceId, result:{...snapshot.result, experiment:{
      title:observed.experiment,steps:observed.steps,measure:observed.measure,minutes:observed.minutes,
      sourceIds:[observed.sourceId]}}};
  }
  const newerCheck = (duplicate.liveCheck?.date || "") > (first.liveCheck?.date || "");
  const newerPages = (duplicate.webReading?.date || "") > (first.webReading?.date || "");
  return {...first,snapshot,actions,...(newerCheck ? {liveCheck:duplicate.liveCheck} : {}),
    ...(newerPages ? {webReading:duplicate.webReading} : {})};
}

export function openHistory(storage) {
  const entries = new Map(), redirects = new Map();
  const buckets = new Map(), indexedKeys = new Map();
  // Each tab writes its own counter per question. A cached snapshot or another
  // tab can never roll back visits by overwriting a shared count.
  const writer = makeId(), activity = new Map();
  // A separate entry per personal action lets two tabs append to the same
  // question without depending on the order of their question snapshot writes.
  const personal = new Map();
  let totals = null;
  let limited = !storage;
  function resolve(id) {
    const seen = new Set();
    while (id && redirects.has(id) && !seen.has(id)) {
      seen.add(id); id = redirects.get(id);
    }
    return id || null;
  }
  function rememberActivity(key, record) {
    if (!record || !isText(record.nodeId) || !Number.isSafeInteger(record.count) ||
        record.count < 1 || typeof record.at !== "string") return;
    activity.set(key,record); totals=null;
  }
  function readActivity(key) {
    try {
      const record=JSON.parse(storage.getItem(key));
      if (record) rememberActivity(key,record);
    } catch { /* An invalid counter does not hide its question. */ }
  }
  function withActivity(node) {
    if (!node) return node;
    if (!totals) {
      totals=new Map();
      for (const record of activity.values()) {
        const id=resolve(record.nodeId);
        const total=totals.get(id) || {count:0,at:""};
        total.count+=record.count;
        if (Date.parse(record.at) > (Date.parse(total.at) || 0)) total.at=record.at;
        totals.set(id,total);
      }
    }
    const total=totals.get(node.id);
    return {...node,searchCount:1+(total?.count || 0),lastSearchedAt:
      total?.at && Date.parse(total.at) >= (Date.parse(node.date) || 0) ? total.at : node.date};
  }
  function input(node) {
    return {query:node.query,lookupQuery:node.snapshot?.lookupQuery ?? node.lookupQuery,
      refinement:node.snapshot?.refinement || node.refinement,
      focusQuestion:node.snapshot?.focusQuestion || node.focusQuestion,
      result:node.snapshot?.result || node.result,parentId:resolve(node.parentId)};
  }
  function scope(node) {
    const context=node.refinement;
    if(typeof context?.rootQuestion==='string' && Array.isArray(context.turns) && context.turns.every(isText))return context;
    const getNode=id=>entries.get(resolve(id));
    return buildRefinement(node.query,getNode(node.parentId),getNode).refinement;
  }
  function equivalent(left,right) {
    if(left.focusQuestion || right.focusQuestion){
      if(!sameQuestion(left.focusQuestion,right.focusQuestion))return false;
      if(!sameQuestion(scope(left).rootQuestion,scope(right).rootQuestion))return false;
    }
    if(!left.refinement && !right.refinement)return sameQuestion(left,right);
    const a=scope(left),b=scope(right);
    if(!a.turns.length && !b.turns.length)return sameQuestion(left,right);
    if(a.turns.length!==b.turns.length || !sameQuestion(a.rootQuestion,b.rootQuestion))return false;
    return a.turns.every((turn,i)=>sameQuestion(turn,b.turns[i]));
  }
  function indexNode(index,node,keys=questionKeys(input(node))) {
    for (const key of keys) {
      if (!index.has(key)) index.set(key,new Set());
      index.get(key).add(node.id);
    }
    return keys;
  }
  function updateIndex(node) {
    for (const key of indexedKeys.get(node.id) || []) {
      const ids = buckets.get(key);
      ids?.delete(node.id);
      if (!ids?.size) buckets.delete(key);
    }
    indexedKeys.set(node.id,indexNode(buckets,node));
  }
  function find(question, index = buckets, keys) {
    const candidate = input(question);
    const ids = new Set();
    for (const key of keys || questionKeys(candidate)) {
      for (const id of index.get(key) || []) ids.add(id);
    }
    let best=null;
    for (const id of ids) {
      const node=entries.get(id);
      if (node && (!best || byIdentity(node,best) < 0) && equivalent(input(node),candidate)) best=node;
    }
    return best;
  }
  function write(key,value) {
    if (!storage) return false;
    try {storage.setItem(key,value); return true;} catch {limited = true; return false;}
  }
  function readEntry(key) {
    try {
      const node = JSON.parse(storage.getItem(key));
      if (Array.isArray(node?.actions)) node.actions = node.actions.filter(action => !isPersonal(action) || usableAction(action));
      if (usableNode(node) && key === nodePrefix + node.id) {
        const known = entries.get(node.id);
        if (known) node.actions = mergeActions(node.actions,known.actions);
        entries.set(node.id,node);
      }
    } catch { /* A damaged entry does not block other questions. */ }
  }
  function readPersonal(key) {
    try {
      const record = JSON.parse(storage.getItem(key));
      if (!isText(record?.nodeId) || !isPersonal(record.action) || !usableAction(record.action) ||
          key !== personalPrefix + record.action.id) return;
      const node = entries.get(resolve(record.nodeId));
      if (!node) return;
      personal.set(key,JSON.stringify(record.action));
      entries.set(node.id,{...node,actions:mergeActions(node.actions,[record.action])});
    } catch { /* A damaged action does not hide the question or its other actions. */ }
  }
  // Compact old records in chronological order. A parent merge can make two
  // previously separate context-dependent children equivalent in the next pass.
  function compact() {
    totals=null;
    const changed = new Set(), removed = new Set();
    const oldParents = new Map([...entries.values()].map(n=>[n.id,n.parentId]));
    let merged;
    do {
      merged = false;
      const keep = new Map();
      for (const initial of [...entries.values()].sort(byIdentity)) {
        const node=entries.get(initial.id);
        if (!node) continue;
        const alias = redirects.get(node.id);
        const keys=questionKeys(input(node));
        const winner = (alias && entries.get(resolve(alias))) || find(node,keep,keys);
        if (!winner || winner.id === node.id) {indexNode(keep,node,keys); continue;}
        const current = entries.get(winner.id);
        if (!current) continue;
        const retained=mergeFootprints(current,node);
        entries.set(current.id,retained);
        indexNode(keep,retained);
        redirects.set(node.id,current.id);
        // Each original footprint already represented one search. A stable key
        // makes preserving that first search safe to retry after interrupted writes.
        const key=activityPrefix+"original:"+node.id;
        rememberActivity(key,{nodeId:node.id,count:1,at:node.date});
        entries.delete(node.id); removed.add(node.id); changed.add(current.id); merged = true;
      }
    } while (merged);
    // A merged parent and child may have the same canonical ID. Climb the old
    // branch to its nearest distinct ancestor rather than creating a self-link.
    for (const node of entries.values()) {
      let prior = node.parentId;
      const seen = new Set();
      while (prior && resolve(prior) === node.id && !seen.has(prior)) {
        seen.add(prior); prior = oldParents.get(prior);
      }
      const resolved=resolve(prior);
      const parent=resolved !== node.id && entries.has(resolved) ? resolved : null;
      if (parent !== node.parentId) {entries.set(node.id,{...node,parentId:parent}); changed.add(node.id);}
    }
    // Break each remaining cycle at its oldest member, leaving every outer
    // descendant attached to its branch.
    const finished = new Set();
    for (const node of entries.values()) {
      let ancestor=node.id;
      const path=[], positions=new Map();
      while (ancestor) {
        if (finished.has(ancestor)) break;
        if (positions.has(ancestor)) {
          const head=path.slice(positions.get(ancestor)).map(id=>entries.get(id)).sort(byIdentity)[0];
          entries.set(head.id,{...head,parentId:null}); changed.add(head.id); break;
        }
        positions.set(ancestor,path.length); path.push(ancestor);
        ancestor=entries.get(ancestor)?.parentId;
      }
      for (const id of path) finished.add(id);
    }
    buckets.clear(); indexedKeys.clear();
    for (const node of entries.values()) updateIndex(node);
    // Store retained observations and all repaired links before retiring an old key.
    let saved = true;
    for (const id of changed) {
      const node = entries.get(id);
      if (node && !write(nodePrefix+id,JSON.stringify(node))) saved = false;
    }
    if (!saved || !storage) return;
    for (const id of removed) {
      const key=activityPrefix+"original:"+id;
      if (!write(key,JSON.stringify(activity.get(key)))) continue;
      if (!write(redirectPrefix+id,resolve(id))) continue;
      try {storage.removeItem(nodePrefix+id);} catch {limited = true;}
    }
  }
  function refresh() {
    if (!storage) return;
    let discovered = false;
    const newActions = [];
    try {
      for (let i=0; i<storage.length; i++) {
        const key = storage.key(i);
        if (key?.startsWith(redirectPrefix)) {
          const id=key.slice(redirectPrefix.length), target=storage.getItem(key);
          if (target && target !== id && target !== redirects.get(id)) {
            redirects.set(id,target); discovered = true;
          }
        } else if (key?.startsWith(activityPrefix) && !activity.has(key)) {
          readActivity(key);
        } else if (key?.startsWith(personalPrefix) && !personal.has(key)) {
          newActions.push(key);
        } else if (key?.startsWith(nodePrefix) && !entries.has(key.slice(nodePrefix.length))) {
          readEntry(key); discovered = true;
        }
      }
    } catch {limited = true;}
    if (discovered) compact();
    for (const key of newActions) readPersonal(key);
  }
  refresh();
  if (storage) {
    try {
      const records = JSON.parse(storage.getItem(oldJournal) || "[]");
      if (Array.isArray(records)) for (const record of records) {
        const node=importAction(record);
        if (node && !entries.has(resolve(node.id))) {
          entries.set(node.id,node); write(nodePrefix+node.id,JSON.stringify(node));
        }
      }
    } catch {limited = true;}
    if ([...entries.keys()].some(id=>id.startsWith("journal-"))) compact();
  }
  return {
    get limited() {return limited;},
    get:id => withActivity(entries.get(resolve(id))),
    all:() => [...entries.values()].sort(byAge).map(withActivity),
    match(question) {refresh(); return withActivity(find(question));},
    recordSearch(id, at=new Date().toISOString()) {
      refresh();
      const node=entries.get(resolve(id));
      if (!node) return;
      const key=activityPrefix+writer+":"+node.id;
      const previous=activity.get(key);
      const record={nodeId:node.id,count:1+(previous?.count || 0),
        at:previous && Date.parse(previous.at)>Date.parse(at) ? previous.at : at};
      rememberActivity(key,record);
      write(key,JSON.stringify(record));
      return withActivity(node);
    },
    saveLiveCheck(id,items,date=new Date().toISOString()) {
      const node=entries.get(resolve(id));
      if (!node) return;
      const hits=items.slice(0,6).map(hit=>({title:hit.title,url:hit.url,excerpt:String(hit.excerpt || "").slice(0,200)}));
      return this.put({...node,liveCheck:{date,hits}});
    },
    put(node) {
      refresh();
      // Search activity is persisted independently of mutable results and actions.
      const {searchCount,lastSearchedAt,...snapshotNode}=node;
      node=snapshotNode;
      for (const action of node.actions.filter(isPersonal)) {
        const key = personalPrefix+action.id;
        if (personal.has(key) && personal.get(key) !== JSON.stringify(action)) readPersonal(key);
      }
      const known = entries.get(resolve(node.id));
      if (!known) {
        const existing = find(node);
        if (existing) {
          if (!node.actions.length) return withActivity(existing);
          node = {...existing,actions:mergeActions(node.actions,existing.actions)};
        }
      } else if (known.id !== node.id) {
        node = mergeFootprints(known,node);
      } else {
        node = {...node,actions:mergeActions(node.actions,known.actions)};
        if ((known.liveCheck?.date || "") > (node.liveCheck?.date || "")) node.liveCheck=known.liveCheck;
        if ((known.webReading?.date || "") > (node.webReading?.date || "")) node.webReading=known.webReading;
      }
      node = {...node,parentId:resolve(node.parentId)};
      entries.set(node.id,node);
      updateIndex(node);
      for (const action of node.actions.filter(isPersonal)) {
        const key = personalPrefix+action.id, value = JSON.stringify(action);
        if (value !== personal.get(key) && write(key,JSON.stringify({nodeId:node.id,action}))) {
          personal.set(key,value);
        }
      }
      write(nodePrefix+node.id,JSON.stringify(node));
      return withActivity(node);
    },
    sync(event) {
      if (event.key?.startsWith(personalPrefix)) {
        refresh();
        if (storage) readPersonal(event.key);
        return true;
      }
      if (event.key?.startsWith(activityPrefix)) {
        if (storage) readActivity(event.key);
        return true;
      }
      if (!event.key?.startsWith(nodePrefix) && !event.key?.startsWith(redirectPrefix)) return false;
      if (storage && event.key.startsWith(nodePrefix)) {
        if (storage.getItem(event.key)) readEntry(event.key);
        else entries.delete(event.key.slice(nodePrefix.length));
      }
      refresh();
      if (event.key.startsWith(nodePrefix) && event.newValue && !redirects.has(event.key.slice(nodePrefix.length))) compact();
      return true;
    }
  };
}
