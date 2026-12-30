import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { moveItem, moveItemById } from '../src/reorder/flatReorderUtils.js';
import { getAnnotationGroupId, getCalloutGroupId } from '../src/utils/annotationGroups.js';
import { resolveLayerId, DEFAULT_LAYER_ID } from '../src/utils/layers.js';
import { resolveMenuTargets, sameMenuTargets } from '../src/utils/selectionRemap.js';
import { canFlipMark, FLIP_MENU_ROWS } from '../src/utils/flipMarks.js';
import { canCopyMarkFormat } from '../src/utils/markFormat.js';
import { isUserLocked } from '../src/lib/collab/permissionScope.js';

const read = file => readFileSync(new URL('../src/' + file + '.jsx', import.meta.url), 'utf8');
const menu = read('hooks/useAnnotationContextMenu');
const rail = read('SurveySpacesRail');
const spaces = read('sidebar/SpacesPanel');
function section(src, from, end) {
  const a = src.indexOf(from), b = src.indexOf(end, a + from.length);
  assert.ok(a >= 0 && b > a, from);
  return src.slice(a, b);
}
// Exercise the same functions the JSX uses. Stand in for the viewer's
// actual mutation callbacks to check arguments without saving a document.
function compile(source, bindings) {
  return Function(...Object.keys(bindings), '"use strict";\n' + source)(...Object.values(bindings));
}
function rows(t, options = {}) {
  const { window } = new JSDOM('<input data-props-subject value="old"><aside data-properties-panel="true"><input data-props-subject value="Door"><textarea data-props-note>Check again</textarea></aside>');
  t.after(() => window.close());
  const calls = [], spy = key => (...args) => calls.push([key, ...args]);
  const ctx = { pageNumber: 2, annotationIndex: 0, annotationTargetId: 'a' };
  const objects = ['a','b'].map(id => ({ type: 'rect', data: { id } }));
  const bindings = {
    mobileMode: false, isFeatureOn: () => true, ctx, annotationContextMenu: ctx, annotationsByPageRef: { current: { 2: { objects } } },
    getAnnotationGroupId, getCalloutGroupId, isUserLocked, resolveLayerId, resolveMenuTargets, sameMenuTargets, canFlipMark, FLIP_MENU_ROWS, canCopyMarkFormat,
    layerState: { layers: [{ id: DEFAULT_LAYER_ID, name: 'Base', visible: true }, { id: 'two', name: 'Office', visible: false }] },
    document: window.document, requestAnimationFrame: f => f(), setPropertiesPanelOpen: spy('open'), setPendingSvgSelection: ({ tick, ...what }) => { assert.ok(tick > 0); calls.push(['pick', what]); },
    moveSelectionToLayer: spy('layer'), groupSelection: spy('group'), ungroupSelection: spy('ungroup'), flipSelection: spy('flip'),
    markFormat: null, copyMarkFormat: spy('copy'), pasteMarkFormat: spy('paste'), closeAnnotationContextMenu: spy('close'),
    ...options,
  };
  const build = compile([
    section(menu,'const subjectEditOn =','return createPortal('),
    section(menu,'const targetFree =','// UX: each separator'),
    section(menu,'const focusPanelBox =','// Owner ruling 2026-09-28'),
    section(menu,'const groupMenuItems =','\n    };') + '};',
    'return { subjectItems, layerItems, groupMenuItems, flipItems, formatItems };',
  ].join('\n'), bindings);
  // The phone's menu runs a row, or a row of its submenu, by key.
  const pick = (items, key) => compile(section(menu, 'const pickMarkMenuItem =', 'const mobileTitle') + 'return pickMarkMenuItem;', {
    phoneMarkRows: items.map((it) => ({ ...it, ...(it.submenu ? { more: it.submenu } : {}) })),
  })(key);
  return { ...build, objects, document: window.document, calls, pick };
}

