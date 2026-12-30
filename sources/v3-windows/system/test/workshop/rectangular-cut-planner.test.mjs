import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { proposeRectangularCutPlan, renderRectangularCutPreviewSvg, renderRectangularCutSheetDxf } from '../../src/workshop/rectangular-cut-planner.mjs';

const material = '123e4567-e89b-42d3-a456-426614174001';
const otherMaterial = '123e4567-e89b-42d3-a456-426614174002';
const offcutId = '123e4567-e89b-42d3-a456-426614174003';

test('rectangular planner uses available offcuts first, fits multiple parts without overlap, and returns review-only SVG', () => {
  const plan = proposeRectangularCutPlan({
    sheets: [{ materialId: material, widthMm: 1000, lengthMm: 1000, thicknessMm: 3, quantity: 1 }],
    offcuts: [{ id: offcutId, materialId: material, widthMm: 400, lengthMm: 600, thicknessMm: 3, status: 'available' }],
    parts: [
      { partId: '<badge&>', materialId: material, widthMm: 350, lengthMm: 550, thicknessMm: 3, quantity: 1 },
      { partId: 'large', materialId: material, widthMm: 600, lengthMm: 600, thicknessMm: 3, quantity: 1 }
    ],
    marginMm: 10, kerfMm: 10, gapMm: 5
  });
  assert.equal(plan.status, 'complete');
  assert.equal(plan.placedCount, 2);
  assert.equal(plan.reservationCreated, false);
  assert.equal(plan.machineExportReady, false);
  const offcut = plan.sheets.find((sheet) => sheet.sourceType === 'offcut');
  assert.equal(offcut.sourceId, offcutId);
  assert.equal(offcut.placements[0].partId, '<badge&>');
  const sheet = plan.sheets.find((entry) => entry.sourceType === 'sheet');
  assert.equal(sheet.placements[0].partId, 'large');
  const svg = renderRectangularCutPreviewSvg(plan, 0);
  assert.match(svg, /<svg /);
  assert.match(svg, /&lt;badge&amp;&gt;/);
  assert.doesNotMatch(svg, /<badge/);
  assert.match(svg, /راجعها مع المشغل/);
  const dxf = renderRectangularCutSheetDxf(plan, 0);
  assert.match(dxf, /\$INSUNITS\r\n70\r\n4/);
  assert.match(dxf, /CUT_PREVIEW/);
  assert.match(dxf, /\r\nEOF\r\n$/);
  assert.doesNotMatch(dxf, /badge|&|<|>/i);
});

test('DXF export rejects malformed geometry and invalid sheet indexes', () => {
  const plan = proposeRectangularCutPlan({
    sheets: [{ materialId: material, widthMm: 100, lengthMm: 100, quantity: 1 }], offcuts: [],
    parts: [{ partId: 'part', materialId: material, widthMm: 20, lengthMm: 30, quantity: 1 }]
  });
  assert.throws(() => renderRectangularCutSheetDxf(plan, 4), { code: 'CUT_PLAN_INPUT_INVALID' });
  const corrupted = { ...plan, sheets: [{ ...plan.sheets[0], placements: [{ ...plan.sheets[0].placements[0], xMm: -1 }] }] };
  assert.throws(() => renderRectangularCutSheetDxf(corrupted, 0), { code: 'CUT_PLAN_INPUT_INVALID' });
});

