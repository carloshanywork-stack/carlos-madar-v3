import { loadPhasePhoto } from './phase-file-availability.mjs';
export async function openCycleProgress(cycleId,orderId,apiRequest,authorizedFetch,reviewRequest=null) {
  const endpoint=`/api/v3/admin/maintenance/cycles/${encodeURIComponent(cycleId)}/orders/${encodeURIComponent(orderId)}/progress`;
  const dialog=document.createElement('dialog');
  dialog.className='panel cycle-progress-dialog';
  const urls=new Set();
  let closed=false, generation=0, reviewing=false;
  const element=(tag,text,cls)=>{const node=document.createElement(tag);if(text!=null)node.textContent=String(text);if(cls)node.className=cls;return node;};
  const clearUrls=()=>{for(const url of urls) URL.revokeObjectURL(url);urls.clear();};
  const close=()=>dialog.close();
  dialog.addEventListener('close',()=>{closed=true;generation++;clearUrls();dialog.remove();},{once:true});
  const button=(label,fn)=>{const b=element('button',label,'button button-quiet');b.type='button';b.onclick=fn;return b;};
  const labels={pending:'بانتظار المراجعة',completed:'مكتمل',excluded:'مستبعد',approved:'معتمد',approve:'معتمد',reshoot:'إعادة تصوير'};
  const label=value=>labels[value]||value;
  const message=element('p','','muted');
  const unavailableAction = label => {
    const control = button(label, () => {});
    control.disabled = true;
    control.title = 'المراجعة غير مفعلة في مرحلة التحديث';
    return control;
  };
  // Review is enabled only by an explicitly supplied isolated transport.
  // The normal console never supplies it while storage and runtime are disconnected.
  function reviewControls(visit,photo=null) {
    const group=element('div',null,'v3-section-gap');
    const note=element('input'); note.placeholder=photo?'سبب إعادة التصوير':'ملاحظة المراجعة أو سبب إعادة التصوير'; note.maxLength=1000;
    const action=async decision=>{
      if (reviewing) return;
      if(decision==='reshoot' && !note.value.trim()) {message.textContent='اكتب سبب إعادة التصوير.';return;}
      reviewing=true;
      for (const control of dialog.querySelectorAll('[data-review-action]')) control.disabled=true;
      const path='/api/supervisor/visits/'+visit.id+(photo?'/photos/'+photo.id:'')+'/review';
      try {
        await reviewRequest(path,{method:'POST',body:JSON.stringify({action:decision,note:note.value.trim()})});
        message.textContent='تم حفظ المراجعة.'; await render();
      } catch(error) {message.textContent=error.message||'تعذر حفظ المراجعة.';}
      finally {
        reviewing=false;
        for (const control of dialog.querySelectorAll('[data-review-action]')) control.disabled=false;
      }
    };
    const approve=button(photo?'اعتماد الصورة':'اعتماد الزيارة',()=>action('approve'));
    const reshoot=button('طلب إعادة التصوير',()=>action('reshoot'));
    for (const control of [approve,reshoot]) {control.dataset.reviewAction='';control.disabled=reviewing;}
    group.append(note,approve,reshoot);
    return group;
  }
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
      const cardPhotos = element('details', null, 'v3-section-gap');
      cardPhotos.append(element('summary', 'صور البطاقة'));
      cardPhotos.addEventListener('toggle', async () => {
        if (!cardPhotos.open || cardPhotos.dataset.loaded) return;
        cardPhotos.dataset.loaded = '1';
        try {
          const result = await apiRequest('/api/v3/update-phase/files/card/' + card.id + '/photos');
          for (const photo of result.photos || []) {
            const figure = element('figure', null, 'cycle-progress-photo');
            figure.append(element('figcaption', (photo.reference.phase === 'before' ? 'قبل' : 'بعد') + ' ' + photo.position));
            cardPhotos.append(figure);
            try {
              if (photo.availability !== 'available') throw new Error('unavailable');
              const ref = photo.reference;
              const response = await authorizedFetch('/api/v3/update-phase/files/card/' + ref.id + '/photos/' + ref.phase + '/' + ref.pathHash + '/content');
              if (!response.ok) throw new Error('unavailable');
              const blob = await response.blob();
              if (closed || current !== generation) continue;
              const url = URL.createObjectURL(blob); urls.add(url);
              const image = element('img'); image.alt = 'صورة البطاقة'; image.src = url; figure.append(image);
            } catch { figure.append(element('p', 'الصورة غير متاحة في نسخة مرحلة التحديث.', 'inline-error')); }
          }
        } catch { cardPhotos.append(element('p', 'الصور غير متاحة في نسخة مرحلة التحديث.', 'inline-error')); }
      });
      section.append(cardPhotos);
      if(!card.visits.length)section.append(element('p','لم تصل زيارة مكتملة بعد.'));
      for(const visit of card.visits) {
        const block=element('article',null,'v3-section-gap');
        block.append(element('h4','زيارة '+visit.id+' · '+label(visit.status)),element('p',visit.capturedAt,'muted'));
        if(visit.note)block.append(element('p',visit.note));
        if(visit.timeEvidence?.warnings?.includes('PHOTO_TIME_ORDER'))
          block.append(element('p','ترتيب أوقات الصور يحتاج مراجعة موثقة قبل اعتماد الزيارة.','inline-error'));
        for(const photo of visit.photos) {
          const figure=element('figure',null,'cycle-progress-photo');
          figure.append(element('figcaption',(photo.phase==='before'?'قبل':'بعد')+' '+photo.ordinal+' · '+(photo.decision?label(photo.decision):'بانتظار المراجعة')));
          const image=element('img');image.alt=photo.phase==='before'?'صورة قبل':'صورة بعد';
          figure.append(image);block.append(figure);
          void (async()=>{
            try {
              const response=await loadPhasePhoto(photo.id, apiRequest, authorizedFetch);
              if(!response.ok)throw Error('تعذر قراءة الصورة.');
              const blob=await response.blob();
              if(closed || current!==generation)return;
              const url=URL.createObjectURL(blob);urls.add(url);image.src=url;
            } catch {figure.append(element('p','الصورة غير متاحة في نسخة مرحلة التحديث.','inline-error'));}
          })();
          if(visit.status==='pending') figure.append(reviewRequest ? reviewControls(visit,photo) : unavailableAction('اعتماد الصورة'));
        }
        if(visit.status==='pending') block.append(reviewRequest ? reviewControls(visit) : unavailableAction('اعتماد الزيارة'));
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
