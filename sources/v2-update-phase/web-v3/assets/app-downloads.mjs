export async function renderAppDownloads(content,apiRequest,role) {
  content.replaceChildren();
  const heading=document.createElement('h1');heading.textContent='تنزيل التطبيقات';content.append(heading);
  const note=document.createElement('p');
  note.textContent='نزّل التطبيق الجديد وثبّته بموافقتك. التحديثات اللاحقة تخص التطبيق الجديد نفسه فقط.';
  content.append(note);
  const message=document.createElement('p');message.setAttribute('role','status');content.append(message);
  try {
    const result=await apiRequest('/api/v3/app-releases');
    for (const {target,release} of result.releases) {
      const card=document.createElement('section');card.className='table-card';content.append(card);
      const title=document.createElement('h2');title.textContent=target==='rep'?'مدار الجديد – المندوب':'مدار الجديد – الإدارة';card.append(title);
      const detail=document.createElement('p');
      detail.textContent=release?`الإصدار ${release.versionName} (${release.versionCode}) · ${(release.sizeBytes/1048576).toFixed(2)} MB · ${release.publishedAt} UTC`:'لا يوجد إصدار صالح متاح للتنزيل حاليًا.';
      card.append(detail);
      if (!release) {
        const disabled=document.createElement('button');disabled.disabled=true;
        disabled.textContent=target==='rep'?'تنزيل تطبيق المندوب':'تنزيل تطبيق الإدارة';card.append(disabled);
      }
      if (release) {
        const link=document.createElement('a');link.className='button button-primary';
        link.href='/api/v3/app-releases/'+target+'/download';link.textContent=target==='rep'?'تنزيل تطبيق المندوب':'تنزيل تطبيق الإدارة';card.append(link);
        const help=document.createElement('p');help.textContent='افتح ملف APK بعد التنزيل، واسمح بالتثبيت من هذا المصدر عند طلب Android. احتفظ بالتطبيق القديم مستقلًا.';card.append(help);
      }
      if (role==='admin') {
        const publish=document.createElement('button');publish.className='button button-quiet';publish.textContent='نشر الملف المرحلي بعد التحقق';
        publish.onclick=async()=>{
          if (!confirm('التحقق من الملف المرحلي وإتاحته للتنزيل؟')) return;
          publish.disabled=true;
          try {await apiRequest('/api/v3/app-releases/'+target+'/publish',{method:'POST',body:'{}'});await renderAppDownloads(content,apiRequest,role);}
          catch(error) {message.textContent=error.message;} finally {publish.disabled=false;}
        };
        card.append(publish);
        if (release) {
          const withdraw=document.createElement('button');withdraw.className='button button-quiet';withdraw.textContent='تعطيل التنزيل';
          withdraw.onclick=async()=>{
            if (!confirm('تعطيل تنزيل هذا الإصدار؟')) return;
            withdraw.disabled=true;
            try {await apiRequest('/api/v3/app-releases/'+target+'/'+release.id+'/withdraw',{method:'POST',body:'{}'});await renderAppDownloads(content,apiRequest,role);}
            catch(error) {message.textContent=error.message;} finally {withdraw.disabled=false;}
          };
          card.append(withdraw);
        }
      }
    }
    if (role==='admin') {
      const history=document.createElement('details'), title=document.createElement('summary');
      title.textContent='سجل الإصدارات';history.append(title);content.append(history);
      const list=document.createElement('ul'), more=document.createElement('button');
      more.textContent='المزيد';history.append(list,more);
      let cursor,loading=false;
      async function load() {
        if (loading) return;
        loading=true;more.disabled=true;
        try {
          const page=await apiRequest('/api/v3/app-releases/history'+(cursor?'?before='+cursor:''));
          for (const release of page.releases) {
            const row=document.createElement('li');
            row.textContent=`${release.target==='rep'?'المندوب':'الإدارة'} · ${release.versionName} (${release.versionCode}) · ${release.status} · ${release.publishedAt} UTC`;
            list.append(row);
          }
          cursor=page.next;more.hidden=!cursor;
        } catch(error) {message.textContent=error.message;}
        finally {loading=false;more.disabled=false;}
      }
      more.onclick=load;history.ontoggle=()=>{if(history.open && !list.children.length) void load();};
    }
  } catch(error) {message.textContent='تعذر تحميل الإصدارات: '+error.message;}
}