test('Edit subject selects the live input, Edit note puts the caret last, phone omits both', t => {
  const { subjectItems, document, calls } = rows(t);
  const [subject,note] = subjectItems([0]);
  subject.onClick();
  assert.equal(document.activeElement.value, 'Door');
  assert.deepEqual([document.activeElement.selectionStart, document.activeElement.selectionEnd],[0,4]);
  note.onClick();
  assert.deepEqual([document.activeElement.selectionStart, document.activeElement.selectionEnd],[11,11]);
  // DELIBERATE ASSERTION CHANGE (KAL-1053): the mark is picked first. With the
  // Hand it was not, so the panel had nothing to show and the row did nothing.
  const pick = ['pick', { pageNumber: 2, annotationIndices: [0], surveyMarkerIds: [], exclusive: true }];
  assert.deepEqual(calls, [pick,['open', true],['close'],pick,['open', true],['close']]);
  assert.deepEqual(rows(t, {mobileMode:true}).subjectItems([0]), []);
});

test('group and ungroup preserve page and indices, skip singletons, marker groups and disabled rollouts', t => {
  const { objects, groupMenuItems, calls } = rows(t);
  const pick = { indices: [0,1] };
  assert.equal(groupMenuItems([objects[0]])[0].onClick, undefined);
  assert.equal(groupMenuItems(objects, { hasMarkers: true })[0].disabled, true);
  groupMenuItems(objects,pick)[0].onClick();
  for (const obj of objects) obj.data.groupId = 'one';
  const group = groupMenuItems(objects,pick);
  assert.equal(group[0].label, 'Ungroup');
  group[0].onClick();
  assert.deepEqual(calls, [['group',2,[0,1],[]],['close'],['ungroup',2,[0,1],[]],['close']]);
  // A locked mark keeps its group, so a locked group's Ungroup is greyed.
  for (const obj of objects) obj.data.lockedBy = 'me';
  assert.equal(groupMenuItems(objects,pick)[0].disabled, true);
  assert.deepEqual(rows(t,{ isFeatureOn: () => false }).groupMenuItems(objects,pick), []);
});

test('layer and flip submenus run from the phone menu and keep disabled or locked targets inactive', t => {
  const { objects, layerItems, flipItems, pick: run, calls } = rows(t);
  const pick = { indices:[0] };
  const items = [...layerItems(pick), ...flipItems(pick)];
  assert.deepEqual(items.map(it=>it.label), ['Move to layer','Flip']);
  const subs = items.flatMap(it => it.submenu);
  assert.equal(subs[0].onClick, undefined);
  assert.deepEqual(subs.slice(1).map(it=>it.label), ['Office (hidden)','Horizontal','Vertical']);
  for (const item of subs) run(items, item.key);
  assert.deepEqual(calls.filter(c => c[0] !== 'close'), [['layer',2,pick,'two'],['flip',2,pick,'horizontal'],['flip',2,pick,'vertical']]);
  objects[0].data.lockedBy = 'someone';
  assert.ok(flipItems(pick).every(it => it.disabled && it.submenu.every(sub => sub.disabled && !sub.onClick)));
});

test('Paste format requires a captured style and targets the original page and selection', t => {
  const pick = { indices:[0] };
  assert.equal(rows(t).formatItems(pick)[1].onClick, undefined);
  const { formatItems, calls } = rows(t,{ markFormat: { stroke: 'blue' } });
  formatItems(pick)[1].onClick();
  assert.deepEqual(calls,[['paste',2,pick],['close']]);
});

test('drag end reorders only the intended space or category and ignores stale drops', () => {
  const ids = ['a','b','c'], items = ids.map(id => ({id}));
  let order = ids, editable = false;
  const calls = [];
  const drop = compile(section(spaces,'const handleSpaceReorder =','const handleSpaceDragStart')+'return handleSpaceReorder;', {
    moveItem, useCallback: fn=>fn, spaces: items, orderedSpaces: items, requireSpaceManagement: () => editable,
    setOptimisticSpaceIds: fn => { order = fn(order); }, onReorderSpaces: (...args) => calls.push(args),
  });
  drop('a','c');
  editable = true;
  drop('a','gone');
  assert.deepEqual(calls,[]);
  drop('a','c');
  assert.deepEqual(calls,[[0,2]]);
  assert.deepEqual(order,['b','c','a']);
  const steps = [];
  let markers = {a:{},b:{},c:{},other:{surveyMarkerOrder:9}};
  const move = compile(section(rail,'const reorderSurveyMarkersInCategory =','}, [checkpointSurveyAnswer, setSurveyMarkers]);') +
    '}, [checkpointSurveyAnswer, setSurveyMarkers]); return reorderSurveyMarkersInCategory;', {
    moveItemById, useCallback: fn=>fn, setSurveyMarkers: fn=>{ markers = fn(markers); }, checkpointSurveyAnswer: (...args) => steps.push(args),
  });
  move(items, 'a', 'gone');
  assert.deepEqual(steps, []);
  assert.deepEqual(markers.a,{});
  move(items,'a','c');
  assert.deepEqual([...ids,'other'].map(id=>markers[id].surveyMarkerOrder),[3,1,2,9]);
  // One Undo step for the whole category (KAL-971).
  assert.deepEqual(steps, [['a', 'reorder', ['b', 'c', 'a']]]);
});

