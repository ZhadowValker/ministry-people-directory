'use strict';
let installEvt=null;window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installEvt=e});
/* Review app: the UI from the local review page, with Drive storage (drive.js) underneath. */
function startApp(__DATA,__REVIEW,__ROLE){
const RO=__ROLE!=="admin";
document.body.classList.toggle("ro",RO);
const DATA=__DATA;
const KEY="peopleReview.v1";
const TITLES=["Pastor","Rev.","Rev. Dr.","Dr.","Ev.","Bro.","Sis.","Mr.","Mrs."];
const ROLES=["Senior Pastor","Pastor","Founder","Overseer","Coordinator","Speaker","Worship leader","Evangelist","Prayer warrior","Youth","Member","Guest"];
const BRANCHES=["AGIM","AGIC","AGIWM","India","Other"];
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const faceSrc=id=>PD.src("f",String(id).padStart(5,"0")+".jpg");
const photoSrc=fi=>PD.src("p",DATA.files[fi]+".jpg");
const META={};for(const x of DATA.persons)META[x.id]=x;
const VALID=new Set(Object.keys(DATA.face_file));
/* people added by hand: their face/photo files live in Drive and are listed in review.json "manual" */
function registerManual(o){for(const [fid,ph] of Object.entries((o&&o.manual)||{})){if(!(fid in DATA.face_file)){DATA.face_file[fid]=DATA.files.push(ph)-1;VALID.add(fid)}}}
let S,cur=null,filter="all",sort="photos",query="",picked=new Set(),fsel=new Set(),lastFace=null,undo=[],qQueue=[],qIdx=0;

/* ---------- state ---------- */
function blank(id,faces,cover){return{id,faces,cover,title:"",name:"",role:"",branch:"",notes:"",confirmed:false,publish_ok:false,hidden:false,merged_into:null,edited:0}}
function fresh(){const p={};for(const x of DATA.persons)p[x.id]=blank(x.id,x.faces.slice(),x.cover);return{v:1,persons:p,order:DATA.persons.map(x=>x.id),next:DATA.persons.length+2,saved:null}}
function reconcile(o){
  if(!o||!o.persons)return fresh();
  registerManual(o);o.manual=o.manual||{};
  for(const id in o.persons){const p=o.persons[id];p.faces=(p.faces||[]).filter(f=>VALID.has(String(f)));if(!p.faces.includes(p.cover))p.cover=p.faces[0]}
  for(const x of DATA.persons)if(!o.persons[x.id]){o.persons[x.id]=blank(x.id,x.faces.slice(),x.cover);o.order.push(x.id)}
  o.order=o.order.filter(id=>o.persons[id]);o.next=Math.max(o.next||0,o.order.length+2);return o}
function load(){try{const t=localStorage.getItem(KEY);if(t)return reconcile(JSON.parse(t))}catch(e){}return fresh()}
let pt;function persist(){if(RO)return;clearTimeout(pt);pt=setTimeout(()=>{try{localStorage.setItem(KEY,JSON.stringify(S))}catch(e){}},250);PD.scheduleSave(S,m=>{S=reconcile(m);refresh();if(cur&&!live(S.persons[cur]))closeDrawer();else if(cur)renderDrawer();toast("Merged changes saved by someone else")})}
function snap(){undo.push(JSON.stringify(S));if(undo.length>40)undo.shift()}
function doUndo(){if(!undo.length)return toast("Nothing to undo");S=JSON.parse(undo.pop());persist();refresh();if(cur&&!live(S.persons[cur]))closeDrawer();else if(cur)renderDrawer();toast("Undone")}
S=__REVIEW?reconcile(__REVIEW):load();

/* ---------- helpers ---------- */
const live=p=>p&&!p.merged_into&&p.faces.length;
const full=p=>[p.title,p.name].filter(Boolean).join(" ");
const photoIdx=p=>[...new Set(p.faces.map(f=>DATA.face_file[f]))];
const nPhotos=p=>photoIdx(p).length;
const sugg=p=>META[p.id]?.sugg||null;
function status(p){
  if(p.hidden)return["Hidden","b-hid","hidden"];
  if(p.confirmed)return["Confirmed","b-ok","confirmed"];
  if(p.name)return["Named","b-named","named"];
  if(RO)return["","","needs"];
  const s=sugg(p);
  if(s){const f=META[p.id].flags||[];if(f.some(x=>x.includes("likely wrong")))return["Likely wrong","b-bad","sugg"];if(f.length)return["Check","b-warn","sugg"];return["Suggestion","b-sug","sugg"]}
  return["Needs name","","needs"]}
const FILTERS=RO?[["all","Everyone"],["named","Named"],["confirmed","Confirmed"]]:[["all","All"],["sugg","Flyer suggestion"],["needs","Needs name"],["named","Named"],["confirmed","Confirmed"],["hidden","Hidden"]];
function inFilter(p,f){const st=status(p)[2];if(f==="all")return !p.hidden;return st===f}
function matches(p){if(!query)return true;const s=sugg(p);const hay=[p.id,p.title,p.name,p.role,p.branch,p.notes,s?.full].join(" ").toLowerCase();return query.split(/\s+/).every(w=>hay.includes(w))}
function visible(){
  let L=S.order.map(id=>S.persons[id]).filter(p=>live(p)&&inFilter(p,filter)&&matches(p));
  const by={photos:(a,b)=>nPhotos(b)-nPhotos(a),name:(a,b)=>(a.name||"~").localeCompare(b.name||"~"),recent:(a,b)=>(b.edited||0)-(a.edited||0)}[sort];
  return L.sort(by)}
function label(p){return full(p)||"Unnamed"}

/* ---------- toasts ---------- */
function toast(msg,action,fn){const t=document.createElement("div");t.className="toast";t.innerHTML=`<span>${esc(msg)}</span>`;
  if(action){const b=document.createElement("button");b.textContent=action;b.onclick=()=>{fn();kill()};t.appendChild(b)}
  const tt=$("#toasts");while(tt.children.length>=3)tt.firstElementChild.remove();tt.appendChild(t);const kill=()=>{t.classList.add("out");setTimeout(()=>t.remove(),300)};setTimeout(kill,action?6000:2400)}

/* ---------- header, filters ---------- */
function renderFilters(){renderFiltersReview();
  if(view==="help"){$("#filters").innerHTML="";return}
  if(view==="directory"){const all=S.order.map(id=>S.persons[id]).filter(p=>live(p)&&!p.hidden&&p.name);
    const n=b=>b==="All"?all.length:all.filter(p=>b==="None"?!p.branch:p.branch===b).length;
    $("#filters").innerHTML=["All",...BRANCHES,"None"].filter(b=>b==="All"||n(b)).map(b=>`<span class="chip ${dirBranch===b?"on":""}" data-b="${b}">${b==="None"?"No branch":b}<span class="n">${n(b)}</span></span>`).join("")}}
function renderFiltersReview(){
  const all=S.order.map(id=>S.persons[id]).filter(live);
  const cnt=Object.fromEntries(FILTERS.map(([k])=>[k,all.filter(p=>inFilter(p,k)).length]));
  $("#filters").innerHTML=FILTERS.map(([k,l])=>`<span class="chip ${filter===k?"on":""}" data-f="${k}">${l}<span class="n">${cnt[k]}</span></span>`).join("")+
   `<span class="spacer"></span><label class="size">Size <input type="range" id="sz" min="120" max="260" value="${parseInt(getComputedStyle(document.documentElement).getPropertyValue("--cw"))||168}"></label>
    <select id="sort"><option value="photos">Most photos</option><option value="name">Name A–Z</option><option value="recent">Recently edited</option></select>`;
  $("#sort").value=sort;
  const tot=all.filter(p=>!p.hidden).length,ok=all.filter(p=>p.confirmed&&!p.hidden).length,named=all.filter(p=>p.name&&!p.hidden).length;
  const pct=tot?ok/tot:0;$("#ringfg").style.strokeDashoffset=100.5*(1-pct);$("#ringpct").textContent=Math.round(pct*100)+"%";
  $("#ptxt").textContent=`${ok} of ${tot} confirmed`;$("#ptxt2").textContent=`${named} named`;
  $("#dlNames").innerHTML=[...new Set(all.map(p=>p.name).filter(Boolean).concat(DATA.persons.map(x=>x.sugg?.name).filter(Boolean)))].map(n=>`<option value="${esc(n)}">`).join("");
  $("#dlPeople").innerHTML=all.map(p=>`<option value="${esc(p.id)} — ${esc(label(p))}">`).join("")}

/* ---------- grid ---------- */
function cardHTML(p,i){const [t,c]=status(p);const s=sugg(p);
  const sub=p.name?[p.role,p.branch].filter(Boolean).join(" · ")||p.id:(s&&!p.hidden&&!RO?"Flyer: "+s.full:p.id);
  return `<div class="card ${picked.has(p.id)?"picked":""}" draggable="${RO?"false":"true"}" data-id="${p.id}" style="--i:${i}" tabindex="0">
   <div class="ph"><img loading="lazy" src="${faceSrc(p.cover)}" alt="" onload="this.classList.add('ld')"><span class="count">${nPhotos(p)} 📷</span><span class="pick" data-pick></span>${c?`<span class="badge ${c}">${t}</span>`:""}</div>
   <div class="meta"><div class="nm ${p.name?"":"un"}">${esc(label(p))}</div><div class="sub">${esc(sub)}</div></div></div>`}
let dirBranch="All";
function dirPeople(){return S.order.map(id=>S.persons[id]).filter(p=>live(p)&&!p.hidden&&p.name&&(dirBranch==="All"||(dirBranch==="None"?!p.branch:p.branch===dirBranch))&&matches(p)).sort((a,b)=>a.name.localeCompare(b.name))}
function renderDirectory(){const L=dirPeople();
  if(!L.length)return $("#grid").innerHTML=`<div class="empty">${query?"No one matches “"+esc(query)+"”.":RO?"No one has been added to the directory yet.":"Name people in Review and they appear here."}</div>`;
  let html="",last="";
  for(const p of L){const ch=/^[A-Za-z]/.test(p.name)?p.name[0].toUpperCase():"#";if(ch!==last){html+=`<h3 class="dl">${ch}</h3>`;last=ch}
    html+=`<button class="drow" data-id="${p.id}"><img loading="lazy" src="${faceSrc(p.cover)}" alt="" onload="this.classList.add('ld')"><span class="dt"><b>${esc(full(p))}</b><small>${esc([p.role,p.branch].filter(Boolean).join(" · ")||"—")}</small></span>${p.confirmed?'<span class="dok" title="Confirmed">✓</span>':""}</button>`}
  $("#grid").innerHTML=`<div class="dircount">${L.length} ${L.length===1?"person":"people"}</div>`+html}
function renderHelp(){$("#grid").innerHTML=`<article class="helpv">
  <h2>Using the People Directory</h2>
  <h3>Directory</h3><p>Everyone who has been named, A–Z. Filter by ministry branch with the chips at the top, search by name or role, and tap a person to see their details and photos.</p>
  ${RO?"":`<h3>Review (admins)</h3><p>Every face group the photo scan found. Open a card to name the person, pick a title, role and branch, and switch <b>Confirmed</b> on once checked. <b>⚡ Quick name</b> walks through unnamed people one by one. Long-press (phone) or Ctrl-click (computer) to select several cards, then <b>Merge</b> if they are the same person. Inside a person, select faces to <b>split</b> them out or <b>move</b> them. Everything saves to Drive by itself; Ctrl+Z undoes.</p>
  <h3>Add a person</h3><p><b>＋ Add</b>: choose a photo, tap the face to frame it, type the details. The photo is stored in the ministry Drive folder.</p>`}
  <h3>Install on your phone</h3><p>Android (Chrome): menu ⋮ → <b>Install app</b> or <b>Add to Home screen</b>. iPhone (Safari): Share → <b>Add to Home Screen</b>. It opens like an app; you still sign in with Google.</p>
  <h3>Privacy</h3><p>Photos and details stay in the AGIM Google Drive. Only people the folder is shared with can sign in${RO?"":". Share as <b>Editor</b> to make someone an admin (they also need the admin password), as <b>Viewer</b> for view-only"}.</p>
  <h3>Keyboard</h3><p><kbd>/</kbd> search · <kbd>←</kbd><kbd>→</kbd> previous/next person · <kbd>Esc</kbd> close${RO?"":" · <kbd>Q</kbd> quick name · <kbd>A</kbd> accept suggestion · <kbd>C</kbd> confirm · <kbd>H</kbd> hide · <kbd>Ctrl</kbd>+<kbd>Z</kbd> undo"}</p>
  </article>`}
function renderGrid(){$("#grid").className=view==="review"?"":"dirmode";if(view==="directory")return renderDirectory();if(view==="help")return renderHelp();const L=visible();$("#grid").innerHTML=L.length?L.map(cardHTML).join(""):`<div class="empty">Nothing here${query?" for “"+esc(query)+"”":""}.</div>`}
function updateCard(id){if(view!=="review"){renderGrid();return}const el=$(`.card[data-id="${id}"]`);const p=S.persons[id];if(!el)return;if(!live(p)||!inFilter(p,filter)){el.style.transition=".25s";el.style.opacity=0;el.style.transform="scale(.9)";setTimeout(()=>{el.remove()},250);return}
  const tmp=document.createElement("div");tmp.innerHTML=cardHTML(p,0);const n=tmp.firstElementChild;n.style.animation="none";el.replaceWith(n)}
function refresh(){renderFilters();renderGrid();renderSel()}
function renderSel(){$("#selbar").classList.toggle("show",picked.size>0);document.body.classList.toggle("selecting",picked.size>0);$("#selcount").textContent=`${picked.size} selected`;$("#sMerge").disabled=picked.size<2}

/* ---------- edits ---------- */
function touch(p){p.edited=Date.now();persist()}
function setField(p,k,v,quiet){p[k]=v;touch(p);if(!quiet){renderFilters();updateCard(p.id)}}
function acceptSugg(p,full_){const s=sugg(p);if(!s&&!full_)return;snap();
  let t="",n=full_||s.name;if(full_){for(const x of["Rev. Dr.","Ev. Sis.",...TITLES,"Ps."])if(full_.startsWith(x+" ")){t=x==="Ps."?"Pastor":x==="Ev. Sis."?"Ev.":x;n=full_.slice(x.length+1);break}}else t=s.title;
  p.title=t;p.name=n;if(!p.role&&s?.roles?.length)p.role=s.roles[0].replace(/s$/,"");touch(p);refresh();if(cur===p.id)renderDrawer();toast(`Named ${full(p)}`,"Undo",doUndo)}
function merge(ids,into){snap();const T=S.persons[into];
  for(const id of ids){if(id===into)continue;const p=S.persons[id];T.faces.push(...p.faces);p.faces=[];p.merged_into=into;
    for(const k of["title","name","role","branch","notes"])if(!T[k]&&p[k])T[k]=p[k]}
  touch(T);picked.clear();refresh();const el=$(`.card[data-id="${into}"]`);if(el){el.classList.add("flash");el.scrollIntoView({block:"nearest",behavior:"smooth"})}
  toast(`Merged ${ids.length-1||1} into ${label(T)}`,"Undo",doUndo)}
function newId(){let id;do{id="Person_"+String(S.next++).padStart(3,"0")}while(S.persons[id]);return id}
function moveFaces(from,faces,to){snap();const F=S.persons[from];let T;
  if(!to){const id=newId();T=S.persons[id]=blank(id,[],faces[0]);S.order.push(id)}else T=S.persons[to];
  F.faces=F.faces.filter(f=>!faces.includes(f));T.faces.push(...faces);if(!T.faces.includes(T.cover))T.cover=faces[0];
  if(!F.faces.includes(F.cover))F.cover=F.faces[0];if(!F.faces.length)F.merged_into=T.id;touch(F);touch(T);fsel.clear();refresh();
  if(live(F))renderDrawer();else openDrawer(T.id);toast(`Moved ${faces.length} face${faces.length>1?"s":""} to ${label(T)} (${T.id})`,"Undo",doUndo)}

/* ---------- drawer ---------- */
/* ---------- navigation: views (#directory #review #help), person links (#view/Person_016), back button ---------- */
const VIEWS=RO?["directory","help"]:["directory","review","help"];
let view=null;const stack=[];
function parseHash(){const [v,pid]=decodeURIComponent(location.hash.slice(1)).split("/");return{v:VIEWS.includes(v)?v:(RO?"directory":"review"),pid:pid||null}}
function hashFor(id){return "#"+view+(id?"/"+id:"")}
function pushOv(kind,id){stack.push(kind);history.pushState({ov:kind,depth:stack.length},"",kind==="drawer"?hashFor(id):location.hash)}
const RAW={drawer:()=>{cur=null;$("#drawer").classList.remove("show");$("#scrim").classList.remove("show")},
  lb:()=>$("#lb").classList.remove("show"),qm:()=>{$("#qm").classList.remove("show");refresh()},add:()=>$("#addm")?.classList.remove("show"),more:()=>$("#more")?.classList.remove("show")};
function uiClose(kind){if(stack[stack.length-1]===kind&&history.state&&history.state.ov===kind){history.back();return}
  const i=stack.lastIndexOf(kind);if(i>=0)stack.splice(i,1);RAW[kind]();if(kind==="drawer")history.replaceState(history.state,"",hashFor())}
window.addEventListener("popstate",e=>{const d=(e.state&&e.state.depth)||0;while(stack.length>d)RAW[stack.pop()]()});
window.addEventListener("hashchange",()=>{const {v,pid}=parseHash();if(v!==view)setView(v,true);
  if(pid&&S.persons[pid]&&live(S.persons[pid])&&cur!==pid){cur?renderAt(pid):(cur=pid,$("#drawer").classList.add("show"),$("#scrim").classList.add("show"),renderDrawer())}});
function renderAt(id){cur=id;fsel.clear();lastFace=null;renderDrawer()}
function setView(v,fromHash){view=v;if(!fromHash&&location.hash!=="#"+v)history.pushState(null,"","#"+v);
  $$("[data-v]").forEach(b=>b.classList.toggle("on",b.dataset.v===v));document.body.dataset.view=v;picked.clear();refresh();window.scrollTo(0,0)}
function openDrawer(id,dx){const was=$("#drawer").classList.contains("show")&&cur;cur=id;fsel.clear();lastFace=null;
  if(was&&stack[stack.length-1]==="drawer")history.replaceState(history.state,"",hashFor(id));else if(!was)pushOv("drawer",id);
  $("#drawer").classList.add("show");$("#scrim").classList.add("show");renderDrawer(dx)}
function closeDrawer(){if($("#drawer").classList.contains("show"))uiClose("drawer");else RAW.drawer()}
function step(d){const L=view==="directory"?dirPeople():visible();if(!L.length)return;let i=L.findIndex(p=>p.id===cur);i=(i+d+L.length)%L.length;openDrawer(L[i].id,d>0?"30px":"-30px")}
function sw(k,title,sub,on,danger){return `<div class="sw ${on?"on":""} ${danger?"danger":""}" data-sw="${k}"><span class="tg"></span><span><b>${title}</b><small>${sub}</small></span></div>`}
function renderDrawer(dx){const p=S.persons[cur];if(!live(p))return closeDrawer();const s=sugg(p),fl=META[p.id]?.flags||[];const [t,c]=status(p);
  $("#dhead").innerHTML=`<img class="big" src="${faceSrc(p.cover)}" alt=""><div><h2>${esc(label(p))}</h2><div class="sub">${p.id} · ${nPhotos(p)} photos · ${p.faces.length} faces ${c?`· <span class="badge ${c}" style="position:static">${t}</span>`:""}</div>
   <div style="margin-top:8px;display:flex;gap:6px"><button id="dPhotos">📷 View photos</button></div></div>
   <div class="navbtns"><button id="dPrev" title="Previous (←)">‹</button><button id="dNext" title="Next (→)">›</button><button id="dClose" title="Close (Esc)">✕</button></div>`;
  const b=$("#dbody");
  if(RO){b.innerHTML=roBody(p);b.scrollTop=0;if(dx){b.style.setProperty("--dx",dx);b.classList.remove("swap");void b.offsetWidth;b.classList.add("swap")}return}
  b.innerHTML=`${s&&!p.confirmed?`<div class="sugg"><div class="lbl">From the flyers</div><div class="t">${esc(s.full)}</div>
     <div class="sub">${Math.round(s.confidence*100)}% match · on ${s.evidence} flyer${s.evidence>1?"s":""}${s.roles?.length?" · "+esc(s.roles.join(", ")):""}</div>
     ${fl.length?`<ul class="flags">${fl.map(f=>`<li>⚠ ${esc(f)}</li>`).join("")}</ul>`:""}
     <div class="row"><button class="pri" id="dAccept">Accept <kbd style="color:#fff;border-color:#fff8">A</kbd></button>${(s.alts||[]).map(a=>`<button data-alt="${esc(a)}">Use ${esc(a)}</button>`).join("")}</div></div>`:""}
   <div class="sec"><label>Title</label><div class="chips" id="dTitles">${TITLES.map(x=>`<span class="chip ${p.title===x?"on":""}" data-t="${x}">${x}</span>`).join("")}</div></div>
   <div class="sec"><label for="fName">Name</label><input class="inp big" id="fName" list="dlNames" value="${esc(p.name)}" placeholder="Full name"></div>
   <div class="sec"><label for="fRole">Role / designation</label><input class="inp" id="fRole" value="${esc(p.role)}" placeholder="e.g. Senior Pastor">
     <div class="chips" style="margin-top:7px">${ROLES.map(r=>`<span class="chip ${p.role===r?"on":""}" data-r="${r}">${r}</span>`).join("")}</div></div>
   <div class="sec"><label>Ministry branch</label><div class="seg" id="dBranch">${BRANCHES.map(x=>`<button class="${p.branch===x?"on":""}" data-b="${x}">${x}</button>`).join("")}</div></div>
   <div class="sec"><label for="fNotes">Notes</label><textarea class="inp" id="fNotes" placeholder="Anything useful — family, church, how you know them">${esc(p.notes)}</textarea></div>
   <div class="sec switches">${sw("confirmed","Confirmed","Name and details checked",p.confirmed)}${sw("publish_ok","Permission to publish","Only if they agreed to be shown publicly",p.publish_ok)}${sw("hidden","Hide","Not relevant — crowd, child, cartoon",p.hidden,1)}</div>
   <div class="sec"><label>Faces · click to select, double-click to see photo</label>
     <div class="ftools"><button id="fAll">Select all</button><button id="fCover" disabled>★ Use as cover</button><button id="fNew" disabled>Split to new person</button>
       <div class="moveto"><input class="inp" id="fTo" list="dlPeople" placeholder="Move selected to… (type name or id)"><button id="fMove" disabled>Move</button></div></div>
     <div class="faces" id="dFaces">${p.faces.map(f=>`<div class="face ${fsel.has(f)?"sel":""} ${f===p.cover?"cov":""}" data-face="${f}"><img loading="lazy" src="${faceSrc(f)}" alt=""></div>`).join("")}</div></div>`;
  b.scrollTop=0;if(dx){b.style.setProperty("--dx",dx);b.classList.remove("swap");void b.offsetWidth;b.classList.add("swap")}
  syncFaceTools()}
function syncFaceTools(){const n=fsel.size;$("#fCover").disabled=n!==1;$("#fNew").disabled=!n;$("#fMove").disabled=!n;$("#fAll").textContent=n?"Clear ("+n+")":"Select all"}

/* ---------- lightbox ---------- */
let lbList=[],lbI=0;
function openLB(p,startFace){if(!$("#lb").classList.contains("show"))pushOv("lb");lbList=photoIdx(p);lbI=startFace!=null?Math.max(0,lbList.indexOf(DATA.face_file[startFace])):0;$("#lb").classList.add("show");drawLB()}
function drawLB(){const fi=lbList[lbI];const img=$("#lbimg");img.style.animation="none";void img.offsetWidth;img.style.animation="";img.src=photoSrc(fi);
  $("#lbcap").textContent=`${lbI+1} / ${lbList.length} · ${DATA.files[fi]}`;
  $("#lbstrip").innerHTML=lbList.map((f,i)=>`<img src="${photoSrc(f)}" loading="lazy" class="${i===lbI?"on":""}" data-i="${i}">`).join("");
  $("#lbstrip .on")?.scrollIntoView({inline:"center",block:"nearest"})}
const closeLB=()=>uiClose("lb");

/* ---------- quick-name mode ---------- */
function roBody(p){const row=(k,v)=>v?`<div class="rorow"><span>${k}</span><b>${esc(v)}</b></div>`:"";
  return `<div class="sec">${row("Title",p.title)}${row("Name",p.name||"Not named yet")}${row("Role",p.role)}${row("Branch",p.branch)}${row("Notes",p.notes)}${row("Status",p.confirmed?"Confirmed":"")}</div>
   <div class="sec"><label>Faces · click to see the photo</label><div class="faces">${p.faces.map(f=>`<div class="face ${f===p.cover?"cov":""}" data-roface="${f}"><img loading="lazy" src="${faceSrc(f)}" alt=""></div>`).join("")}</div></div>`}
/* ---------- add a person by hand (admins) ---------- */
let addImg=null,addPt=null;
function openAdd(){if(RO)return;closeDrawer();addImg=null;addPt=null;
  let m=$("#addm");if(!m){m=document.createElement("div");m.id="addm";m.className="addm";document.body.appendChild(m)}
  m.innerHTML=`<form class="addbox" id="addForm" autocomplete="off"><h2>Add a person</h2>
   <label class="drop" id="addDrop"><input type="file" id="addFile" accept="image/*" hidden><span id="addHint">Choose a photo, or drop it here</span><canvas id="addCv" hidden></canvas></label>
   <div class="addrow" id="addZoomRow" hidden><span class="sub">Click the face to centre it</span><label class="size">Frame <input type="range" id="addZoom" min="10" max="100" value="40"></label></div>
   <div class="sec"><label>Title</label><div class="chips" id="addTitles">${TITLES.map(x=>`<span class="chip" data-at="${x}">${x}</span>`).join("")}</div></div>
   <div class="sec"><label for="addName">Name</label><input class="inp big" id="addName" list="dlNames" placeholder="Full name" required></div>
   <div class="sec"><label for="addRole">Role / designation</label><input class="inp" id="addRole" placeholder="e.g. Worship leader"></div>
   <div class="sec"><label>Ministry branch</label><div class="seg" id="addBranch">${BRANCHES.map(x=>`<button type="button" data-ab="${x}">${x}</button>`).join("")}</div></div>
   <div class="sec"><label for="addNotes">Notes</label><textarea class="inp" id="addNotes" placeholder="Church, place, family…"></textarea></div>
   <div class="acts"><button type="button" id="addCancel">Cancel</button><button class="pri" type="submit" id="addSave">Add person</button></div>
   <p class="sub" id="addMsg"></p></form>`;
  pushOv("add");m.classList.add("show");
  const f=$("#addFile"),cv=$("#addCv"),drop=$("#addDrop");
  const take=file=>{if(!file||!file.type.startsWith("image/"))return;const img=new Image();img.onload=()=>{addImg=img;addPt=[img.width/2,img.height*.35];$("#addHint").hidden=true;cv.hidden=false;$("#addZoomRow").hidden=false;drawAdd();$("#addName").focus()};img.src=URL.createObjectURL(file)};
  f.onchange=()=>take(f.files[0]);
  drop.addEventListener("dragover",e=>{e.preventDefault();drop.classList.add("over")});drop.addEventListener("dragleave",()=>drop.classList.remove("over"));
  drop.addEventListener("drop",e=>{e.preventDefault();drop.classList.remove("over");take(e.dataTransfer.files[0])});
  cv.addEventListener("click",e=>{e.preventDefault();const r=cv.getBoundingClientRect();addPt=[(e.clientX-r.left)/r.width*addImg.width,(e.clientY-r.top)/r.height*addImg.height];drawAdd()});
  $("#addZoom").oninput=drawAdd;
  m.querySelector("#addTitles").onclick=e=>{const c=e.target.closest("[data-at]");if(!c)return;const on=c.classList.contains("on");m.querySelectorAll("[data-at]").forEach(x=>x.classList.remove("on"));if(!on)c.classList.add("on")};
  m.querySelector("#addBranch").onclick=e=>{const c=e.target.closest("[data-ab]");if(!c)return;const on=c.classList.contains("on");m.querySelectorAll("[data-ab]").forEach(x=>x.classList.remove("on"));if(!on)c.classList.add("on")};
  $("#addCancel").onclick=closeAdd;m.onclick=e=>{if(e.target===m)closeAdd()};
  $("#addForm").onsubmit=saveAdd}
function closeAdd(){uiClose("add")}
function cropBox(){const s=Math.max(40,Math.min(addImg.width,addImg.height)*$("#addZoom").value/100);let x=addPt[0]-s/2,y=addPt[1]-s/2;x=Math.max(0,Math.min(addImg.width-s,x));y=Math.max(0,Math.min(addImg.height-s,y));return[x,y,s]}
function drawAdd(){const cv=$("#addCv");const W=Math.min(520,addImg.width),H=Math.round(addImg.height*W/addImg.width);cv.width=W;cv.height=H;const g=cv.getContext("2d"),k=W/addImg.width;
  g.drawImage(addImg,0,0,W,H);const [x,y,s]=cropBox();g.fillStyle="rgba(0,0,0,.45)";g.beginPath();g.rect(0,0,W,H);g.rect(x*k+s*k,y*k,-s*k,s*k);g.fill("evenodd");g.strokeStyle="#fff";g.lineWidth=2;g.strokeRect(x*k,y*k,s*k,s*k)}
const toJpeg=(img,sx,sy,sw,sh,w,h,q)=>new Promise(res=>{const c=document.createElement("canvas");c.width=w;c.height=h;c.getContext("2d").drawImage(img,sx,sy,sw,sh,0,0,w,h);c.toBlob(res,"image/jpeg",q)});
async function saveAdd(e){e.preventDefault();const msg=$("#addMsg"),btn=$("#addSave");
  const name=$("#addName").value.trim();if(!addImg){msg.textContent="Choose a photo first.";return}if(!name){msg.textContent="Type a name.";return}
  btn.disabled=true;btn.textContent="Uploading…";msg.textContent="";
  try{const stamp=Date.now(),fid=String(1e9+stamp%1e9),ph="m-"+stamp.toString(36);
    const [x,y,s]=cropBox();const face=await toJpeg(addImg,x,y,s,s,224,224,.88);
    const sc=Math.min(1,1600/Math.max(addImg.width,addImg.height));const photo=await toJpeg(addImg,0,0,addImg.width,addImg.height,Math.round(addImg.width*sc),Math.round(addImg.height*sc),.85);
    await PD.uploadImage("faces",fid+".jpg",face);await PD.uploadImage("photos",ph+".jpg",photo);
    snap();S.manual=S.manual||{};S.manual[fid]=ph;registerManual(S);
    const id="Person_M"+stamp.toString(36).toUpperCase(),p=blank(id,[+fid],+fid);
    p.title=$("#addTitles .on")?.dataset.at||"";p.name=name;p.role=$("#addRole").value.trim();p.branch=$("#addBranch .on")?.dataset.ab||"";p.notes=$("#addNotes").value.trim();
    S.persons[id]=p;S.order.unshift(id);touch(p);closeAdd();refresh();PD.saveNow();toast(`Added ${full(p)}`);openDrawer(id)}
  catch(err){console.error(err);msg.textContent="Couldn't add: "+err.message}
  finally{btn.disabled=false;btn.textContent="Add person"}}
function openQuick(){if(RO)return;qQueue=S.order.map(id=>S.persons[id]).filter(p=>live(p)&&!p.hidden&&!p.confirmed&&!p.name).sort((a,b)=>(sugg(b)?1:0)-(sugg(a)?1:0)||nPhotos(b)-nPhotos(a)).map(p=>p.id);
  if(!qQueue.length)return toast("Everyone has a name 🎉");qIdx=0;closeDrawer();pushOv("qm");$("#qm").classList.add("show");drawQuick()}
function closeQuick(){uiClose("qm")}
function drawQuick(){if(qIdx>=qQueue.length){closeQuick();return toast("Quick round finished 🎉")}
  const p=S.persons[qQueue[qIdx]];const s0=sugg(p);const bad=(META[p.id]?.flags||[]).some(x=>x.includes("likely wrong"));const s=bad?null:s0;const others=p.faces.filter(f=>f!==p.cover).slice(0,7);
  $("#qm").innerHTML=`<div class="top"><button id="qX">✕ Exit</button><div class="pbar"><i style="width:${qIdx/qQueue.length*100}%"></i></div><span class="progress-txt">${qIdx+1} / ${qQueue.length}</span></div>
   <div class="stage anim"><img class="hero" id="qHero" src="${faceSrc(p.cover)}" alt="" title="Click to see photos">
    <div class="mini">${others.map(f=>`<img src="${faceSrc(f)}" data-qf="${f}" alt="">`).join("")}</div>
    <div class="sub" style="margin-bottom:12px">${p.id} · ${nPhotos(p)} photos${s0?` · flyer says <b>${esc(s0.full)}</b>${bad?" (likely wrong)":""}`:""}</div>
    <div class="form"><div class="chips" id="qTitles" style="justify-content:center">${TITLES.map(x=>`<span class="chip ${(p.title||s?.title)===x?"on":""}" data-t="${x}">${x}</span>`).join("")}</div>
     <input class="inp big" id="qName" list="dlNames" placeholder="Who is this?" value="${esc(p.name||s?.name||"")}" autocomplete="off">
     <input class="inp" id="qRole" placeholder="Role (optional)" value="${esc(p.role||(s?.roles?.[0]||"").replace(/s$/,""))}"></div>
    <div class="acts"><button id="qSkip">Skip</button><button id="qHide">Hide (not relevant)</button><button id="qSave">Save &amp; next</button><button class="pri" id="qOk">Save + confirm</button></div>
    <div class="keys"><kbd>Enter</kbd> save &amp; next · <kbd>Ctrl</kbd>+<kbd>Enter</kbd> save + confirm · <kbd>Esc</kbd> exit</div></div>`;
  const n=$("#qName");n.focus();n.select()}
function quickSave(confirm,hide){const p=S.persons[qQueue[qIdx]];snap();
  if(hide)p.hidden=true;else{const t=$("#qTitles .on")?.dataset.t||"";const n=$("#qName").value.trim();if(!n&&confirm)return toast("Type a name first");p.title=n?t:"";p.name=n;p.role=$("#qRole").value.trim();if(confirm&&n)p.confirmed=true}
  touch(p);qIdx++;drawQuick()}

/* ---------- save / load / export ---------- */
function dl(blob,name){const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000)}
async function saveFile(){const blob=new Blob([JSON.stringify(S,null,1)],{type:"application/json"});
  try{if(window.showSaveFilePicker){const h=await showSaveFilePicker({suggestedName:"people_review.json",types:[{description:"JSON",accept:{"application/json":[".json"]}}]});const w=await h.createWritable();await w.write(blob);await w.close();S.saved=new Date().toISOString();persist();return toast("Saved ✓")}}catch(e){if(e.name==="AbortError")return}
  dl(blob,"people_review.json");S.saved=new Date().toISOString();persist();toast("Downloaded people_review.json")}
