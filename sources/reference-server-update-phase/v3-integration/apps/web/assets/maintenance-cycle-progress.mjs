// The cycle view uses the same authenticated review endpoints as V2.
export async function openCycleProgress(cycleId,orderId,apiRequest,authorizedFetch) {
  const endpoint=`/api/v3/admin/maintenance/cycles/${encodeURIComponent(cycleId)}/orders/${encodeURIComponent(orderId)}/progress`;
  const dialog=document.createElement('dialog');
  dialog.className='panel cycle-progress-dialog';
  const urls=new Set();
  let closed=false, generation=0;
  const element=(tag,text,cls)=>{const node=document.createElement(tag);if(text!=null)node.textContent=String(text);if(cls)node.className=cls;return node;};
  const clearUrls=()=>{for(const url of urls) URL.revokeObjectURL(url);urls.clear();};
  const close=()=>dialog.close();
  dialog.addEventListener('close',()=>{closed=true;generation++;clearUrls();dialog.remove();},{once:true});
  const button=(label,fn)=>{const b=element('button',label,'button button-quiet');b.type='button';b.onclick=fn;return b;};
  const labels={pending:'بانتظار المراجعة',completed:'مكتمل',excluded:'مستبعد',approved:'معتمد',reshoot:'إعادة تصوير'};
  const label=value=>labels[value]||value;
  const message=element('p','','muted');
  const act=async(b,path,payload)=>{
    b.disabled=true;
    try {await apiRequest(path,{method:'POST',body:JSON.stringify(payload)});await render();}
    catch(error){message.textContent=error.message;b.disabled=false;}
  };
  async function render() {
    const current=++generation;
    const data=await apiRequest(endpoint);
    if(closed || current!==generation)return;
    clearUrls();dialog.replaceChildren();
    dialog.append(element('h2',data.orderCode+' · '+data.areaName),
      element('p',data.repName+' · '+(data.plannedDate||'تاريخ غير محدد'),'muted'),message);
    for(const card of data.cards) {
      const section=element('section',null,'panel v3-section-gap');
      section.append(element('h3',card.code+' · '+card.name),element('p',label(card.status),'muted'));
      if(!card.visits.length)section.append(element('p','لم تصل زيارة مكتملة بعد.'));
      for(const visit of card.visits) {
        const block=element('article',null,'v3-section-gap');
        block.append(element('h4','زيارة '+visit.id+' · '+label(visit.status)),element('p',visit.capturedAt,'muted'));
        if(visit.note)block.append(element('p',visit.note));
        const note=element('textarea');note.placeholder='سبب طلب إعادة التصوير';
        for(const photo of visit.photos) {
          const figure=element('figure',null,'cycle-progress-photo');
          figure.append(element('figcaption',(photo.phase==='before'?'قبل':'بعد')+' '+photo.ordinal+' · '+(photo.decision?label(photo.decision):'بانتظار المراجعة')));
          const image=element('img');image.alt=photo.phase==='before'?'صورة قبل':'صورة بعد';
          figure.append(image);block.append(figure);
          void (async()=>{
            try {
              const response=await authorizedFetch(`/api/supervisor/visits/${visit.id}/photos/${photo.phase}/${photo.ordinal}`);
              if(!response.ok)throw Error('تعذر قراءة الصورة.');
              const blob=await response.blob();
              if(closed || current!==generation)return;
              const url=URL.createObjectURL(blob);urls.add(url);image.src=url;
            } catch {figure.append(element('p','الصورة غير متاحة للمراجعة.','inline-error'));}
          })();
          if(visit.status==='pending') {
            const path=`/api/supervisor/visits/${visit.id}/photos/${photo.id}/review`;
            figure.append(button('اعتماد الصورة',e=>act(e.currentTarget,path,{action:'approve'})),
              button('طلب إعادة الصورة',e=>{if(!note.value.trim()){message.textContent='اكتب سبب إعادة التصوير.';return;}
                void act(e.currentTarget,path,{action:'reshoot',note:note.value.trim()});}));
          }
        }
        if(visit.status==='pending') {
          const path=`/api/supervisor/visits/${visit.id}/review`;
          block.append(note,button('اعتماد الزيارة',e=>act(e.currentTarget,path,{action:'approve'})),
            button('طلب إعادة الزيارة',e=>{if(!note.value.trim()){message.textContent='اكتب سبب إعادة التصوير.';return;}
              void act(e.currentTarget,path,{action:'reshoot',note:note.value.trim()});}));
        }
        section.append(block);
      }
      dialog.append(section);
    }
    dialog.append(button('إغلاق',close));
  }
  document.body.append(dialog);
  try {await render();dialog.showModal();}
  catch(error){clearUrls();dialog.remove();throw error;}
  return dialog;
}