test('item Select all, Clear, Move and Copy preserve the other category', () => {
  const actions = section(rail.slice(rail.indexOf('Item selection actions')), 'onToggleAll={() => {', 'onDelete={() => {');
  const categorySurveyMarkers = [{id:'a'},{id:'b'}];
  let selected = {other:{x:true}};
  const calls = [];
  for (const allItemsSelected of [false,true]) {
    const vars = {category:{id:'here'}, categorySurveyMarkers, allItemsSelected, setSelectedItemsInCategory: fn=>{selected=fn(selected);} };
    compile(section(actions,'const newSelection', '}}'), vars);
    assert.deepEqual(selected, {other:{x:true},here:allItemsSelected ? {} : {a:true,b:true}});
    if (!allItemsSelected) for(const method of ['Move','Copy']) {
      const handler = section(actions, 'on'+method+'={', '}\n').split('={')[1];
      compile('return '+handler, { ...vars, selectedItemsForCategory: selected.here, setMarkerTransfer: arg=>calls.push(arg) })();
    }
  }
  assert.deepEqual(calls,['move','copy'].map(mode=>({mode, ids:['a','b'],categoryId:'here'})));
});

test('Open Excel uses the web URL first, protects either new tab and does not log Graph links', async () => {
  const menu = section(rail, 'className="survey-marker-export-compact-menu"', 'Open Excel');
  const fn = section(menu, 'async () => {', '\n                            }}') + '}';
  const web = 'https://example.invalid/workbook', url = 'https://example.invalid/direct?sig=synthetic';
  for (const mode of ['web','download','desktop','failed','signed out','local','missing']) {
    const calls = [], notices = [], logs = [];
    const excelPath = mode === 'local' ? '/Users/synthetic/file.xlsx' : '/Documents/synthetic.xlsx';
    const desktop = { getHomeDir: async () => '/Users/synthetic', listDir: async () => [], fileExists: async () => mode === 'local',
      openExternal: async () => { throw Error(url); }, openPath: async path => { calls.push([path]); return ''; } };
    const graphClient = { api: path => ({ get: async () => {
      assert.equal(path, '/me/drive/root:' + excelPath);
      if (mode === 'failed') throw Error(url);
      return { webUrl:mode === 'download' ? null : web, '@microsoft.graph.downloadUrl':url };
    } }) };
    let closed = false;
    const open = compile('return '+fn,{
      window: { open: (...args)=>calls.push(args), electronAPI: ['desktop','local'].includes(mode) ? desktop : undefined },
      selectedTemplate: { linkedExcelPath: mode === 'missing' ? '' : excelPath, isOneDrive: mode !== 'local' },
      console: new Proxy({}, { get: ()=>(...args)=>logs.push(args) }), setShowExportMenu: b => {closed=!b;},
      showToast: text=>notices.push(text), graphClient: mode === 'signed out' ? null : graphClient,
    });
    await open();
    assert.ok(closed);
    assert.deepEqual(logs,[]);
    assert.ok(!JSON.stringify(notices).includes(url));
    if (['failed','signed out','missing'].includes(mode)) {
      assert.equal(notices.length,1);
      assert.deepEqual(calls,[]);
    } else assert.deepEqual(calls,mode === 'local' ? [[excelPath]] : [[mode === 'download' ? url : web, '_blank','noopener,noreferrer']]);
  }
});

