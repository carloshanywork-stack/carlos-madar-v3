import sharp from 'sharp';
import { Document,Packer,Paragraph,TextRun,AlignmentType } from 'docx';
import pptxgen from 'pptxgenjs';
import { getQuotation } from '../modules/workshop/quotations.service.js';
import { getWorkshopOrder } from '../modules/workshop/service.js';
import { getInvoice } from '../modules/finance/invoices.service.js';
import { listJournalEntries } from '../modules/finance/ledger.service.js';
import { getMaintenanceAnalysisRecords } from '../modules/maintenance/analysis.js';

const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
const money=cents=>Number.isSafeInteger(cents)?(cents/100).toFixed(2)+' ج.م':'';
function wrap(line) {
  const chars=Array.from(String(line)), parts=[];
  while(chars.length>75) {
    let end=chars.slice(0,75).lastIndexOf(' ');if(end<35) end=75;
    parts.push(chars.splice(0,end).join(''));while(chars[0]===' ') chars.shift();
  }
  return [...parts,chars.join('')];
}

// PDF pages contain rendered text to preserve Arabic shaping on the host.
async function pdf(pages) {
  const objects=[null,null], kids=[];
  const add=data=>{objects.push(Buffer.isBuffer(data)?data:Buffer.from(data));return objects.length;};
  const stream=(dict,bytes)=>Buffer.concat([Buffer.from('<< '+dict+' /Length '+bytes.length+' >>\nstream\n'),bytes,Buffer.from('\nendstream')]);
  for (const lines of pages) {
    const text=lines.map((line,i)=>`<text x="1130" y="${90+i*45}" direction="rtl" unicode-bidi="embed" text-anchor="start" font-family="DejaVu Sans" font-size="23" fill="#142c35">${esc(line)}</text>`).join('');
    const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1697"><rect width="1200" height="1697" fill="white"/>${text}</svg>`;
    const jpeg=await sharp(Buffer.from(svg)).jpeg({quality:92}).toBuffer();
    const image=add(stream('/Type /XObject /Subtype /Image /Width 1200 /Height 1697 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode',jpeg));
    const content=add(stream('',Buffer.from('q 595 0 0 842 0 0 cm /Im0 Do Q')));
    const page=add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Im0 ${image} 0 R >> >> /Contents ${content} 0 R >>`);
    kids.push(page+'  0 R');
  }
  objects[0]=Buffer.from('<< /Type /Catalog /Pages 2 0 R >>');
  objects[1]=Buffer.from('<< /Type /Pages /Count '+kids.length+' /Kids ['+kids.join(' ')+'] >>');
  const chunks=[Buffer.from('%PDF-1.4\n')],offsets=[0];let offset=chunks[0].length;
  objects.forEach((obj,i)=>{
    offsets.push(offset);const chunk=Buffer.concat([Buffer.from((i+1)+' 0 obj\n'),obj,Buffer.from('\nendobj\n')]);
    chunks.push(chunk);offset+=chunk.length;
  });
  const xref='xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+
    offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+
    'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+offset+'\n%%EOF\n';
  return Buffer.concat([...chunks,Buffer.from(xref)]);
}

export function mountUpdateExports(app,auth,db) {
  app.get('/api/v3/update/exports/:entity/:id/:format',async(req,res,next)=>{
    try {
      const actor=auth.authenticate(req),{entity,format}=req.params,id=Number(req.params.id);
      if (!['admin','workshop'].includes(actor.role) || (actor.role==='workshop' && !['quote','order'].includes(entity))) fail(403,'Access denied.');
      if (!Number.isSafeInteger(id) || id<1 || !['quote','order','invoice','maintenance','finance'].includes(entity) || !['pdf','pptx','docx'].includes(format))
        fail(400,'Invalid export request.');
      let title,lines=[];
      if (entity==='quote') {
        const q=getQuotation(id,db);title='عرض السعر '+q.quotation_code;lines=[q.title,'العميل '+q.client_name];
        for(const p of q.specifications?.productSummary??[]) lines.push(p.description+' × '+p.quantity);
        if(actor.role==='admin') lines.push('الصافي '+money(q.net_sale_price_cents),'الضريبة '+money(q.tax_cents));
      } else if(entity==='order') {
        const o=getWorkshopOrder(id,db);title='أمر التشغيل '+o.order_code;lines=[o.product_name,'العميل '+o.client?.name,'الحالة '+o.status];
        for(const m of o.productionPreparation?.materials??[]) lines.push(m.materialCode+' '+m.materialName+' × '+m.quantity);
      } else if(entity==='invoice') {
        const i=getInvoice(id,db);title='الفاتورة '+i.code;lines=['العميل '+(i.client_name??'')];
        for(const l of i.salesLines) lines.push(l.description+' × '+l.quantity+' '+money(l.line_total_cents));
        lines.push('الضريبة '+money(i.tax_cents),'الإجمالي '+money(i.total_cents),'المحصل '+money(i.paid_total_cents),'المتبقي '+money(i.remaining_cents));
      } else {
        const raw=String(id),month=raw.slice(0,4)+'-'+raw.slice(4);
        if(!/^\d{4}(0[1-9]|1[0-2])$/.test(raw)) fail(400,'A YYYYMM report month is required.');
        if(entity==='maintenance') {
          title='تقرير الصيانة '+month;
          for(const r of getMaintenanceAnalysisRecords({month},db)) {
            lines.push(r.area+' '+r.machine_code+' '+r.order_code+' '+r.items_summary);
            for(const l of r.maintenance_lines) if(l.note) lines.push(l.note);
          }
        } else {
          title='تقرير القيود '+month;
          let debit=0,credit=0,offset=0;
          for(;;) {
            const batch=listJournalEntries({month,limit:200,offset},db).entries;
            for(const e of batch) {
              debit+=e.total_debit_cents;credit+=e.total_credit_cents;
              if(!Number.isSafeInteger(debit)||!Number.isSafeInteger(credit)) fail(409,'Report exceeds supported range.');
              lines.push(e.entry_date+' '+e.description+' '+money(e.total_debit_cents));
            }
            offset+=batch.length;
            if(batch.length<200) break;
            if(offset>=5000) fail(409,'Report exceeds the local export limit.');
          }
          lines.push('المدين '+money(debit),'الدائن '+money(credit));
        }
      }
      lines=[title,...lines].flatMap(wrap);
      if(lines.length>1000) fail(409,'Report exceeds the local export limit.');
      const pages=[];for(let i=0;i<lines.length;i+=28)pages.push(lines.slice(i,i+28));
      let bytes,mime;
      if(format==='pdf') {bytes=await pdf(pages);mime='application/pdf';}
      if(format==='docx') {
        const doc=new Document({sections:[{properties:{},children:lines.map(line=>new Paragraph({
          bidirectional:true,alignment:AlignmentType.RIGHT,children:[new TextRun({text:line,rightToLeft:true})]}))}]});
        bytes=await Packer.toBuffer(doc);mime='application/vnd.openxmlformats-officedocument.wordprocessingml.document';
      }
      if(format==='pptx') {
        const deck=new pptxgen();
        for(const page of pages) deck.addSlide().addText(page.join('\n'),{x:0.5,y:0.5,w:12,h:6,rtlMode:true,align:'right',fontSize:18,breakLine:false});
        bytes=await deck.write({outputType:'nodebuffer'});mime='application/vnd.openxmlformats-officedocument.presentationml.presentation';
      }
      res.set({'Content-Type':mime,'Content-Disposition':`attachment; filename="${entity}-${id}.${format}"`}).send(bytes);
    } catch(error) {next(error);}
  });
}