test('rectangular planner allows 90 degree rotation, respects material and stock counts, and reports every unplaced unit', () => {
  const rotated = proposeRectangularCutPlan({
    sheets: [{ materialId: material, widthMm: 350, lengthMm: 450, quantity: 1 }], offcuts: [],
    parts: [{ partId: 'rotatable', materialId: material, widthMm: 400, lengthMm: 300, quantity: 1, allowRotation: true }]
  });
  assert.equal(rotated.status, 'complete');
  assert.equal(rotated.sheets[0].placements[0].rotationDegrees, 90);

  const limited = proposeRectangularCutPlan({
    sheets: [{ materialId: material, widthMm: 1000, lengthMm: 1000, quantity: 1 }], offcuts: [],
    parts: [{ partId: 'double', materialId: material, widthMm: 700, lengthMm: 700, quantity: 2 }]
  });
  assert.equal(limited.status, 'partial');
  assert.equal(limited.placedCount, 1);
  assert.deepEqual(limited.unplaced.map((part) => part.partId), ['double']);

  const wrongSource = proposeRectangularCutPlan({
    sheets: [{ materialId: otherMaterial, widthMm: 1000, lengthMm: 1000, quantity: 1 }], offcuts: [],
    parts: [{ partId: 'wrong-material', materialId: material, widthMm: 10, lengthMm: 10, quantity: 1 }]
  });
  assert.equal(wrongSource.unplaced[0].reason, 'available_sources_do_not_fit');

  const sharedSheet = proposeRectangularCutPlan({
    sheets: [{ materialId: material, widthMm: 500, lengthMm: 500, quantity: 1 }], offcuts: [],
    parts: [{ partId: 'small', materialId: material, widthMm: 200, lengthMm: 200, quantity: 2 }], kerfMm: 5, gapMm: 5
  }).sheets[0];
  const [first, second] = sharedSheet.placements;
  const firstOccupied = { x: first.xMm, y: first.yMm, width: first.occupiedWidthMm, length: first.occupiedLengthMm };
  const secondOccupied = { x: second.xMm, y: second.yMm, width: second.occupiedWidthMm, length: second.occupiedLengthMm };
  assert.ok(firstOccupied.x + firstOccupied.width <= secondOccupied.x || secondOccupied.x + secondOccupied.width <= firstOccupied.x
    || firstOccupied.y + firstOccupied.length <= secondOccupied.y || secondOccupied.y + secondOccupied.length <= firstOccupied.y);
});

test('rectangular planner fails closed on occupied or invalid offcuts, overlapping constraints, and non-integer dimensions', () => {
  const input = { sheets: [], offcuts: [], parts: [{ partId: 'p', materialId: material, widthMm: 10, lengthMm: 10, quantity: 1 }] };
  assert.throws(() => proposeRectangularCutPlan({ ...input, offcuts: [{ id: offcutId, materialId: material, widthMm: 20, lengthMm: 20, status: 'reserved' }] }), { code: 'CUT_PLAN_INPUT_INVALID' });
  const available = { id: offcutId, materialId: material, widthMm: 20, lengthMm: 20, status: 'available' };
  assert.throws(() => proposeRectangularCutPlan({ ...input, offcuts: [available, available] }), { code: 'CUT_PLAN_INPUT_INVALID' });
  assert.throws(() => proposeRectangularCutPlan({ ...input, parts: [{ ...input.parts[0], widthMm: 10.5 }] }), { code: 'CUT_PLAN_INPUT_INVALID' });
  assert.equal(proposeRectangularCutPlan({ ...input, sheets: [{ materialId: material, widthMm: 500, lengthMm: 500, quantity: 1 }], marginMm: 500 }).unplaced.length, 1);
  assert.throws(() => proposeRectangularCutPlan({ ...input, surprise: true }), { code: 'CUT_PLAN_INPUT_INVALID' });
});

