import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { act, createElement as h } from 'react';
import * as React from 'react';
import * as runtime from 'react/jsx-runtime';
import { createRoot } from 'react-dom/client';
import { transformWithOxc } from 'vite';
import * as colors from '../src/utils/userColors.js';
import * as identity from '../src/components/presenceIdentity.js';
import * as shared from '../src/services/sharedTemplates.js';
import * as activity from '../src/projectItems/projectActivity.js';
import * as items from '../src/projectItems/projectItems.js';
import * as suiteApps from '../src/suite/suiteApps.js';
import * as access from '../src/projectAccess/projectAccess.js';

// Use the real components and state. Resolve only local models, replacing
// network clients and shell widgets so no test can contact a service.
async function load(file, deps) {
  const source = readFileSync(new URL('../src/' + file + '.jsx', import.meta.url), 'utf8');
  const { code } = await transformWithOxc(source, file + '.jsx', { lang: 'jsx' });
  // What a screen reader hears while it works, the button's words else.
  const busy = { default: ({ busy: on, doing, children }) => (on ? doing : children) };
  const mocks = { react: React, 'react/jsx-runtime': runtime, './BusyLabel': busy, '../components/BusyLabel': busy, ...deps };
  const js = code
    .replace(/^import\s+['"][^'"]+\.css['"];?$/gm, '')
    .replace(/^import\s+([^;]+?)\s+from\s+['"]([^'"]+)['"];?/gm, (_, names, path) => {
      const binding = names.startsWith('{') ? names.replace(/\s+as\s+/g, ': ') : '{default: ' + names + '}';
      return 'const ' + binding + ' = deps[' + JSON.stringify(path) + '] || {};';
    })
    .replace(/^export async function /gm, 'async function ')
    .replace(/^export default /gm, 'out.default = ')
    .replace(/^export function (\w+)/gm, 'const $1 = out.$1 = function $1');
  const out = {};
  new Function('deps', 'out', js)(mocks, out);
  return out;
}

function mount(t, phone) {
  const dom = new JSDOM('<main></main>', {url:'https://survey.invalid'});
  Object.defineProperty(dom.window, 'innerWidth', { value: phone ? 390 : 1440 });
  const before = Object.getOwnPropertyDescriptors(globalThis);
  const globals = { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true };
  for (const [key,value] of Object.entries(globals)) Object.defineProperty(globalThis,key,{value,configurable:true});
  const root = createRoot(document.querySelector('main'));
  t.after(async () => {
    await act(async () => root.unmount());
    dom.window.close();
    for (const key of Object.keys(globals)) {
      if (before[key]) Object.defineProperty(globalThis,key,before[key]);
      else delete globalThis[key];
    }
  });
  return (Component,props) => act(async () => root.render(h(Component,props)));
}
const project = {id:'f1100000-1000-4000-b000-000000000001', name:'West'};
const click = node => act(async () => node.click());
const query = s => document.querySelector(s);
const button = name => [...document.querySelectorAll('button')].find(n=>n.textContent===name);
const dialog = ({title,children,footer})=>h('section',null,h('h2',null,title),children,footer);
const shell = { Avatar:()=>null, EmptyState:()=>null, Icon:()=>null };

