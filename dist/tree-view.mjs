import { tagFootprints } from './footprint-topics.mjs';
import { makeFootprintFinder } from './footprint-finder.mjs';
import { mapPositions, dragMap } from './tree-drag.mjs';
import { layoutLivingTree, paintLivingTree } from './living-tree.mjs';
import { mountOrbitTree } from './orbit-tree.mjs';
import { treeHabitName, treeTopicColor } from './tree-mesh.mjs';
import { openReadingFork } from './fork-view.mjs';

const treeStates = {
  searched: {label:'已检索', color:'#52766a'},
  empty: {label:'待补线索', color:'#756c60'},
  planned: {label:'待验证', color:'#a16d29'},
  recorded: {label:'已记录行动', color:'#487365'},
  helped: {label:'验证有效', color:'#3b7048'},
  stuck: {label:'遇到阻碍', color:'#a6543e'},
  mismatch: {label:'问题不符', color:'#756478'}
};


const mounts = new WeakMap();
const screens = new WeakMap();
const day = 86400000;
function sizeLeaves(rows,now) {
  const times=rows.map(row=>Date.parse(row.node.lastSearchedAt || row.node.date) || 0);
  const newest=[...new Set(times.filter(Boolean))].sort((a,b)=>b-a).slice(0,3);
  rows.forEach((row,i)=>{
    const age=Math.max(0,Math.floor((now-times[i])/day));
    const active=times[i] ? Math.exp(-age/9) : 0;
    const rank=newest.indexOf(times[i]);
    const count=Math.max(1,row.node.searchCount || 1);
    const frequency=Math.min(.34,Math.log2(count)*.083);
    row.leafSize=.88+frequency+active*(.06+([.18,.08,.03][rank] || 0));
  });
}
const dom = (tag, name, text) => {
  const element = document.createElement(tag);
  if (name) element.className = name;
  if (text !== undefined) element.textContent = text;
  return element;
};
const stateOf = node => node.actionKind==='personal' && node.status==='mismatch'
  ? {...treeStates.mismatch,label:'与预期不符'} : treeStates[node.status] || treeStates.searched;

function hierarchy(nodes) {
  const rows = new Map(nodes.map(node => [node.id,{node, children:[],depth:1,leaves:0}]));
  const roots = [];
  // Persisted records are chronological. Unknown or invalid ancestry becomes a new route.
  const seen = new Set();
  for (const node of nodes) {
    const row = rows.get(node.id);
    const parent = seen.has(node.parentId) ? rows.get(node.parentId) : null;
    if (parent) {
      row.parent = parent;
      parent.children.push(row);
      row.depth = parent.depth + 1;
    } else roots.push(row);
    seen.add(node.id);
  }
  const ordered = [...rows.values()];
  for (const row of ordered.slice().reverse()) row.leaves = row.children.reduce((sum,child)=>sum+child.leaves,0) || 1;
  // Place independently asked questions with the same primary tag beside each
  // other, in the order the topic first appeared. Follow-ups keep their real parent.
  const byTopic=new Map();
  for(const root of roots) {
    const topic=root.node.tags?.[0] || root;
    if (!byTopic.has(topic)) byTopic.set(topic,[]);
    byTopic.get(topic).push(root);
  }
  const topics=new Map();
  for(const row of ordered) {
    const name=row.parent?.topic || row.node.tags?.[0] || row.node.query;
    row.topic=name;
    if(!topics.has(name))topics.set(name,{name,firstId:row.node.id,count:0});
    topics.get(name).count++;
  }
  return {roots:[...byTopic.values()].flat(),rows:ordered,topics,maxDepth:Math.max(1,...ordered.map(row=>row.depth))};
}