test('mixed geometry returns independent remainder candidates without counting kerf or margins', () => {
  const plan = proposeRectangularCutPlan({
    sheets:[{materialId:material,widthMm:100,lengthMm:100,quantity:1}], offcuts:[], marginMm:2, kerfMm:2,
    parts:[{partId:'A',materialId:material,widthMm:40,lengthMm:60,quantity:1},
      {partId:'B',materialId:material,widthMm:25,lengthMm:30,quantity:1}]
  });
  const sheet=plan.sheets[0];
  assert.equal(plan.status,'complete');
  assert.equal(sheet.remainderDisposition,'review');
  assert.ok(sheet.remainderCandidates.length >= 2);
  const overlap=(a,b)=>a.xMm<b.xMm+b.widthMm && a.xMm+a.widthMm>b.xMm
    && a.yMm<b.yMm+b.lengthMm && a.yMm+a.lengthMm>b.yMm;
  const occupied=sheet.placements.map(p=>({...p,widthMm:p.occupiedWidthMm,lengthMm:p.occupiedLengthMm}));
  for (const [i,r] of sheet.remainderCandidates.entries()) {
    assert.ok(r.xMm>=2 && r.yMm>=2 && r.xMm+r.widthMm<=98 && r.yMm+r.lengthMm<=98);
    assert.equal(r.areaMm2,r.widthMm*r.lengthMm);
    assert.ok(occupied.every(p=>!overlap(r,p)));
    assert.ok(sheet.remainderCandidates.slice(i+1).every(p=>!overlap(r,p)));
  }
  const full=proposeRectangularCutPlan({sheets:[{materialId:material,widthMm:100,lengthMm:100,quantity:1}],
    offcuts:[],parts:[{partId:'A',materialId:material,widthMm:85,lengthMm:100,quantity:1}]}).sheets[0];
  assert.equal(full.remainderDisposition,'scrap');
  assert.deepEqual(full.remainderCandidates,[]);
});

test('cut dialog adds and removes sizes and submits mixed geometry to the planner', async () => {
  const source=await readFile(new URL('../../apps/web/assets/app.mjs',import.meta.url),'utf8');
  const start=source.indexOf("document.querySelector('#wk-cut-plan')");
  const end=source.indexOf("content.querySelectorAll('[data-wk-timer]')",start);
  assert.ok(start>=0 && end>start);
  class Element {
    constructor(tag) { this.tag=tag; this.events={}; this.nodes=new Map(); this.children=[]; }
    addEventListener(name,fn) { this.events[name]=fn; }
    append(...items) { this.children.push(...items); }
    remove() { this.removed=true; }
    querySelector(s) { if(!this.nodes.has(s)) this.nodes.set(s,new Element(s)); return this.nodes.get(s); }
  }
  const row=(id)=>({id,fields:{id:{value:id},width:{value:'40'},length:{value:'60'},quantity:{value:'1'},rotate:{checked:false}},
    querySelector(s) { return this.fields[s.match(/"([^"]+)"/)[1]]; },
    remove() { rows.splice(rows.indexOf(this),1); } });
  const rows=[row('A')];
  const body=new Element('body'), trigger=new Element('button');
  const document={body,querySelector:()=>trigger,querySelectorAll:()=>[],createElement:tag=>new Element(tag)};
  let payload;
  const context={document,workshopMaterials:[{id:material,code:'A',name:'Acrylic'}],escapeHtmlSafe:String,
    showToast(){}, Blob, URL:{createObjectURL:()=> 'blob:synthetic'},
    FormData:class { get(key) { return ({materialId:material,sheetW:'100',sheetL:'100',sheetQty:'1',kerfMm:'0'})[key]; } },
    apiRequest:async (_url,options)=>{ payload=JSON.parse(options.body); const plan=proposeRectangularCutPlan(payload);
      return {...plan,previews:plan.sheets.map((_,i)=>renderRectangularCutPreviewSvg(plan,i)),dxfReviewFiles:[]}; } };
  runInNewContext(source.slice(start,end),context);
  trigger.events.click();
  const dialog=body.children[0].children[0], parts=dialog.querySelector('[data-cut-parts]');
  parts.querySelectorAll=()=>rows;
  parts.insertAdjacentHTML=()=>rows.push(row('B'));
  dialog.querySelector('[data-add-cut-part]').events.click();
  dialog.querySelector('[data-add-cut-part]').events.click();
  parts.events.click({target:{closest:()=>({closest:()=>rows[2]})}});
  rows[1].fields.width.value='25'; rows[1].fields.length.value='30';
  await dialog.querySelector('#wk-cut-form').events.submit({preventDefault(){},target:{}});
  assert.deepEqual(payload.parts.map(p=>[p.partId,p.widthMm,p.lengthMm,p.allowRotation]),[['A',40,60,false],['B',25,30,false]]);
  assert.ok(dialog.querySelector('#wk-cut-result').children.length>0);
});
