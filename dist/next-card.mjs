const element=(tag,name,text)=>{
  const node=document.createElement(tag);
  if(name)node.className=name;
  if(text)node.textContent=text;
  return node;
};

export function createNextCard(step,selected,onContinue,onPractice){
  const card=element("section","next-card");
  const label=selected ? "本轮要解决" : step.clarify ? "还需确认的一点" : "优先解决的下一问";
  card.setAttribute("aria-label",label);
  const heading=element("div","next-head");
  heading.append(element("p","next-label",label),element("h3","next-question",step.question));
  if(step.reason && !selected)heading.append(element("p","next-reason",step.reason));
  card.append(heading);
  const reading=element("div","next-reading");
  reading.setAttribute("aria-live","polite");
  if(!step.clarify)card.append(reading);
  let activeSource;
  if(selected){
    const practice=element("button","secondary next-open","验证这条方案");
    practice.type="button";practice.hidden=true;
    practice.addEventListener("click",()=>{if(activeSource)onPractice(activeSource);});
    card.append(practice);
  }
  if(!selected){
    const button=element("button","secondary next-open",step.clarify ? "补充这一点" : "沿这问查方案");
    button.type="button";
    button.addEventListener("click",onContinue);
    card.append(button);
  }
  let previous;
  function update(source,loading){
    activeSource=source;
    if(selected)card.querySelector(".next-open").hidden=!source;
    const key=JSON.stringify([source?.evidenceUrl || source?.url,source?.title,source?.answerText || source?.excerpt,Boolean(!source && loading)]);
    if(key===previous)return;
    previous=key;
    reading.replaceChildren();
    if(!source){
      reading.append(element("p","next-empty",loading ? "正在知乎来源中核对这个具体问题…" : "现有来源还没有充分回答这一问。可以继续补充遇到的具体情况。"));
      return;
    }
    let url;
    try{url=new URL(source.evidenceUrl || source.url);}catch{return;}
    if(url.protocol!=="https:" || !/^(?:www\.|zhuanlan\.|m\.)?zhihu\.com$/.test(url.hostname))return;
    const title=element("a","next-source",source.title);
    title.href=url.href;title.target="_blank";title.rel="noopener noreferrer";
    const kind=source.answerKind==="answer" ? "回答要点 · 编辑整理" : "知乎网页摘要";
    reading.append(element("p","next-cite","优先参考 · "+kind+(source.author ? " · "+source.author : "")),title);
    const excerpt=(source.answerText || source.excerpt || "").trim();
    if(excerpt)reading.append(element("p","next-excerpt",excerpt));
  }
  return {element:card,update};
}