function topicIndex(tree,seed,onLocate) {
  const index=dom('section','atlas-index');
  index.setAttribute('aria-label','主题索引');
  index.append(dom('h3','','主题索引'));
  const entries=dom('div','atlas-entries');
  const buttons=new Map();
  for(const {name,firstId,count} of tree.topics.values()) {
    const item=dom('button','atlas-entry');
    item.type='button';
    item.style.setProperty('--topic-ink',treeTopicColor(seed,name));
    item.setAttribute('aria-label','定位主题「'+name+'」，共 '+count+' 个问题');
    item.append(dom('span','atlas-entry-name',name),dom('span','atlas-entry-count',String(count)));
    item.addEventListener('click',()=>onLocate(firstId));
    entries.append(item);buttons.set(name,item);
  }
  index.append(entries);
  return {index,select(name){for(const [key,button] of buttons)button.setAttribute('aria-pressed',String(key===name));}};
}

function inspector(parent,node,rows,callbacks) {
  parent.replaceChildren();
  parent.setAttribute('aria-label','选中节点详情');
  const row=rows.find(item=>item.node.id===node.id);
  const state=stateOf(node);
  const category=dom('div','wt-detail-kicker');
  const status=dom('span','wt-state',state.label);
  status.style.setProperty('--leaf',state.color);
  category.append(dom('b','','节点详情'),status);
  parent.append(category,dom('h3','wt-question',node.query));
  const context=dom('p','wt-meta');
  const rel=row?.parent ? '第 '+(row.depth-1)+' 层追问' : '起点问题';
  const date=node.date && new Date(node.date);
  const when=date && !Number.isNaN(date.getTime())?date.toLocaleDateString('zh-CN',{month:'short',day:'numeric'}):'';
  context.textContent=[row?.topic,rel,when].filter(Boolean).join(' · ');
  parent.append(context);
  if (node.cause) {
    const cause = dom('section','wt-cause');
    cause.append(dom('h4','','这句追问是怎么来的？'));
    const trail = dom('dl');
    for (const [label,value] of [['原问题',node.cause.question],['做过的事',node.cause.action],['当时的观察',node.cause.note]]) {
      if (value) trail.append(dom('dt','',label),dom('dd','',value));
    }
    cause.append(trail);
    parent.append(cause);
  }
  const last=new Date(node.lastSearchedAt || node.date);
  const stamp=Number.isFinite(last.getTime()) ? last.toLocaleString('zh-CN',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}) : '';
  const activity=dom('p','wt-meta wt-activity','搜索 '+(node.searchCount || 1)+' 次'+(node.actionCount?' · '+node.actionCount+' 条手记':'')+(stamp ? ' · 最近搜索 '+stamp : ''));
  parent.append(activity);
  if(node.tags?.length) {
    const tags=dom('div','wt-detail-tags');
    for(const tag of node.tags) {
      const chip=dom('button','wt-tag','#'+tag);
      chip.type='button';chip.setAttribute('aria-label','查看标签「'+tag+'」的足迹');
      chip.addEventListener('click',()=>callbacks.onTag(tag));
      tags.append(chip);
    }
    parent.append(tags);
  }
  const list=dom('dl','wt-facts');
  const facts=node.actionCount
    ? [['最近行动',node.actionTitle],['行动反馈',node.note],['参考原题',node.sourceTitle]]
    : [['参考原题',node.sourceTitle],['建议行动',node.actionTitle]];
  for(const [label,value] of [...facts,['下一问',node.nextQuery]]){
    if(value)list.append(dom('dt','',label),dom('dd','',value));
  }
  if(list.children.length)parent.append(list);
  if(row && (row.parent || row.children.length)) {
    const links=dom('div','atlas-relations');
    const relations=row.parent?[['上一问',row.parent]]:[];
    for(const child of row.children)relations.push(['追问',child]);
    for(const [relation,other] of relations){
      const link=dom('button','atlas-relation');
      link.type='button';link.append(dom('span','',relation),dom('strong','',other.node.query));
      link.addEventListener('click',()=>{
        callbacks.onNavigate(other.node.id);
        const title=parent.querySelector('.wt-question');
        if(title){title.tabIndex=-1;title.focus({preventScroll:true});}
      });
      links.append(link);
    }
    parent.append(links);
  }
  const actions=dom('div','wt-detail-actions');
  function action(caption,handler,style){
    const button=dom('button',style,caption);button.type='button';button.addEventListener('click',handler);actions.append(button);
  }
  action('回看这次搜索',()=>callbacks.onReopen?.(node.id),'wt-primary');
  if(callbacks.onRecord)action('记录我的行动',()=>callbacks.onRecord(node.id),'wt-secondary');
  action('从这里追问',()=>callbacks.onBranch?.(node.id),'wt-secondary');
  parent.append(actions);
}