for (const phone of [true,false]) {
  const mode=phone?'Phone':'Web';
  test(mode+' Project activity loads every tied timestamp across a full page and retries errors',async t=>{
    const render=mount(t,phone);
    const rows=Array.from({length:activity.ACTIVITY_PAGE+3},(_,i)=>({
      id:String(400-i), actor_id:'me', action:'document_added',subject_name:'Plan '+i,
      created_at:i===activity.ACTIVITY_PAGE+2?'2026-03-14T14:59:00Z':'2026-03-14T15:00:00Z',
    }));
    let fail=false;
    const supabase={from(table){
      assert.equal(table,'project_events');
      let available=rows, limit;
      return {
        select(){return this;},
        eq(key,value){assert.equal(key,'project_id'); assert.equal(value,project.id); return this;},
        order(){return this;},
        limit(n){limit=n;return this;},
        lt(field,value){available=rows.filter(r=>r[field]<value);return this;},
        or(filter){
          const last=rows[activity.ACTIVITY_PAGE-1];
          assert.equal(filter,'created_at.lt.'+last.created_at+',and(created_at.eq.'+last.created_at+',id.lt.'+last.id+')');
          available=rows.filter(r=>r.created_at<last.created_at||(r.created_at===last.created_at&&r.id<last.id));
          return this;
        },
        then(resolve){resolve(fail?{error:{message:'offline'}}:{data:available.slice(0,limit)});},
      };
    }};
    const Panel=(await load('projectItems/ProjectActivityPanel',{
      '../hooks/useLoadAgainWhenBack.js':await import('../src/hooks/useLoadAgainWhenBack.js'),
      '../home/HubShell':shell, '../components/Skeleton.jsx':{ListRowsSkeleton:()=>null}, '../components/presenceIdentity.js':{presenceInitials:()=>''},
      '../supabaseClient':{supabase,isSupabaseAvailable:()=>true}, './projectActivity.js':activity,'./projectItems.js':items,
    })).default;
    await render(Panel,{project,phone});
    const labels=()=>[...document.querySelectorAll('[data-activity-event]')].map(n=>n.querySelector('.project-activity__text').textContent);
    assert.equal(labels().length,activity.ACTIVITY_PAGE);
    fail=true;
    await click(query('[data-activity-more]'));
    assert.ok(query('[role=alert]'));
    assert.equal(labels().length,activity.ACTIVITY_PAGE);
    fail=false;
    await click(query('[data-activity-more]'));
    assert.deepEqual(labels(),rows.map(r=>'Teammate added '+r.subject_name));
    assert.equal(query('[role=alert]'),null);
    assert.equal(query('[data-activity-more]'),null);
  });

  test(mode+' Project Files: a section each for Walkthru walks and Plot drawings, always, with import and failure',async t=>{
    const render=mount(t,phone);
    let reply=()=>({rows:[{id:'b',name:'Drawing B',jobId:'job-b',hasFile:true},{id:'c',name:'Old job',jobId:'job-c',hasFile:false}],error:false});
    const Files=(await load('projectItems/ProjectAppFiles',{
      '../supabaseClient.js':{supabase:{}},'../featureFlags.js':{releaseChannel:()=>'nightly'},'../suite/suiteApps.js':suiteApps,
      '../suite/projectWalks.js':{projectWalkUrl:(_c,p,w)=>'https://walkthru.kalvoe.com/?walk='+w+'&project='+p},
      '../suite/plotImports.js':{listPlotImports:async()=>reply(),plotImportLabel:row=>(row.hasFile?'Import source PDFs':null)},
      '../home/HubShell':shell,'../components/Skeleton.jsx':{Skeleton:({label,children})=>h('div',{'data-loading':label},children),SkeletonBlock:()=>null},
      '../components/Tooltip':{useTooltip:()=>text=>({'data-tip':text})},
      '../utils/disabledReasonToast.js':{activateOrExplain:(reason,run)=>{if(!reason)run();}},
      '../hooks/useLoadAgainWhenBack.js':await import('../src/hooks/useLoadAgainWhenBack.js'),'../utils/failureWords.js':{failureWords:text=>text+'.'},'../utils/searchText.js':{searchKey:text=>text.toLowerCase()},
      './ProjectWalkthruPanel.jsx':{WalkDetails:({walk})=>h('p',null,'Folders of '+walk.name)},
    })).default;
    const section=name=>query('section[aria-label="'+name+'"]');
    const inRow=(id,name)=>[...query('[data-app-file='+id+']').querySelectorAll('a,button')].find(n=>n.textContent===name);
    const walk=[], plot=[];
    let finish;
    const walks={walks:[{id:'w',name:'Walk A'}],loading:false,error:null,reload:async()=>{}};
    const props={project,walks,canEdit:true,onImportWalk:(row,p)=>{walk.push([row.id,p.id]);return new Promise(r=>{finish=r;});},onImportPlot:async row=>{plot.push(row.id);throw new Error('down');}};
    await render(Files,props);
    assert.deepEqual([...document.querySelectorAll('h3')].map(x=>x.textContent),['Walkthru walks1','Plot drawings2']);
    assert.match(inRow('w','Open in Walkthru').href,/walk=w/);
    assert.match(inRow('b','Open in Plot').href,/job-b/);
    // A walk's name opens its photos, recordings and notes.
    await click(inRow('w','Walk A'));
    assert.match(section('Walkthru walks').textContent,/Folders of Walk A/);
    // Busy: this row says so, the others wait.
    await click(inRow('w','Import'));
    assert.deepEqual(walk,[['w',project.id]]);
    assert.equal(inRow('w','Importing…').disabled,true);
    assert.equal(inRow('b','Import').disabled,true);
    await act(async()=>finish());
    // A failed import is told on its own row.
    await click(inRow('b','Import'));
    assert.deepEqual(plot,['b']);
    assert.match(query('[data-app-file=b] [role=alert]').textContent,/Could not import this Plot drawing/);
    // A job with no file online is off and says why.
    assert.equal(inRow('c','Import').getAttribute('aria-disabled'),'true');
    assert.match(inRow('c','Import').getAttribute('data-tip'),/not online/);
    await click(inRow('c','Import'));
    assert.deepEqual(plot,['b']);
    // The heading's search box filters these too.
    await render(Files,{...props,query:'drawing'});
    assert.match(section('Walkthru walks').textContent,/No Walkthru walks match your search/);
    assert.equal(query('[data-app-file=c]'),null);
    // A viewer looks but does not import.
    await render(Files,{...props,canEdit:false});
    assert.match(inRow('w','Import').getAttribute('data-tip'),/Viewers can look/);
    // Loading and failed never say "yet"; empty does.
    reply=()=>({rows:[],error:true});
    await render(Files,{...props,project:{id:'other',name:'Other'},walks:{...walks,walks:[],loading:true}});
    assert.ok(section('Walkthru walks').querySelector('[data-loading]'));
    assert.match(section('Plot drawings').textContent,/Could not load the Plot drawings/);
    assert.doesNotMatch(query('main').textContent,/yet|Drawing B/);
    reply=()=>({rows:[],error:false});
    await click(button('Try again'));
    await render(Files,{...props,project:{id:'other',name:'Other'},walks:{...walks,walks:[]}});
    assert.match(section('Walkthru walks').textContent,/No Walkthru walks in this project yet\./);
    assert.match(section('Plot drawings').textContent,/No Plot drawings in this project yet\./);
  });

  test(mode+' Role guide cells reflect the permission matrix and Done closes',async t=>{
    const render=mount(t,phone);
    let done=0;
    const guide=(await load('projectAccess/ProjectSettings',{'../components/DialogCard.jsx':{default:dialog},'../home/HubShell':shell,'./projectAccess.js':access,'../utils/collaboratorRoles.js':{roleNamesHighToLow:()=>['Owner','Editor','Commenter','Viewer']}})).RoleGuideDialog;
    await render(guide,{onClose:()=>done++});
    assert.equal(query('h2').textContent,'What can each role do?');
    assert.deepEqual([...document.querySelectorAll('thead th')].map(n=>n.textContent),['Owner','Editor','Commenter','Viewer']);
    const labels=[...document.querySelectorAll('tbody [aria-label]')].map(n=>n.getAttribute('aria-label'));
    assert.deepEqual(labels,access.ROLE_GUIDE.flatMap(r=>[r.owner,r.editor,r.commenter,r.viewer].map(v=>v?'Yes':'No')));
    assert.ok(labels.includes('Yes')&&labels.includes('No'));
    await click(button('Done'));
    assert.equal(done,1);
  });

  test(mode+' Project export defaults to Current, routes sends only with files',async t=>{
    const render=mount(t,phone), sends=[];
    const Export=(await load('home/ProjectExportDialog',{
      '../components/DialogCard.jsx':{default:dialog},'./HubShell':shell,'../theme':{Z_INDEX:{}},
      '../components/ButtonGroup.jsx':{default:({options,value,onChange})=>options.map(o=>h('button',{key:o.value,'aria-pressed':value===o.value,onClick:()=>onChange(o.value)},o.label))},
      '../hooks/useDatabase':{useStorage:()=>({})},'../featureFlags.js':{isFeatureOn:()=>false},'./projectExport.js':{exportProgressText:()=>''},
    })).default;
    const props={project,onSend:app=>sends.push(app),documents:[]};
    await render(Export,props);
    for(const app of ['Plot','Walkthru']) assert.equal(button('Send to '+app).disabled,true);
    await render(Export,{...props,documents:[{id:'sample'}]});
    assert.equal(button('Current').getAttribute('aria-pressed'),'true');
    await click(button('All revisions'));
    assert.equal(button('Current').getAttribute('aria-pressed'),'false');
    await click(button('Current'));
    assert.equal(button('Current').getAttribute('aria-pressed'),'true');
    assert.deepEqual(sends,[]);
    for(const app of ['Plot','Walkthru']) await click(button('Send to '+app));
    assert.deepEqual(sends,['plot','walkthru']);
  });
}