function exportCSV(){const q=v=>'"'+String(v??"").replace(/"/g,'""')+'"';
  const rows=[["person","title","name","role","branch","photos","confirmed","publish_ok","hidden","notes","face_ids","files"]];
  for(const id of S.order){const p=S.persons[id];if(!live(p))continue;rows.push([p.id,p.title,p.name,p.role,p.branch,nPhotos(p),p.confirmed,p.publish_ok,p.hidden,p.notes,p.faces.join(" "),photoIdx(p).map(i=>DATA.files[i]).join(" | ")])}
  dl(new Blob(["﻿"+rows.map(r=>r.map(q).join(",")).join("\r\n")],{type:"text/csv"}),"people_directory_review.csv");toast("CSV exported")}


async function exportDirectory(){const b=$("#bSheet");b.disabled=true;b.textContent="Writing…";
  try{const rows=[["person_id","title","name","role","branch","notes","confirmed","publish_ok","photos","cover_face"]];
    for(const id of S.order){const p=S.persons[id];if(!live(p)||p.hidden||!p.name)continue;rows.push([p.id,p.title,p.name,p.role,p.branch,p.notes,p.confirmed?"TRUE":"FALSE",p.publish_ok?"TRUE":"FALSE",nPhotos(p),String(p.cover).padStart(5,"0")+".jpg"])}
    S.sheetId=await PD.exportSheet(rows,S.sheetId);persist();toast(`Directory sheet updated (${rows.length-1} people)`,"Open",()=>window.open("https://docs.google.com/spreadsheets/d/"+S.sheetId,"_blank"))}
  catch(e){console.error(e);toast("Couldn't write the sheet: "+e.message.slice(0,80))}
  finally{b.disabled=false;b.textContent="Directory sheet"}}
/* ---------- events ---------- */
$("#filters").addEventListener("click",e=>{const bb=e.target.closest("[data-b]");if(bb){dirBranch=bb.dataset.b;refresh();return}const c=e.target.closest("[data-f]");if(c){filter=c.dataset.f;refresh()}});
$("#filters").addEventListener("change",e=>{if(e.target.id==="sort"){sort=e.target.value;renderGrid()}});
$("#filters").addEventListener("input",e=>{if(e.target.id==="sz"){document.documentElement.style.setProperty("--cw",e.target.value+"px");try{localStorage.setItem(KEY+".cw",e.target.value)}catch(_){}}});
let qt;$("#q").addEventListener("input",e=>{clearTimeout(qt);qt=setTimeout(()=>{query=e.target.value.trim().toLowerCase();renderGrid()},120)});
$("#grid").addEventListener("click",e=>{const dr=e.target.closest(".drow");if(dr)return openDrawer(dr.dataset.id);
  if(longPressed){longPressed=false;return}const card=e.target.closest(".card");if(!card)return;const id=card.dataset.id;
  if(!RO&&(e.target.closest("[data-pick]")||e.ctrlKey||e.metaKey||(picked.size&&e.shiftKey))){picked.has(id)?picked.delete(id):picked.add(id);card.classList.toggle("picked");renderSel();return}
  openDrawer(id)});
$("#grid").addEventListener("keydown",e=>{if(e.key==="Enter"&&e.target.classList.contains("card"))openDrawer(e.target.dataset.id)});
let lpT=null,longPressed=false;
$("#grid").addEventListener("pointerdown",e=>{if(RO||e.pointerType==="mouse")return;const c=e.target.closest(".card");if(!c)return;
  lpT=setTimeout(()=>{longPressed=true;const id=c.dataset.id;picked.has(id)?picked.delete(id):picked.add(id);c.classList.toggle("picked");renderSel();navigator.vibrate?.(15)},450)});
["pointerup","pointercancel","pointermove"].forEach(t=>$("#grid").addEventListener(t,e=>{if(t==="pointermove"&&Math.abs(e.movementX)+Math.abs(e.movementY)<4)return;clearTimeout(lpT)}));
$("#grid").addEventListener("contextmenu",e=>{if(e.target.closest(".card")&&!RO)e.preventDefault()});
let dragId=null;
$("#grid").addEventListener("dragstart",e=>{if(RO){e.preventDefault();return}const c=e.target.closest(".card");if(!c)return;dragId=c.dataset.id;c.classList.add("dragging");e.dataTransfer.effectAllowed="move";e.dataTransfer.setData("text/plain",dragId)});
$("#grid").addEventListener("dragend",e=>{$$(".dragging,.drop").forEach(x=>x.classList.remove("dragging","drop"));dragId=null});
$("#grid").addEventListener("dragover",e=>{const c=e.target.closest(".card");if(!c||!dragId||c.dataset.id===dragId)return;e.preventDefault();$$(".drop").forEach(x=>x!==c&&x.classList.remove("drop"));c.classList.add("drop")});
$("#grid").addEventListener("dragleave",e=>{const c=e.target.closest(".card");if(c&&!c.contains(e.relatedTarget))c.classList.remove("drop")});
$("#grid").addEventListener("drop",e=>{const c=e.target.closest(".card");if(!c||!dragId)return;e.preventDefault();const src=picked.has(dragId)?[...picked]:[dragId];merge([...new Set([...src,c.dataset.id])],c.dataset.id)});
$("#sMerge").onclick=()=>{const ids=[...picked];const into=ids.sort((a,b)=>nPhotos(S.persons[b])-nPhotos(S.persons[a]))[0];merge(ids,into)};
$("#sHide").onclick=()=>{snap();for(const id of picked){S.persons[id].hidden=true;touch(S.persons[id])}const n=picked.size;picked.clear();refresh();toast(`Hid ${n}`,"Undo",doUndo)};
$("#sClear").onclick=()=>{picked.clear();refresh()};
$("#scrim").onclick=closeDrawer;
$("#dhead").addEventListener("click",e=>{const id=e.target.id;if(id==="dClose")closeDrawer();if(id==="dPrev")step(-1);if(id==="dNext")step(1);if(id==="dPhotos"||e.target.classList.contains("big"))openLB(S.persons[cur])});
const db=$("#dbody");
db.addEventListener("click",e=>{const p=S.persons[cur];const t=e.target;
  if(t.closest("#dAccept"))return acceptSugg(p);
  if(t.dataset.alt)return acceptSugg(p,t.dataset.alt);
  const tc=t.closest("[data-t]");if(tc){snap();setField(p,"title",p.title===tc.dataset.t?"":tc.dataset.t);$$("#dTitles .chip").forEach(c=>c.classList.toggle("on",c.dataset.t===p.title));refreshHead();return}
  const rc=t.closest("[data-r]");if(rc){snap();setField(p,"role",rc.dataset.r);$("#fRole").value=p.role;rc.parentElement.querySelectorAll(".chip").forEach(c=>c.classList.toggle("on",c===rc));return}
  const bc=t.closest("[data-b]");if(bc){snap();setField(p,"branch",p.branch===bc.dataset.b?"":bc.dataset.b);$$("#dBranch button").forEach(c=>c.classList.toggle("on",c.dataset.b===p.branch));return}
  const s=t.closest("[data-sw]");if(s){snap();const k=s.dataset.sw;setField(p,k,!p[k]);s.classList.toggle("on",p[k]);refreshHead();if(k==="confirmed"&&p.confirmed)toast(`${label(p)} confirmed ✓`);if(k==="hidden"&&p.hidden&&filter!=="hidden")toast("Hidden","Undo",doUndo);return}
  const f=t.closest("[data-face]");if(f){const id=+f.dataset.face;
    if(e.shiftKey&&lastFace!=null){const a=p.faces.indexOf(lastFace),b2=p.faces.indexOf(id);for(const x of p.faces.slice(Math.min(a,b2),Math.max(a,b2)+1))fsel.add(x)}
    else fsel.has(id)?fsel.delete(id):fsel.add(id);lastFace=id;$$("#dFaces .face").forEach(el=>el.classList.toggle("sel",fsel.has(+el.dataset.face)));syncFaceTools();return}
  if(t.id==="fAll"){if(fsel.size)fsel.clear();else p.faces.forEach(x=>fsel.add(x));$$("#dFaces .face").forEach(el=>el.classList.toggle("sel",fsel.has(+el.dataset.face)));syncFaceTools()}
  if(t.id==="fCover"){snap();p.cover=[...fsel][0];touch(p);fsel.clear();renderDrawer();updateCard(p.id);toast("Cover updated")}
  if(t.id==="fNew")moveFaces(p.id,[...fsel],null);
  if(t.id==="fMove"){const v=$("#fTo").value.trim();const id=(v.match(/Person_\d+/)||[])[0]||S.order.find(i=>live(S.persons[i])&&label(S.persons[i]).toLowerCase()===v.toLowerCase());
    if(!id||!live(S.persons[id])||id===p.id)return toast("Pick a person from the list");moveFaces(p.id,[...fsel],id)}});
db.addEventListener("click",e=>{const f=e.target.closest("[data-roface]");if(f)openLB(S.persons[cur],+f.dataset.roface)});
db.addEventListener("dblclick",e=>{const f=e.target.closest("[data-face]");if(f)openLB(S.persons[cur],+f.dataset.face)});
let editing=null;
db.addEventListener("focusin",e=>{if(e.target.matches("#fName,#fRole,#fNotes")){snap();editing=e.target.id}});
db.addEventListener("input",e=>{const p=S.persons[cur];const m={fName:"name",fRole:"role",fNotes:"notes"}[e.target.id];if(!m)return;p[m]=e.target.value;touch(p);if(m==="name")refreshHead();if(m==="role")$$("[data-r]").forEach(c=>c.classList.toggle("on",c.dataset.r===p.role))});
db.addEventListener("focusout",e=>{if(editing){editing=null;renderFilters();updateCard(cur)}});
function refreshHead(){const p=S.persons[cur];const h=$("#dhead h2");if(h)h.textContent=label(p)}
$("#lbx").onclick=closeLB;$("#lbp").onclick=()=>{lbI=(lbI-1+lbList.length)%lbList.length;drawLB()};$("#lbn").onclick=()=>{lbI=(lbI+1)%lbList.length;drawLB()};
$("#lb").addEventListener("click",e=>{if(e.target.id==="lb")closeLB();const i=e.target.dataset.i;if(i!=null){lbI=+i;drawLB()}});
$("#qm").addEventListener("click",e=>{const t=e.target;if(t.id==="qX")closeQuick();if(t.id==="qSkip"){qIdx++;drawQuick()}if(t.id==="qHide")quickSave(false,true);if(t.id==="qSave")quickSave(false);if(t.id==="qOk")quickSave(true);
  const tc=t.closest("[data-t]");if(tc){const on=tc.classList.contains("on");$$("#qTitles .chip").forEach(c=>c.classList.remove("on"));if(!on)tc.classList.add("on");$("#qName").focus()}
  if(t.id==="qHero"||t.dataset.qf)openLB(S.persons[qQueue[qIdx]],t.dataset.qf?+t.dataset.qf:null)});
$("#qm").addEventListener("keydown",e=>{if(e.key==="Enter"&&!$("#lb").classList.contains("show")){e.preventDefault();quickSave(e.ctrlKey||e.metaKey)}});
$("#bQuick").onclick=openQuick;$("#bAdd").onclick=openAdd;$("#bSave").onclick=()=>{persist();PD.saveNow().then(()=>toast("Saved to Drive ✓"))};$("#bBackup").onclick=saveFile;$("#bSheet").onclick=exportDirectory;$("#bOut").onclick=PD.signOut;$("#bCsv").onclick=exportCSV;$("#bLoad").onclick=()=>$("#file").click();
$("#file").onchange=async e=>{const f=e.target.files[0];if(!f)return;try{const o=JSON.parse(await f.text());snap();S=reconcile(o);persist();refresh();closeDrawer();toast("Loaded "+f.name,"Undo",doUndo)}catch(err){toast("Couldn't read that file")}e.target.value=""};
$("#bTheme").onclick=()=>{const d=document.documentElement;const t=d.dataset.theme==="dark"?"light":"dark";d.dataset.theme=t;try{localStorage.setItem(KEY+".theme",t)}catch(_){}};
$("#bHelp").onclick=()=>setView("help");
$("#tabs").addEventListener("click",e=>{const b=e.target.closest("button");if(!b)return;
  if(b.dataset.v)return setView(b.dataset.v);
  if(b.dataset.act==="quick")return openQuick();if(b.dataset.act==="add")return openAdd();
  if(b.dataset.act==="more"){let m=$("#more");if(!m){m=document.createElement("div");m.id="more";m.className="more";document.body.appendChild(m)}
    const it=(id,l)=>`<button data-click="${id}">${l}</button>`;
    m.innerHTML=`<div class="msheet"><div class="mgrab"></div>${RO?"":it("bSave","Save to Drive now")+it("bSheet","Write Directory sheet")+it("bLoad","Import review file")+it("bBackup","Download backup")+it("bCsv","Export CSV")}${it("bTheme","Light / dark")}${installEvt?'<button data-click="install">Install app</button>':""}${it("bOut","Sign out")}</div>`;
    pushOv("more");m.classList.add("show");
    m.onclick=ev=>{const t=ev.target.closest("[data-click]");if(ev.target===m||t){uiClose("more");if(t){if(t.dataset.click==="install")installEvt?.prompt();else $("#"+t.dataset.click).click()}}}}});$("#helpx").onclick=()=>$("#help").classList.remove("show");$("#help").onclick=e=>{if(e.target.id==="help")$("#help").classList.remove("show")};
document.addEventListener("keydown",e=>{
  const typing=e.target.matches("input,textarea,select");
  if(RO&&(((e.ctrlKey||e.metaKey)&&/^[sz]$/i.test(e.key))||(!typing&&!e.ctrlKey&&!e.metaKey&&/^[qach]$/i.test(e.key))))return;
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="s"){e.preventDefault();persist();return PD.saveNow().then(()=>toast("Saved to Drive ✓"))}
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="z"&&!typing){e.preventDefault();return doUndo()}
  if(e.key==="Escape"&&$("#more")?.classList.contains("show"))return uiClose("more");
  if(e.key==="Escape"&&$("#addm")?.classList.contains("show")){if(typing)e.target.blur();return closeAdd()}
  if($("#addm")?.classList.contains("show"))return;
  if(e.key==="Escape"){if($("#help").classList.contains("show"))return $("#help").classList.remove("show");if($("#lb").classList.contains("show"))return closeLB();if($("#qm").classList.contains("show"))return closeQuick();if(typing)return e.target.blur();if(cur)return closeDrawer();if(picked.size){picked.clear();refresh()}return}
  if($("#lb").classList.contains("show")){if(e.key==="ArrowLeft")$("#lbp").click();if(e.key==="ArrowRight")$("#lbn").click();return}
  if(typing||$("#qm").classList.contains("show"))return;
  if(e.key==="/"){e.preventDefault();$("#q").focus();return}
  if(e.key==="?"){$("#help").classList.add("show");return}
  if(e.key.toLowerCase()==="q"){e.preventDefault();return openQuick()}
  if(cur){const p=S.persons[cur];
    if(e.key==="ArrowRight")step(1);if(e.key==="ArrowLeft")step(-1);
    if(e.key.toLowerCase()==="a")acceptSugg(p);
    if(e.key.toLowerCase()==="c")$('[data-sw="confirmed"]')?.click();
    if(e.key.toLowerCase()==="h")$('[data-sw="hidden"]')?.click()}});
/* init */
try{const t=localStorage.getItem(KEY+".theme")||(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light");document.documentElement.dataset.theme=t;const cw=localStorage.getItem(KEY+".cw");if(cw)document.documentElement.style.setProperty("--cw",cw+"px")}catch(_){}
{const {v,pid}=parseHash();view=v;$$("[data-v]").forEach(b=>{b.classList.toggle("on",b.dataset.v===v);if(b.dataset.v==="review"&&RO)b.remove()});
  $$('#tabs [data-act="quick"],#tabs [data-act="add"]').forEach(b=>RO&&b.remove());document.body.dataset.view=v;history.replaceState(null,"","#"+v);
  refresh();if(pid&&S.persons[pid]&&live(S.persons[pid]))openDrawer(pid)}
}