function forkButton() {
  const trigger = dom('button','fork-trigger','看一次追问怎样分叉');
  trigger.type = 'button';
  trigger.setAttribute('aria-haspopup','dialog');
  trigger.setAttribute('aria-controls','fork-dialog');
  trigger.addEventListener('click',openReadingFork);
  return trigger;
}

export function renderTree(container,options) {
  const key=options.profileKey || 'local';
  let screen=screens.get(container);
  if(!screen || screen.key!==key) {
    screen={key,mode:'orbit'};
    screens.set(container,screen);
  }
  const seed=key;
  const mode=options.nodes?.length?screen.mode:'empty';
  const mounted=mounts.get(container);
  const previous=mounted?.key===key ? mounted : null;
  const treeName=options.profileName && options.profileName!=='我的档案' ? options.profileName+'的树' : '我的问径树';
  if(mode==='empty') {
    if(previous?.mode==='empty' && previous.treeName===treeName)return;
    mounted?.stop?.();
    const shell=dom('div','wt-shell'),header=dom('div','wt-tools'),caption=dom('div','wt-caption');
    shell.dataset.empty='true';shell.dataset.view='empty';
    caption.append(dom('strong','',treeName),dom('span','wt-tally','0 个问题'));
    header.append(caption);
    const blank=dom('div','atlas-blank');
    blank.append(dom('h2','','还没有搜索足迹'),dom('p','','搜一个你想弄明白的问题，它会成为这张图上的第一个点。'));
    const start=dom('button','wt-primary','搜索第一个问题');start.type='button';
    start.addEventListener('click',()=>document.getElementById('query')?.focus());
    blank.append(start,forkButton());shell.append(header,blank);container.replaceChildren(shell);
    mounts.set(container,{key,mode,treeName});
    return;
  }
  const now=Date.now();
  const signature=JSON.stringify([Math.floor(now/day),options.profileName,options.nodes]);
  if(previous?.mode==='orbit' && mode==='orbit' && signature===previous.signature) {
    previous.sync(options);
    return;
  }
  const previousCamera=previous?.mode==='branches' ? previous.camera?.() : null;
  mounted?.stop?.();
  const data=tagFootprints(options.nodes);
  const tree=hierarchy(data);
  sizeLeaves(tree.rows,now);
  const positions=mapPositions(options.storage,key);
  const counts=new Map(data.map(node=>[node.id,node.searchCount || 1]));
  const sprouts=new Set(previous?.sprouts);
  if(previous) {
    for(const [id,count] of counts) {
      const old=previous.counts?.get(id) || 0;
      if(count>old)sprouts.add(id);
    }
  }
  let selected=tree.rows.find(row=>row.node.id===options.selectedId) || tree.rows.at(-1);
  const oldFocus=document.activeElement?.closest('.wt-node')?.dataset.nodeId;
  const shell=dom('div','wt-shell'), header=dom('div','wt-tools');
  shell.dataset.view=mode;shell.dataset.empty='false';
  const caption=dom('div','wt-caption');
  const symbol=dom('span','wt-symbol');symbol.setAttribute('aria-hidden','true');
  caption.append(symbol,dom('strong','',treeName),dom('span','wt-tally',treeHabitName(seed)+'树形 · '+data.length+' 个问题'));
  const picker=dom('select','wt-picker');picker.setAttribute('aria-label','按问题定位节点');
  for(const row of tree.rows){
    const option=dom('option','',(row.parent?'追问 · ':'')+row.node.query+' · '+stateOf(row.node).label);
    option.value=row.node.id;picker.append(option);
  }
  const pickerLabel=dom('label','wt-locate');
  pickerLabel.append(dom('span','', '定位问题'),picker);
  const switcher=dom('div','wt-view-switch');switcher.setAttribute('role','group');switcher.setAttribute('aria-label','选择问径树视图');
  for(const [value,label] of [['orbit','三维树'],['branches','平面图']]) {
    const button=dom('button','wt-view-choice',label);
    button.type='button';button.setAttribute('aria-pressed',String(mode===value));
    button.addEventListener('click',()=>{
      if(screen.mode===value)return;
      screen.mode=value;renderTree(container,options);
      container.querySelector('.wt-view-choice[aria-pressed="true"]')?.focus({preventScroll:true});
    });
    switcher.append(button);
  }
  const headerActions=dom('div','wt-header-actions');
  headerActions.append(forkButton(),switcher,pickerLabel);
  header.append(caption,headerActions);
  const body=dom('div','wt-body'), graphic=dom('div','wt-graphic');
  if(mode==='orbit') {
    const detail=dom('aside','wt-detail');body.append(graphic,detail);
    const finderState=previous?.finderState || {};
    const oldInput=container.querySelector('.ff-input');
    const caret=oldInput && document.activeElement===oldInput ? [oldInput.selectionStart,oldInput.selectionEnd] : null;
    let scene=null,matched=null;
    const finder=makeFootprintFinder({nodes:data,state:finderState,
      onLocate:id=>select(id,true,true),onHighlight:ids=>{matched=ids;scene?.highlight(ids);}
    });
    finder.element.classList.add('wt-finder-host');
    shell.append(header,finder.element);
    const directory=topicIndex(tree,seed,id=>select(id,true,true));
    body.append(directory.index);
    shell.append(body);
    container.replaceChildren(shell);
    const select=(id,notify=false,focus=false)=>{
      const row=tree.rows.find(r=>r.node.id===id);
      if(!row)return;
      selected=row;picker.value=id;
      directory.select(row.topic);
      inspector(detail,row.node,tree.rows,{...options,onTag:tag=>finder.searchTag(tag),onNavigate:next=>select(next,true,true)});
      scene?.select(id,focus);
      if(notify)options.onSelect?.(id);
    };
    scene=mountOrbitTree(graphic,{tree,seed,selectedId:selected.node.id,
      storage:options.storage,onSelect:id=>select(id,true)});
    scene.highlight(matched);
    select(selected.node.id);
    picker.addEventListener('change',()=>select(picker.value,true,true));
    mounts.set(container,{mode,key,signature,counts,sprouts,finderState,
      stop:()=>scene.destroy(), sync(next){
        options=next;
        if(next.selectedId && selected?.node.id!==next.selectedId)select(next.selectedId);
      }
    });
    if(caret && finder.input.isConnected){finder.input.focus({preventScroll:true});finder.input.setSelectionRange(...caret);}
    return;
  }
  const cv=dom('canvas','wt-ink');cv.setAttribute('aria-hidden','true');
  const viewport=dom('div','wt-scroll');
  viewport.tabIndex=0;
  viewport.setAttribute('role','group');viewport.setAttribute('aria-label','平面问径图，选择圆点查看问题与进展');
  const plane=dom('div','wt-plane');
  const detail=dom('aside','wt-detail');
  const buttons=new Map();
  const rowById=new Map(tree.rows.map(row=>[String(row.node.id),row]));
  for(const row of tree.rows){
    const {node}=row;
    const btn=dom('button','wt-node');btn.type='button';btn.dataset.nodeId=node.id;btn.dataset.id=node.id;
    btn.title=node.query+' · 搜索 '+(node.searchCount || 1)+' 次';
    btn.setAttribute('aria-label',node.query+'，'+stateOf(node).label+'，搜索 '+(node.searchCount || 1)+' 次');
    btn.dataset.searchCount=String(node.searchCount || 1);
    btn.style.setProperty('--leaf-scale',row.leafSize.toFixed(3));
    btn.setAttribute('aria-description','拖动以摆放，或按住 Shift 并按方向键微调。');
    btn.setAttribute('aria-keyshortcuts','Shift+ArrowLeft Shift+ArrowRight Shift+ArrowUp Shift+ArrowDown');
    btn.style.setProperty('--leaf',stateOf(node).color);
    btn.append(dom('strong','',node.query));
    const info=dom('span','wt-node-info');
    info.append(dom('span','wt-node-status',stateOf(node).label));
    if(node.tags?.length) info.append(dom('span','wt-node-topic','#'+node.tags[0]));
    btn.append(info);
    btn.addEventListener('click',()=>choose(row,true));
    plane.append(btn);buttons.set(node.id,btn);
  }
  const mapControls=dom('div','wt-map-controls');
  const tip=dom('span','wt-drag-tip','拖空白平移 · 拖节点摆放');
  const controls=dom('div','wt-view-tools');
  controls.setAttribute('role','group'); controls.setAttribute('aria-label','树的视角');
  const center=dom('button','wt-center','定位选中');
  center.type='button';
  center.addEventListener('click',()=>{
    if(!selected || !geo) return;
    const card=buttons.get(selected.node.id);
    viewport.scrollTo(selected.x-viewport.clientWidth/2,selected.y-7-card.offsetHeight/2-viewport.clientHeight/2);
    card.focus({preventScroll:true});draw();
  });
  controls.append(center);mapControls.append(tip,controls);
  viewport.append(plane);graphic.append(cv,viewport,mapControls);body.append(graphic,detail);
  const finderState=previous?.finderState || {};
  const oldFinder=container.querySelector('.wt-finder-host');
  const oldInput=oldFinder?.contains(document.activeElement) && document.activeElement.tagName==='INPUT' ? document.activeElement : null;
  const caret=oldInput ? [oldInput.selectionStart,oldInput.selectionEnd] : null;
  const finder=makeFootprintFinder({nodes:data,state:finderState,
    onLocate(id) {
      const row=tree.rows.find(item=>item.node.id===id);
      if(row) {
        choose(row,true);
        const nodeButton=buttons.get(id);
        nodeButton?.focus({preventScroll:true});
        nodeButton?.scrollIntoView({block:'nearest',inline:'nearest'});
      }
    },
    onHighlight(ids) {
      for(const [id,button] of buttons) {
        button.classList.toggle('wt-match',Boolean(ids?.has(id)));
        button.classList.toggle('wt-outside',Boolean(ids && !ids.has(id)));
      }
    }
  });
  finder.element.classList.add('wt-finder-host');
  const directory=topicIndex(tree,seed,id=>{
    const row=rowById.get(String(id));
    if(row)choose(row,true);
  });
  shell.append(header,finder.element);
  body.append(directory.index);shell.append(body);container.replaceChildren(shell);
  const ctx=cv.getContext('2d');
  let geo,width,height,frame;
  let observer,sproutObserver,stopDrag;
  const state={
    mode,key,counts,sprouts,finderState,
    camera:()=>geo && ({x:viewport.scrollLeft-geo.homeX,y:viewport.scrollTop-geo.homeY,id:selected?.node.id}),
    stop:()=>{stopDrag?.();observer?.disconnect();sproutObserver?.disconnect();cancelAnimationFrame(frame);window.removeEventListener('resize',size);}
  };
  mounts.set(container,state);
  function draw(){
    if(ctx && geo)paintLivingTree(ctx,tree,geo,selected,{width,height,left:viewport.scrollLeft,top:viewport.scrollTop});
  }
  function redraw(){cancelAnimationFrame(frame);frame=requestAnimationFrame(draw);}
  function reveal(){
    if(!geo || !selected)return;
    const padding=12;
    const button=buttons.get(selected.node.id);
    const xmin=selected.x-button.offsetWidth/2-padding,xmax=selected.x+button.offsetWidth/2+padding;
    const ymin=selected.y-button.offsetHeight-18,ymax=selected.y+25;
    if(xmin<viewport.scrollLeft)viewport.scrollLeft=xmin;
    else if(xmax>viewport.scrollLeft+width)viewport.scrollLeft=xmax-width;
    if(ymin<viewport.scrollTop)viewport.scrollTop=ymin;
    else if(ymax>viewport.scrollTop+height)viewport.scrollTop=ymax-height;
  }
  function placeLeaf(row) {
    const btn=buttons.get(row.node.id);
    btn.style.width=row.leafWidth+'px';btn.style.height=row.leafHeight+'px';
    btn.style.left=row.x+'px';btn.style.top=(row.y-7)+'px';
    btn.style.setProperty('--leaf-depth',row.depthFactor.toFixed(3));
    btn.style.setProperty('--leaf-order',String(2+Math.round(row.depthFactor*16)));
    btn.dataset.side=row.side<0?'left':'right';
  }
  function size(){
    const w=graphic.clientWidth,h=graphic.clientHeight;
    if(!w || !h || (width===w && height===h))return;
    const camera=state.camera() || previousCamera;
    width=w;height=h;
    const scale=Math.min(window.devicePixelRatio||1,2);
    cv.width=Math.round(w*scale);cv.height=Math.round(h*scale);
    ctx?.setTransform(scale,0,0,scale,0,0);
    geo=layoutLivingTree(tree,width,height,positions,0);
    const farX=tree.rows.reduce((far,row)=>Math.max(far,row.x+row.leafWidth/2+48),geo.width);
    const farY=tree.rows.reduce((far,row)=>Math.max(far,row.y+48),geo.height);
    plane.style.width=farX+'px';plane.style.height=farY+'px';
    for(const row of tree.rows)placeLeaf(row);
    viewport.scrollTo(geo.homeX+(camera?.x || 0),geo.homeY+(camera?.y || 0));
    if(!camera || camera.id!==selected?.node.id)reveal();
    draw();
  }
  function choose(row,notify,bringIntoView=true){
    selected=row;
    picker.value=row.node.id;
    for(const [id,btn] of buttons)btn.setAttribute('aria-pressed',String(id===row.node.id));
    directory.select(row.topic);
    inspector(detail,row.node,tree.rows,{...options,onTag:tag=>finder.searchTag(tag),onNavigate:id=>{
      const next=rowById.get(String(id));if(next)choose(next,true);
    }});
    if(bringIntoView)reveal();
    draw();
    if(notify)options.onSelect?.(row.node.id);
  }
  picker.addEventListener('change',()=>{const row=tree.rows.find(r=>String(r.node.id)===picker.value);if(row)choose(row,true);});
  viewport.addEventListener('scroll',redraw,{passive:true});
  stopDrag=dragMap(viewport,{
    nodeAt:id=>rowById.get(id),
    select:row=>{if(selected!==row)choose(row,true,false);},
    move(row,x,y){
      if(!geo)return;
      const btn=buttons.get(row.node.id);
      row.x=Math.max(row.leafWidth/2+8,x);row.y=Math.max(btn.offsetHeight+12,y);
      // Expand towards a moved node before setting its coordinates, including
      // room to keep scrolling past it on the next drag.
      if(row.x+row.leafWidth/2+24>plane.clientWidth)plane.style.width=Math.ceil(row.x+row.leafWidth/2+geo.homeX)+'px';
      if(row.y+24>plane.clientHeight)plane.style.height=Math.ceil(row.y+geo.homeY)+'px';
      btn.style.left=row.x+'px';btn.style.top=(row.y-7)+'px';
      draw();
    },
    save:row=>positions.write(row.node.id,row.x-row.baseX,row.y-row.baseY),
    reveal
  });
  choose(selected,false);size();
  if(sprouts.size && document.getElementById('nav-map')?.hasAttribute('aria-current') && typeof IntersectionObserver!=='undefined') {
    sproutObserver=new IntersectionObserver(entries=>{
      for(const entry of entries)if(entry.isIntersecting){
        entry.target.classList.add('wt-sprout');
        sprouts.delete(entry.target.dataset.nodeId);
        sproutObserver.unobserve(entry.target);
      }
    });
    for(const id of sprouts)if(buttons.has(id))sproutObserver.observe(buttons.get(id));
  }
  if(typeof ResizeObserver!=='undefined'){observer=new ResizeObserver(size);observer.observe(graphic);}
  else window.addEventListener('resize',size);
  if(oldFocus)buttons.get(oldFocus)?.focus({preventScroll:true});
  if(caret) {
    const input=finder.input;
    input?.focus({preventScroll:true});
    input?.setSelectionRange(...caret);
  }
}
