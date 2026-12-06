import { findFootprints } from './footprint-topics.mjs';

const modeNames = {question:'按问题', tag:'按标签'};

function part(tag, cls, text) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text !== undefined) el.textContent = text;
  return el;
}

function button(cls, text, act) {
  const el = part('button',cls,text);
  el.type = 'button';
  el.addEventListener('click',act);
  return el;
}

function countTags(nodes) {
  const counts = new Map();
  for (const node of nodes) {
    for (const tag of new Set(node.tags || [])) counts.set(tag,(counts.get(tag) || 0) + 1);
  }
  return [...counts].sort(([a,ac],[b,bc]) => bc-ac || a.localeCompare(b,'zh-CN'));
}

export function makeFootprintFinder({nodes = [], state = {}, onLocate, onHighlight}) {
  state.mode = state.mode === 'tag' ? 'tag' : 'question';
  state.query = typeof state.query === 'string' ? state.query : '';
  const tags = countTags(nodes);
  const element = part('section','ff-finder');
  element.setAttribute('role','search');
  element.setAttribute('aria-label','搜索我的足迹');

  const row = part('div','ff-row');
  const field = part('label','ff-field');
  field.append(part('span','ff-label','搜索足迹'));
  const input = part('input','ff-input');
  input.type = 'search';
  input.autocomplete = 'off';
  input.maxLength = 300;
  input.value = state.query;
  input.disabled = !nodes.length;
  const box = part('span','ff-input-box');
  box.append(input);
  field.append(box);
  const modes = part('div','ff-modes');
  modes.setAttribute('role','group');
  modes.setAttribute('aria-label','足迹查找方式');
  const modeButtons = {};
  for (const [mode,label] of Object.entries(modeNames)) {
    const toggle = button('ff-mode',label,()=>{
      if (state.mode !== mode) {
        state.mode = mode;
        state.selectedTag = '';
        render();
      }
      input.focus({preventScroll:true});
    });
    toggle.disabled = !nodes.length;
    modeButtons[mode] = toggle;
    modes.append(toggle);
  }
  const clear = button('ff-clear','清空',()=>setQuery(''));
  clear.setAttribute('aria-label','清空足迹搜索');
  row.append(field,modes,clear);

  const tagList = part('div','ff-tags');
  tagList.setAttribute('role','group');
  tagList.setAttribute('aria-label','浏览已有标签');
  const status = part('p','ff-status');
  status.setAttribute('role','status');
  status.setAttribute('aria-live','polite');
  const results = part('ul','ff-results');
  results.setAttribute('aria-label','匹配的足迹');
  element.append(row,tagList,status,results);

  function setQuery(value) {
    state.query = input.value = value;
    state.selectedTag = '';
    render();
    input.focus({preventScroll:true});
  }
  function searchTag(tag) {
    state.mode = 'tag';
    state.selectedTag = tag;
    state.query = input.value = tag;
    render();
    input.focus({preventScroll:true});
  }

  // Tags in the picker select that exact label, while typed text can find part of a label.
  function showTags() {
    tagList.hidden = state.mode !== 'tag' || !tags.length;
    tagList.replaceChildren();
    if (tagList.hidden) return;
    const limit = 5;
    const rows = state.expanded ? tags : tags.slice(0,limit);
    for (const [tag,count] of rows) {
      const chip = button('ff-tag','',()=>searchTag(tag));
      chip.setAttribute('aria-pressed',String(state.selectedTag === tag));
      chip.setAttribute('aria-label',tag+'，'+count+' 条足迹');
      chip.append(part('span','','#'+tag),part('span','ff-count',String(count)));
      tagList.append(chip);
    }
    if (tags.length > limit) {
      const more = button('ff-more',state.expanded ? '收起标签' : '全部 '+tags.length+' 个标签',()=>{
        state.expanded = !state.expanded;
        showTags();
        tagList.querySelector('.ff-more')?.focus({preventScroll:true});
      });
      more.setAttribute('aria-expanded',String(Boolean(state.expanded)));
      tagList.append(more);
    }
  }

  function render() {
    for (const [key,toggle] of Object.entries(modeButtons)) {
      toggle.setAttribute('aria-pressed',String(key === state.mode));
    }
    input.placeholder = state.mode === 'tag' ? '输入标签，或点选下方标签' : '输入问过的问题或关键词';
    showTags();
    clear.hidden = !state.query;
    const active = Boolean(state.query.replace(/^[\s#＃]+/u,'').trim()) && nodes.length > 0;
    const matches = !active ? [] : state.mode === 'tag' && state.selectedTag
      ? nodes.filter(node=>node.tags?.includes(state.selectedTag))
      : findFootprints(nodes,state.query,state.mode);
    results.replaceChildren();
    results.hidden = !matches.length;
    for (const node of matches) {
      const li = part('li');
      const locate = button('ff-match','',()=>onLocate?.(node.id));
      locate.dataset.nodeId = node.id;
      locate.append(part('strong','ff-question',node.query));
      if (node.tags?.length) {
        locate.append(part('span','ff-hit-tags',node.tags.slice(0,2).map(t=>'#'+t).join(' · ')));
      }
      li.append(locate);
      results.append(li);
    }
    let message = '';
    if (!nodes.length) message = '搜索过的问题和标签会出现在这里。';
    else if (active && matches.length) message = '找到 '+matches.length+' 条足迹，点选可在图中定位。';
    else if (active) message = state.mode === 'tag' ? '没有匹配的足迹，可换一个标签。' : '没有匹配的足迹，可试试更短的问题片段。';
    if (status.textContent !== message) status.textContent = message;
    onHighlight?.(active ? new Set(matches.map(node=>node.id)) : null);
  }
  input.addEventListener('input',()=>{
    state.selectedTag = '';
    state.query = input.value;
    render();
  });
  input.addEventListener('keydown',event=>{
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape' && state.query) {
      event.preventDefault();
      setQuery('');
    }
    const first = results.querySelector('.ff-match');
    if (!first || (event.key !== 'ArrowDown' && event.key !== 'Enter')) return;
    event.preventDefault();
    if (event.key === 'Enter') first.click();
    else first.focus();
  });
  results.addEventListener('keydown',event=>{
    if (!['ArrowUp','ArrowDown','Escape'].includes(event.key)) return;
    const li = event.target.closest('li');
    if (!li) return;
    event.preventDefault();
    if (event.key === 'Escape') input.focus();
    else if (event.key === 'ArrowUp') (li.previousElementSibling?.firstElementChild || input).focus();
    else li.nextElementSibling?.firstElementChild.focus();
  });
  render();
  return {element,input,searchTag,focus(){ input.focus({preventScroll:true}); }};
}
