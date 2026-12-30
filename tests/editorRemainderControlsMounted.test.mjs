import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React, { act, createElement as h } from 'react';
import { JSDOM } from 'jsdom';
import { transformWithOxc } from 'vite';

const read = name => readFileSync(new URL('../src/' + name + '.jsx', import.meta.url), 'utf8');
const component = name => read('components/' + name).replace(/^import .*$/gm,'').replace(/export default (function )?/g,'$1');
const agent = read('components/SurveyAgentPanel');
const rail = read('SurveySpacesRail');
const menu = read('hooks/useAnnotationContextMenu');
function between(src, start, end) {
  const from = src.indexOf(start), to = src.indexOf(end,from + start.length);
  assert.ok(from >= 0 && to > from,start);
  return src.slice(from,to);
}
function button(src, label) {
  const index = src.indexOf(label);
  assert.ok(index > 0, label);
  return src.slice(src.lastIndexOf('<button',index),src.indexOf('</button>',index)+9);
}
// Mount real controls with stand-ins for positioning, drag sensors and
// preference stores. No agent calls, canvas or services run in these tests.
const { code } = await transformWithOxc([
  'import React,{useState,useMemo,useEffect,useLayoutEffect,useCallback,useRef} from '+JSON.stringify(import.meta.resolve('react'))+';',
  'import {pickSurveyRowItems,SURVEY_LIST_SEARCH_FROM,filterSurveyListItems} from '+JSON.stringify(new URL('../src/utils/surveyPickLists.js',import.meta.url).href)+';',
  `
  const Icon=()=>null, NoteStyleIcon=Icon, tip=()=>({}), useTooltip=()=>tip, useBackLayer=()=>{}, watchLightPopover=()=>()=>{};
  const useToolBarHidden=()=>useState(false), useToolBarCompact=()=>useState(false), usePinnedTools=()=>({visible:false}),
    useWorkspaces=()=>[], WORKSPACE_NAME_MAX=80, registerLightPopover=()=>()=>{};
  const pass=({children})=>children, Toggle=React.createContext(null);
  const Popover = { Root:({children,open,onOpenChange})=><Toggle.Provider value={{open,onOpenChange}}>{children}</Toggle.Provider>,
    Portal:pass, Trigger:({children})=>{const t=React.useContext(Toggle);return React.cloneElement(children,{onClick:()=>t.onOpenChange(!t.open)})},
    Content:({children})=>React.useContext(Toggle).open?<section>{children}</section>:null };
  const useSortable=()=>({}), useSensors=()=>[], useSensor=()=>null, useDropSettle=()=>()=>{}, dragGlide=()=>null,
    CSS={Translate:{toString:()=>''}}, DndContext=pass, SortableContext=pass, closestCenter=null,
    horizontalListSortingStrategy=null, restrictToHorizontalAxis=null, sortableKeyboardCoordinates=null,
    MouseSensor=null, TAB_LIFT_MS=160, useHeldTab=()=>({ lifted() {}, meant: () => null }), KeyboardSensor=null, TouchSensor=null, CALM_STRIP_AUTO_SCROLL=false,
    useTabOverflow=({ids})=>({visible:ids.slice(0,2),hidden:ids.slice(2)}),
    ListItemContextMenu=({items})=>items.map(it=><button key={it.label} onClick={it.onClick}>{it.label}</button>),
    SectionIconButton=({label,nothingToSelect,onClick})=><button disabled={nothingToSelect} onClick={onClick}>{label}</button>;
  `,
  component('ToolbarsMenu'), component('ToolbarOverflowMenu'),component('SurveyPickList'),component('SurveyOverflowRow'),component('SurveyModuleTabs'),
  'export {ToolbarOverflowMenu,SurveyOverflowRow,SurveyModuleTabs};',
  'export function PhoneList({content,requestClose}) { const shownKind="categories"; return (',
  between(read('mobile/MobileSurveyRail'), '<SurveyPickList', '/>') + '/>);}',
  agent.match(/const NOTE_STYLE_KEY = .*;/)[0],
  between(agent,'const readNoteStyle =','const canHandsFree'),
  'export function Agent({entry,answerChoice,thinking=false,setLearnedOpen}) {const [noteStyle,setNoteStyle]=useState(readNoteStyle);',
  between(agent,'const toggleNoteStyle =','const push ='),
  'return <>',
  button(agent,'aria-label="Learned"'),button(agent,'data-note-style={'),
  between(agent,'{entry.choice.options.map((o)', '</div>'),
  '</>;}',
  'export function Rail({mobileMode,phone,categoriesForModule,setCategorySelectModeActive,setSelectedCategories}) { const [trackingFilter,setTrackingFilter]=useState({});return <>',
  rail.slice(rail.lastIndexOf('<SectionIconButton', rail.indexOf('nothingToSelect={categoriesForModule.length === 0}')),
    rail.indexOf('/>',rail.indexOf('nothingToSelect={categoriesForModule.length === 0}'))+2),
  between(rail,'<div\n                              className={`survey-tracking-filters','</div>') + '</div></>;}',
  'export function Quick({layout}) { const QUICK_ACTION_ICONS={}, tipFor=()=>({}),onMouseHover=()=>()=>{};return (',
  between(menu,'<div role="group" aria-label="Edit"','</div>') + '</div>);}',
].join('\n'),'EditorControls.jsx',{lang:'jsx'});
const built = code.replaceAll('"react/jsx-runtime"',JSON.stringify(import.meta.resolve('react/jsx-runtime')));
const ui = await import('data:text/javascript;base64,' + Buffer.from(built).toString('base64'));
async function mount(t) {
  const {window} = new JSDOM('<main></main>', {url:'http://localhost/',pretendToBeVisual:true});
  const globals = {window,document:window.document,IS_REACT_ACT_ENVIRONMENT:true,requestAnimationFrame:window.requestAnimationFrame.bind(window),cancelAnimationFrame:window.cancelAnimationFrame.bind(window)};
  const before = Object.getOwnPropertyDescriptors(globalThis);
  Object.assign(globalThis,globals);
  const {createRoot} = await import('react-dom/client');
  const root = createRoot(document.querySelector('main'));
  t.after(async()=>{
    await act(async()=>root.unmount());
    window.close();
    for(const name in globals) if(before[name]) Object.defineProperty(globalThis,name,before[name]); else delete globalThis[name];
  });
  const get = s=>document.querySelector(s);
  const click = s=>act(async()=>{ const target = typeof s==='string'?get(s):s; assert.ok(target,String(s));target.click();});
  const label = text=>Array.from(document.querySelectorAll('button:not([data-measure-tab])')).find(b=>b.textContent.trim()===text);
  const show = (name,props)=>act(async()=>root.render(h(ui[name],props)));
  return {show,click,label,get};
}