for(const phone of [true,false]){
  const mode=phone?'Phone':'Web';
  test(mode+' Project settings locks fields for viewers and opens role guide',async t=>{
    const render=mount(t,phone);
    const Settings=(await load('projectAccess/ProjectSettings',{
      '../components/DialogCard.jsx':{default:dialog},'../home/HubShell':shell,'./projectAccess.js':access,
      '../components/Tooltip':{useTooltip:()=>()=>({})},'../utils/layoutMode.js':{isPhoneLayout:()=>phone},'../supabaseClient':{isSupabaseAvailable:()=>false},'../utils/collaboratorRoles.js':{roleNamesHighToLow:()=>['Owner','Editor','Commenter','Viewer']},
    })).default;
    await render(Settings,{project,role:'viewer'});
    assert.ok(query('[data-project-settings-name]').disabled);
    assert.ok(query('[data-project-settings-description]').disabled);
    assert.equal(query('[data-project-settings-save]'),null);
    await click(query('[data-role-guide-open]'));
    assert.ok(query('[data-role-guide]'));
    await click(button('Done'));
    assert.equal(query('[data-role-guide]'),null);
    await render(Settings,{project,role:'editor'});
    assert.equal(query('[data-project-settings-name]').disabled,false);
    assert.ok(query('[data-project-settings-save]'));
  });

  test(mode+' Shared template owner badge names the sender and disappears for private templates',async t=>{
    const render=mount(t,phone);
    const Badge=(await load('components/SharedTemplateBadge',{
      '../utils/userColors.js':colors,'./presenceIdentity.js':identity,
      '../services/sharedTemplates.js':shared,'./Tooltip':{useTooltip:()=>()=>({})},
    })).default;
    await render(Badge,{sharedFrom:{ownerId:'w',ownerName:'West Test',role:'viewer'}});
    const badge=query('[data-shared-template-owner=w]');
    assert.equal(badge.textContent,'WT');
    assert.equal(badge.getAttribute('data-shared-template-role'),'viewer');
    assert.match(badge.getAttribute('aria-label'),/West Test/);
    await render(Badge,{});
    assert.equal(query('[data-shared-template-owner]'),null);
  });
}

test('Web Subscribe now defers checkout to the click, using a fake destination only', async t=>{
  const render=mount(t,false), calls=[];
  const Checkout=(await load('components/StripeCheckout',{
    '../supabaseClient':{supabase:{functions:{invoke:async(name,params)=>{
      calls.push([name,params.body]);return {data:{url:'https://example.invalid/mock'}};
    }}}},
    '../utils/accountPlatform':{buildBillingReturnUrl:()=>'https://survey.invalid/',isPurchaseUiHidden:()=>false,
      openDeferredExternalDestination:()=>({navigate:url=>calls.push(url)})},
  })).default;
  await render(Checkout,{tier:'test',billingPeriod:'yearly'});
  assert.deepEqual(calls,[]);
  await click(button('Subscribe now'));
  assert.deepEqual(calls,[['create-checkout-session',{tier:'test',billingPeriod:'yearly',returnUrl:'https://survey.invalid/'}],'https://example.invalid/mock']);
  assert.equal(button('Subscribe now').disabled,false);
});
