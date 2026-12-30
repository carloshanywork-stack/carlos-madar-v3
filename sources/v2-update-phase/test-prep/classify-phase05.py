import re
from pathlib import Path
from collections import Counter

root=Path(__file__).resolve().parents[2]
log=(root/'update-phase-evidence/maintenance-05-npm-test.txt').read_text()
run=log.split('✖ failing tests:')[0]
lines=run.splitlines()
special={
 'Android application ID, namespace, Capacitor ID, and native packages are aligned':('artifact','ملف Capacitor المولّد غير موجود في android/app/src/main/assets'),
 'preview calculation writes nothing and needs no database environment':('encoded-path','استخدام URL.pathname لمسار ملفات في p2-cut-planning.test.js'),
 'paths module refuses startup when STORAGE_MOUNT_PATH is not a verified mount':('runtime-guard','env.js يمنع التشغيل قبل فحص نقطة التركيب'),
 'Client web bundle is compiled and synced into desktop-app/web/':('artifact','مجلد desktop-app/web المجمّع غائب'),
 'Windows Electron installer MADAR-Windows-1.0.5-Setup.exe exists and is properly sized':('artifact','مثبت Windows غائب'),
 'Authenticode code signature is verified with osslsigncode':('artifact','signing certificate missing; signature verification not reached'),
 'Release manifest latest.yml matches signed installer hashes and size':('artifact','مثبت Windows غائب ويتعذر فحص بصمته في البيان'),
 'Windows automated install.ps1 and update.ps1 scripts exist and meet requirements':('artifact','ملف dist-desktop/install.ps1 غائب'),
}
rows=[]
start=0
for i,line in enumerate(lines):
 if not line.startswith('✖ '): continue
 name=re.sub(r' \([\d.]+ms\)$','',line[2:])
 block='\n'.join(lines[start:i])
 start=i+1
 if name in special:
  category,reason=special[name]
 else:
  match=re.search(r"Error \[ERR_MODULE_NOT_FOUND\]: Cannot find package '([^']+)'",block)
  if match:
   category,reason='dependency','تبعية غير موجودة عند الاستيراد '+match.group(1)
  elif 'Update Phase runtime is disabled.' in block:
   category,reason='runtime-guard','قفل env.js يمنع بدء التطبيق'
  else: raise ValueError('Unclassified: '+name)
 rows.append((name,category,reason))
assert len(rows)==88, len(rows)
out=['# تصنيف إخفاقات الجولة 05','',
     'كل صف يمثل نتيجة فاشلة واحدة في سجل npm. فشل ملف الاختبار عند الاستيراد يحسب نتيجة واحدة ولو كان الملف يحتوي اختبارات متعددة. السبب هو أول عائق ظاهر في السجل، وقد تظهر عوائق لاحقة بعد زواله.','',
     '| الاختبار أو الملف | الفئة | السبب الجذري الظاهر |','|---|---|---|']
labels={'dependency':'تبعية','runtime-guard':'قفل التشغيل','artifact':'ملف بناء أو توقيع','encoded-path':'ترميز مسار'}
for name,category,reason in rows:
 out.append(f'| `{name}` | {labels[category]} | {reason} |')
(root/'update-phase-evidence/maintenance-06-failure-map.md').write_text('\n'.join(out)+'\n')
print(dict(Counter(c for _,c,_ in rows)))