test('agent choices use All, None and Other for three pages and Both or Neither for two',async t=>{
  const {show,click,label} = await mount(t);
  const options = [1,2,3].map(page=>({id:String(page),page,sheet:'Level '+page}));
  const answers=[];
  const props={entry:{choice:{options}},answerChoice:(_,answer)=>answers.push(answer)};
  await show('Agent',props);
  for (const name of ['All','None','Other']) await click(label(name));
  assert.deepEqual(answers,[{pick:options},{none:true},{other:true}]);
  await show('Agent',{...props,thinking:true});
  for (const name of ['All','None','Other']) assert.ok(label(name).disabled);
  await show('Agent',{...props,entry:{choice:{options:options.slice(0,2)}}});
  assert.ok(label('Both') && label('Neither') && !label('None'));
});

test('Learned opens, notes persist across remounts and still toggle when storage fails',async t=>{
  const {show,click,get} = await mount(t);
  let opened=false;
  const props={entry:{choice:{options:[]}},setLearnedOpen:v=>{opened=v;}};
  await show('Agent',props);
  await click('[aria-label="Learned"]');
  assert.equal(opened,true);
  await click('[aria-label="Notes as sentences"]');
  assert.equal(window.localStorage.getItem('survey.agent.noteStyle'),'bullets');
  await show('Agent',{...props,key:'again'});
  await click('[aria-label="Notes as bullets"]');
  assert.equal(window.localStorage.getItem('survey.agent.noteStyle'),'sentences');
  window.Storage.prototype.setItem=()=>{throw new Error('full');};
  await click('[data-note-style]');
  assert.ok(get('[aria-label="Notes as bullets"]'));
});