test('new Excel workbook keeps the folder and template, existing workbook never carries a folder', async () => {
  const code = section(read('components/SheetSyncButton'), 'const link = useCallback((title, provider', '// The folders');
  const ids = { documentId:'doc', templateId:'temp' }, layoutInput = { layout:'custom' };
  const link = compile(code+'return link;', { ids, layoutInput, useCallback: f=>f, run: (_,fn)=>fn(), apply:v=>v,
    sheetSyncCall:(action, args)=>[action,args] });
  const folder = {id:'folder'};
  const expected = {...ids, ...layoutInput, title:'Project', provider:'msgraph'};
  assert.deepEqual(await link('Project','msgraph',folder),['link',{...expected,folder}]);
  assert.deepEqual(await link('Project','msgraph',folder,'synthetic'),['link',{...expected,fileLink:'synthetic'}]);
});

test('Create category targets the chosen template and module, Rename focuses only the matching input', t => {
  const calls = [];
  const empty = rail.slice(rail.indexOf('No categories in this module.'));
  const action = section(empty, 'if (!selectedTemplate?.id', '}}');
  for (const selectedModuleId of [null,'second']) {
    compile(action, { selectedModuleId, selectedTemplate:{id:'template'}, onRequestCreateTemplate: arg=>calls.push(arg), showToast:()=>calls.push('warn') });
  }
  assert.deepEqual(calls,['warn',{mode:'edit',templateId:'template',moduleId:'second',startAddingCategory:true}]);
  const { window } = new JSDOM('<input data-survey-marker-name-input="a"><input data-survey-marker-name-input="b" value="Office">');
  t.after(()=>window.close());
  const rename = rail.split('\n').find(line=>line.includes("label: 'Rename'") && line.includes('data-survey-marker-name-input'));
  const handler = section(rename,'canModifySurveyMarkerItem', ' },') + ' }';
  for (const allowed of [false,true]) {
    const item = compile('return '+handler, { listContextMenu:{ id:'a',fieldId:'b'}, canModifySurveyMarkerItem:()=>allowed,
      afterMenuCloses:fn=>fn(), CSS:{escape:String}, document:window.document });
    if (!allowed) assert.equal(item, false);
    else {
      item.onClick();
      assert.equal(window.document.activeElement.value,'Office');
      assert.equal(window.document.activeElement.selectionEnd,6);
    }
  }
});

test('multiline paste content keeps hard breaks and width for new and existing boxes',async()=>{
  const {buildNewTextCommitJSON,buildExistingTextCommitJSON} = await import('../src/utils/textEditCommit.js');
  const text='North door\n\nEast hall';
  const first=buildNewTextCommitJSON({text,left:12,top:20,innerWrapWidth:148,naturalInnerHeight:72,lineCount:3,maxLineWidth:115});
  const next=buildExistingTextCommitJSON({original:first,text:text+'\nWest',lineCount:4,naturalInnerHeight:110});
  assert.equal(first.text,text);
  assert.equal(next.text,text+'\nWest');
  assert.equal(next.width,first.width);
  assert.ok(next.height>first.height);
});

test('a delayed annotation write for A cannot replace edits on newly opened B',async t=>{
  const {openAnnotationDoc}=await import('../src/services/annotationDocSync.js');
  const Y = await import('yjs');
  const held = Promise.withResolvers(), waiting = Promise.withResolvers(), sent=[];
  const supabase = { from(table) {
    const query = { then:resolve=>resolve({data:[]}), maybeSingle:async()=>({data:null}) };
    for(const method of ['select','eq','gt','order','limit']) query[method]=()=>query;
    return {select:()=>query,upsert:async()=>({error:null}),insert:row=>({select:()=>({single:async()=>{
      sent.push(row.document_id);
      if(row.document_id==='first'){waiting.resolve();await held.promise;}
      return {data:{seq:1},error:null};
    }})})};
  }};
  const open=documentId=>openAnnotationDoc({documentId,actorUserId:'actor',clientId:documentId,supabase,
    enableLocal:false,enableRealtime:false,doc:new Y.Doc()});
  const a=await open('first');
  t.after(async()=>{held.resolve();await a.destroy();});
  const mark=id=>({1:{objects:[{type:'path',pageNumber:1,data:{id}}]}});
  a.applyByPage(mark('from-A'));
  await waiting.promise;
  const b=await open('second');
  t.after(()=>b.destroy());
  b.applyByPage(mark('from-B'));
  await b.drain();
  held.resolve();
  await a.drain();
  assert.deepEqual(sent,['first','second']);
  assert.equal(b.getByPage()[1].objects[0].data.id,'from-B');
  assert.equal(a.getByPage()[1].objects[0].data.id,'from-A');
});
