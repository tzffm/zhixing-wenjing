// Keep the user's words separate from the shorter query sent to a search provider.
// The provider accepts up to 300 UTF-16 code units. The snapshot retains every turn.
const queryLimit=300;
const clean=value=>typeof value==='string'?value.trim():'';
const key=text=>text.normalize('NFKC').toLowerCase().replace(/\s+/gu,' ').replace(/[。！？?!]+$/u,'').trim();

function append(context,value) {
  const text=clean(value);
  if(!text)return;
  if(!context.rootQuestion){context.rootQuestion=text;return;}
  const id=key(text);
  if(id!==key(context.rootQuestion) && id!==key(context.turns.at(-1) || ''))context.turns.push(text);
}

function savedContext(node) {
  const saved=node?.snapshot?.refinement;
  if(!clean(saved?.rootQuestion) || !Array.isArray(saved.turns) || !saved.turns.every(t=>typeof t==='string'))return null;
  return {rootQuestion:saved.rootQuestion,turns:[...saved.turns]};
}

function priorContext(parent,getNode) {
  let current=parent,context;
  const pending=[],visited=new Set();
  while(current && !visited.has(current.id)){
    context=savedContext(current);
    if(context)break;
    visited.add(current.id);
    pending.push(current);
    current=current.parentId && getNode?.(current.parentId);
  }
  context??={rootQuestion:'',turns:[]};
  for(const node of pending.reverse()){
    const observation=node.snapshot?.feedback;
    // Older action feedback could store the software's suggested next search as
    // its leaf title. Use the actual observation and skip a blank feedback turn.
    let text=node.parentId && observation ? clean(observation.note) : clean(node.query);
    if(!context.rootQuestion){append(context,text || node.query);continue;}
    // Older clue forms submitted "previous title + new clue" as the leaf title.
    const prefix=clean(getNode?.(node.parentId)?.query).slice(0,198);
    if(prefix && text.startsWith(prefix+' '))text=text.slice(prefix.length).trim();
    append(context,text);
  }
  return context;
}

function shorten(text,limit) {
  if(text.length<=limit)return text;
  const head=Math.ceil((limit-1)/2),tail=limit-head-1;
  return text.slice(0,head).replace(/[\uD800-\uDBFF]$/u,'')+'…'+text.slice(-tail).replace(/^[\uDC00-\uDFFF]/u,'');
}

function searchable({rootQuestion,turns}) {
  const all=[rootQuestion,...turns];
  if(all.join('；').length<=queryLimit)return all.join('；');
  // For exceptionally long discussions retain the root and the most recent
  // clauses in the request. Always preserve the full ledger in the snapshot.
  const parts=[rootQuestion,...turns.slice(-(Math.floor(queryLimit/24)-1))];
  const lengths=parts.map(()=>0);
  let budget=queryLimit-parts.length+1;
  while(budget>0){
    for(let i=0;i<parts.length && budget>0;i++) {
      const share=(i===0 || i===parts.length-1)?2:1;
      const n=Math.min(parts[i].length-lengths[i],share,budget);
      lengths[i]+=n;budget-=n;
    }
    if(lengths.every((n,i)=>n===parts[i].length))break;
  }
  return parts.map((text,i)=>shorten(text,lengths[i])).join('；');
}

export function buildRefinement(input,parent=null,getNode=null) {
  const refinement=priorContext(parent,getNode);
  // A personal experiment can contribute two clues to the same follow-up.
  for(const clue of Array.isArray(input)?input:[input])append(refinement,clue);
  return {refinement,lookupQuery:searchable(refinement)};
}