for(const phone of [true,false]) {
  test((phone?'phone':'desktop')+' module and category controls route the selected IDs and toggle filters independently', async t=>{
    const {show,click,get,label}=await mount(t);
    const modules=Array.from({length:5},(_,i)=>({id:'m'+i,name:'Long module label '+i}));
    let selected, mode=false;
    await show(phone?'PhoneSurveyModuleTabs':'SurveyModuleTabs',{modules,activeId:'m0',onSelect:id=>{selected=id;}});
    assert.equal(get('[data-survey-module-tab="m0"]').getAttribute('aria-selected'),'true');
    if(!phone) await click('[aria-label="3 more modules"]');
    await click(phone?'[data-survey-module-tab="m4"]':label(modules[4].name));
    assert.equal(selected,'m4');
    await show('Rail',{mobileMode:phone,phone,categoriesForModule:[1,2],setCategorySelectModeActive:v=>{mode=v;},setSelectedCategories:v=>{selected=v;}});
    await click(label('Select'));
    assert.ok(mode);
    assert.deepEqual(selected,{});
    for(const key of ['mine','dueSoon','overdue','hideDone','mine']) await click('[data-tracking-filter="'+key+'"]');
    assert.deepEqual(Array.from(document.querySelectorAll('[data-tracking-filter]'),el=>el.getAttribute('aria-pressed')),['false','true','true','true']);
  });
}

test('toolbar toggles, Escape focus and More settings with a live nested button',async t=>{
  const {show,click,get,label}=await mount(t);
  await show('ToolbarsMenu',{renderButton:({ref,onClick})=>h('button',{ref,onClick},'Open')});
  await click(label('Open'));
  await click('[data-toolbars-compact]');
  assert.equal(get('[data-toolbars-compact]').getAttribute('aria-checked'),'true');
  await click('[data-toolbars-tool-bar]');
  assert.equal(get('[data-toolbars-compact]'),null);
  await act(async()=>document.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape'})));
  assert.equal(document.activeElement,label('Open'));
  assert.equal(get('[role="dialog"]'),null);
  let count=0;
  await show('ToolbarOverflowMenu',{items:[{id:'style',label:'Line',node:h('button',{onClick:()=>count++},'Change')}]});
  await click('[aria-label="More settings"]');
  await click(label('Change'));
  assert.equal(count,1);
  await show('ToolbarOverflowMenu',{items:[]});
  assert.equal(get('[data-toolbar-more]'),null);
});

test('All opens the full list and picking an overflow item closes it',async t=>{
  const {show,click,get,label}=await mount(t);
  const items=Array.from({length:12},(_,i)=>({id:String(i),label:'Entry '+i}));
  let picked;
  await show('SurveyOverflowRow',{items,sections:[{id:'s',items}],renderItem:i=>h('span',{key:i.id},i.label),onPickFromList:i=>{picked=i.id;}});
  await click('[aria-label="All 12 items"]');
  await click(label('Entry 11'));
  assert.equal(picked,'11');
  assert.equal(get('[role="listbox"]'),null);
  const actions=[];
  await show('PhoneList',{content:{title:'Categories',sections:[{id:'section',items}],onPick:(item,section)=>actions.push([item.id,section.id])},
    requestClose:()=>actions.push('close')});
  await click(label('Entry 10'));
  assert.deepEqual(actions,[['10','section'],'close']);
});

test('Edit is an accessible quick action group, not a separate edit command',async t=>{
  const {show,click,get}=await mount(t);
  const hits=[];
  const quick=['copy','delete'].map(key=>({key,label:key,disabled:key==='delete',onClick:()=>hits.push(key)}));
  await show('Quick',{layout:{quick}});
  assert.ok(get('[role="group"][aria-label="Edit"]'));
  for(const key of ['copy','delete']) await click('[data-menu-key="'+key+'"]');
  assert.deepEqual(hits,['copy']);
});
