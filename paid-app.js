/* Paid · local records and maker. No customer or business data leaves this app. */
(function(){
  'use strict';
  const E = window.PaidEngine, root = document.querySelector('[data-pa]');
  if (!E || !root) return;
  const appBase=new URL('.',document.currentScript?.src||location.href);
  const separateHost=location.hostname==='paid.unfunded.ai';
  const $ = s => root.querySelector(s);
  const esc = v => String(v ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const read = (obj,path) => path.split('.').reduce((v,k)=>v[k],obj);
  function write(obj,path,v){
    const keys = path.split('.'), key = keys.pop();
    keys.reduce((o,k)=>o[k],obj)[key] = v;
  }
  const clone = v => structuredClone(v);
  let state = E.initial(), doc, db, rev = 0, timer, saving = false, dirty = false;
  // Every business is a complete book. state is always books[current].
  let books = [state], current = 0, addedFrom = -1;
  let preview, renderId = 0, page = 0, screen = 'editor', filter = 'All';
  let perSession = '', modalAction, photoTarget, drawing, changed = false;
  const locked = () => doc.void || (doc.type==='Receipt' && doc.paidDate) || doc.receipt || doc.invoice;
  const amount = n => E.money(n,doc.currency);
  const find = id => state.docs.find(d=>d.number===id);
  const title = d => tr(d.type)+' '+d.number;
  const name = d => d.customer.name.trim() || d.customer.company.trim();
  // Sent stays neutral in the list. Only the confirmation of a new action flashes lime.
  function badge(status,d){
    let label=status, tone=status==='Paid'?'pa-good':'';
    if(status==='Overdue'){
      const days=(Date.parse(E.today())-Date.parse(d.due))/86400000;
      label=days+' '+(days===1?'day':'days')+' late';
      tone='pa-bad';
    }
    return `<span class="pa-badge ${tone}">${esc(tr(label))}</span>`;
  }
  let savedTimer, showSaved=false;
  function saved(){
    const el=$('#pa-saved');
    if(!el || !db || !showSaved) return;
    showSaved=false;
    el.hidden=false;
    clearTimeout(savedTimer);
    savedTimer=setTimeout(()=>el.hidden=true,2400);
  }
  function storageNote(){
    $('#pa-storage').textContent = tr(perSession);
    $('#pa-backup-tip').hidden = screen==='backup' || setting() || !(perSession || blocked());
  }
  function volatile(note='This app can’t keep your changes. Save a backup file before you leave.'){
    perSession = note;
    if($('#pa-saved')) $('#pa-saved').hidden=true;
    if(db) db.close();
    db = null;
    if ($('#pa-storage')) storageNote();
  }
  // The password and the non-exportable key live only in this open window.
  let protection=null,changingProtection=false,restoring=false;
  const cryptoReady=()=>Boolean(globalThis.crypto?.subtle);
  const randomBytes=n=>crypto.getRandomValues(new Uint8Array(n));
  function encodeBytes(bytes){
    const pieces=[];
    for(let i=0;i<bytes.length;i+=24576)pieces.push(btoa(String.fromCharCode(...bytes.subarray(i,i+24576))));
    return pieces.join('');
  }
  function decodeBytes(s){
    if(typeof s!=='string')throw Error('format');
    const raw=atob(s),out=new Uint8Array(raw.length);
    for(let i=0;i<raw.length;i++)out[i]=raw.charCodeAt(i);
    return out;
  }
  async function keyFor(password,salt=randomBytes(16)){
    if(salt.length!==16)throw Error('format');
    const material=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveKey']);
    const key=await crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:600000},
      material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
    return {key,salt};
  }
  function cipherParams(iv,lang,kind){
    if(iv.length!==12||!['en','es'].includes(lang))throw Error('format');
    return {name:'AES-GCM',iv,tagLength:128,additionalData:new TextEncoder().encode('Paid/v1/'+kind+'/'+lang)};
  }
  async function seal(book,lock,kind){
    const iv=randomBytes(12);
    const data=await crypto.subtle.encrypt(cipherParams(iv,book.language,kind),lock.key,
      new TextEncoder().encode(JSON.stringify(book)));
    return {paidLock:1,language:book.language,salt:encodeBytes(lock.salt),iv:encodeBytes(iv),
      contents:kind==='records'?data:encodeBytes(new Uint8Array(data))};
  }
  async function unseal(packet,password,kind){
    if(packet.paidLock!==1||packet.salt?.length!==24||packet.iv?.length!==16)throw Error('format');
    const lock=await keyFor(password,decodeBytes(packet.salt));
    const data=await crypto.subtle.decrypt(cipherParams(decodeBytes(packet.iv),packet.language,kind),lock.key,
      kind==='records'?packet.contents:decodeBytes(packet.contents));
    try{
      const book=JSON.parse(new TextDecoder().decode(data));
      readRecords(book);
      return {book,lock};
    }catch{throw Error('unreadable');}
  }
  const passwordField=(label,id='pa-password',fresh=false)=>`<label>${tr(label)}<input type="password" id="${id}" autocomplete="${fresh?'new-password':'current-password'}" autocapitalize="none" spellcheck="false"></label>`;
  function unreadable(packet){
    // Never replace unreadable local records with a new empty book.
    screen='locked';
    root.lang=state.language=packet?.language==='es'?'es':'en';
    root.innerHTML=`<section class="pa-form pa-settings pa-lock">
      <h3>Paid could not read your records</h3>
      ${small('Your saved records are still here. Keep this device as it is. Open your last good backup in Paid on another device.')}
      ${button('retry','Try again','pa-main')}</section>`;
    localize(root);
    $('[data-act="retry"]').onclick=()=>location.reload();
  }
  function unlockScreen(packet){
    screen='locked';
    state.language=packet.language==='es'?'es':'en';
    root.lang=language();
    root.innerHTML=`<div class="pa-brand"><img src="${esc(window.PaidLogo||'paid-logo.svg')}" alt="Paid" width="108" height="40"></div>
      <section class="pa-form pa-settings pa-lock"><h3>Unlock Paid</h3>
      ${passwordField('Password')}
      <p id="pa-unlock-error" class="pa-warning" role="alert"></p>
      ${button('unlock','Unlock','pa-main')}
      ${small('Use the password you chose for Paid. There is no online reset.')}
      </section>`;
    localize(root);
    const field=$('#pa-password'),unlock=$('[data-act="unlock"]'),error=$('#pa-unlock-error');
    if(!cryptoReady()){unlock.disabled=true;error.textContent=tr('This device cannot unlock protected records here. Use an up-to-date copy of Paid.');return;}
    field.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();unlock.click();}};
    unlock.onclick=async()=>{
      if(unlock.disabled)return;
      unlock.disabled=true;error.textContent='';
      try{
        const {book,lock}=await unseal(packet,field.value,'records');
        field.value='';protection=lock;load(book);screen='editor';resumeBook();
      }catch(reason){
        if(reason.message==='unreadable')return unreadable(packet);
        error.textContent=tr('Could not unlock. Check your password. Your records have not been replaced.');
        unlock.disabled=false;field.select();
      }
    };
    field.focus();
  }
  async function open(){
    try {
      const stored = await new Promise((resolve,reject)=>{
        const req = indexedDB.open('boing-paid',1);
        req.onupgradeneeded = () => req.result.createObjectStore('records');
        req.onerror = req.onblocked = reject;
        req.onsuccess = () => {
          db = req.result;
          db.onversionchange = () => volatile();
          const get = db.transaction('records').objectStore('records').get('book');
          get.onsuccess = () => resolve(get.result);
          get.onerror = reject;
        };
      });
      if(stored){
        rev=stored.rev;
        if(stored.data?.paidLock)return unlockScreen(stored.data);
        try{load(stored.data);}catch{return unreadable(stored.data);}
      }
    } catch { volatile(); }
    resumeBook();
  }
  // Unsent documents pick up the details saved in Settings wherever they are still blank.
  // Nothing already typed is replaced, and sent or paid documents never change.
  function fillBlanks(b){
    const B=b.defaults.business,P=b.defaults.pay,text=v=>String(v||'').trim();
    const anyPay=p=>['zelle','venmo','paypal','cashapp','bank','check'].some(k=>text(p[k]))||!!p.cash;
    let changed=false;
    for(const d of b.docs){
      if(d.sent||d.void||d.payments.length)continue;
      for(const k of ['address','email','phone'])if(!text(d.business[k])&&text(B[k])){d.business[k]=B[k];changed=true;}
      if(!anyPay(d.pay)&&anyPay(P)){d.pay=clone(P);changed=true;}
    }
    return changed;
  }
  // ---------- invoices from Claude ----------
  // Only on a device where somebody opened a connection file and said yes. Paid's own page can't connect to anything:
  // link.html does that, and it is only loaded here. It carries the business and customer names, the next invoice
  // number and the invoices made in Claude. Nothing else leaves, and Paid stays the one place where they are kept.
  let link=null,linkFrame=null,linkReady=false,linkBusy=false,linkAgain=false,linkTold='',linkTimer,arrived=[];
  const linkRecord=(mode,work)=>new Promise((resolve,reject)=>{
    const tx=db.transaction('records',mode),request=work(tx.objectStore('records'));
    tx.oncomplete=()=>resolve(request.result);tx.onabort=tx.onerror=()=>reject(Error('link'));
  });
  async function connectLink(key){
    // Reconnecting from another window must not replace its delivery history.
    const existing=await linkRecord('readwrite',store=>{
      const get=store.get('link');
      get.onsuccess=()=>{
        if(get.result?.key!==key)store.put({key,applied:{},done:[]},'link');
      };
      return get;
    });
    return existing?.key===key?existing:{key,applied:{},done:[]};
  }
  async function startLink(){
    if(separateHost||linkFrame||!db||location.protocol==='file:'||self!==top||!state.configured)return;
    try{link=await linkRecord('readonly',store=>store.get('link'))||null;}catch{return;}
    if(!link||linkFrame)return;
    // With two windows open, one of them does the work.
    if(navigator.locks)navigator.locks.request('paid-link',()=>{openLink();return new Promise(()=>{});});else openLink();
  }
  function openLink(){
    if(linkFrame||!link)return;
    linkFrame=document.createElement('iframe');
    linkFrame.hidden=true;linkFrame.title='Claude';linkFrame.src=new URL('link.html',appBase).href;
    document.body.append(linkFrame);
  }
  addEventListener('message',event=>{
    if(!linkFrame||event.source!==linkFrame.contentWindow||event.origin!==location.origin)return;
    const m=event.data||{};
    if(m.ready)linkReady=true;
    if(m.ready||m.bell)linkSync();
    if(m.answer)linkTake(m.answer);
    if(m.failed){linkBusy=false;clearTimeout(linkTimer);linkTimer=setTimeout(linkSync,20000);}
  });
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)linkSync();});
  setInterval(()=>{if(!document.hidden)linkSync();},60000);
  const linkDesk=()=>({zone:Intl.DateTimeFormat().resolvedOptions().timeZone,businesses:books.filter(b=>b.configured).map(b=>({
    name:bizName(b),prefix:b.prefix.Invoice,n:E.number(b,'Invoice').next-1,currency:b.defaults.currency,term:b.defaults.term,
    taxes:b.defaults.taxes.map(t=>({label:t.label,rate:t.rate})),customers:[...new Set(b.docs.map(name).filter(Boolean))]}))});
  let linkSending=null;
  function linkSync(onlyNews=false){
    if(!link||!linkReady||!db)return;
    if(linkBusy){linkAgain=true;return;}
    const desk=JSON.stringify(linkDesk());
    if(onlyNews===true&&desk===linkTold&&!link.done.length)return;
    linkBusy=true;linkSending={desk,done:link.done.slice(),connection:link};
    linkFrame.contentWindow.postMessage({key:link.key,body:{done:linkSending.done,...(desk===linkTold?{}:{desk:JSON.parse(desk)})}},location.origin);
  }
  async function linkTake(answer){
    const sent=linkSending;
    if(!sent)return;
    linkSending=null;
    // Wait before touching the book, so this delivery starts its own guarded save.
    while(db&&(saving||changingProtection||restoring))await new Promise(resolve=>setTimeout(resolve,25));
    if(!db||!link||link!==sent.connection){linkBusy=false;linkSync();return;}
    linkTold=answer.known===false?'':sent.desk;
    const receipt={key:link.key,applied:{...link.applied},done:link.done.filter(d=>!sent.done.includes(d))};
    const items=Array.isArray(answer.items)?answer.items:[],news=[];
    try{
      for(const item of items){
        const r=linkWrite(item,receipt.applied[item.ref]);
        if(r.fresh)news.push(r);
        receipt.done=receipt.done.filter(d=>d.ref!==r.done.ref);receipt.done.push(r.done);
        if(r.fresh&&r.applied)receipt.applied[r.done.ref]=r.applied;
      }
      // Never acknowledge an invoice whose delivery record was not stored with it.
      if(news.length){await save(true,receipt);await flush();}
      else if(items.length||sent.done.length)await writeRecords(undefined,receipt);
      if(link===sent.connection)Object.assign(link,receipt);
    }catch{linkBusy=false;return;}   // not kept here, so Claude is not told it arrived; the next try finds it again
    linkBusy=false;
    if(news.length)announce(news);
    if(items.length||linkAgain){linkAgain=false;linkSync(true);}
  }
  const linkPrint=d=>JSON.stringify([d.customer,d.items,d.notes,d.poNumber,d.jobSite,d.taxes,d.discount,d.shipping,d.deposit,d.date,d.due],
    (k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(x=>[x,v[x]])):v);
  function linkWrite(item,before){
    const b=books.find(x=>x.configured&&bizName(x)===item.biz),o=item.order||{};
    const back=(status,d,note='',fresh=false)=>({fresh,book:b,doc:d,updated:!!before,applied:status==='in'?{rev:item.rev,number:d.number,print:linkPrint(d)}:null,
      done:{ref:item.ref,rev:item.rev,state:status,note,...(d?{number:d.number,total:String(E.totals(d).total),
        doc:{...clone(d),signature:'',attachments:[],business:{...clone(d.business),logo:''},items:d.items.map(i=>({...i,picture:''}))},
        art:{logo:d.business.logo,signature:d.signature}}:{})}});
    if(!b)return back('kept',null,'There is no business called '+item.biz+' in Paid.');
    let d=before&&b.docs.find(x=>x.number===before.number&&x.type==='Invoice');
    if(d&&before.rev>=item.rev)return back('in',d);
    if(d){
      const say=text=>back('kept',d,d.number+' '+text+' Open it in Paid to change it.');
      if(d.void||d.receipt||d.invoice||d.payments.length)return say('is already paid, partly paid or void.');
      if(d.sent)return say('is already marked as sent.');
      if(linkPrint(d)!==before.print)return say('was changed in Paid by hand, so it was left as it is.');
    }
    const old=d&&clone(d),keep={next:b.next.Invoice,created:b.created,changed:b.changed};
    const blank=E.fresh(b,'Invoice'),text=(v,n)=>String(v??'').slice(0,n);
    if(!d){
      d=blank;
      const taken=new Set([...b.docs.map(x=>x.number),...b.deleted]),tail=String(item.number).slice(b.prefix.Invoice.length);
      if(String(item.number).startsWith(b.prefix.Invoice)&&/^\d{1,9}$/.test(tail)&&!taken.has(item.number)){
        d.number=item.number;b.next.Invoice=Math.max(b.next.Invoice,Number(tail)+1);
      }else{const seq=E.number(b,'Invoice');d.number=seq.id;b.next.Invoice=seq.next;}
      b.docs.push(d);b.created++;
    }
    const who=text(o.client,200).trim(),same=x=>[x.customer.name,x.customer.company].some(v=>v.trim().toLowerCase()===who.toLowerCase());
    const known=b.docs.filter(x=>x!==d&&same(x)).pop()?.customer;
    d.customer=known?clone(known):{name:'',company:'',address:'',email:''};
    for(const k of ['name','company','address','email'])if(!d.customer[k]&&!(known&&(k==='name'||k==='company')))d.customer[k]=text(o.to?.[k],400);
    if(!name(d))d.customer.name=who;
    d.items=(Array.isArray(o.items)?o.items:[]).slice(0,200).map(i=>({...E.item(),description:text(i.description,1000),qty:text(i.qty,20),price:text(i.price,20),
      discount:text(i.discount,12),discountType:i.discountType==='amount'?'amount':'%'}));
    d.taxes=Array.isArray(o.taxes)&&o.taxes.length===2?o.taxes.map(t=>({label:text(t.label,60),rate:text(t.rate,12)})):clone(b.defaults.taxes);
    d.notes=[text(o.note,2000),b.defaults.notes].filter(Boolean).join('\n');d.poNumber=text(o.po,40);
    d.date=E.today();
    if(/^\d{1,3}$/.test(o.days)){d.term=['0','7','14','30'].includes(o.days)?o.days:'date';d.due=E.later(d.date,o.days);}
    else{d.term=b.defaults.term;d.due=E.later(d.date,d.term);}
    b.changed=true;
    // Never keep something Paid could not read again.
    let sound=!!name(d)&&d.items.length>0&&d.items.every(i=>i.description.trim()&&E.price(i.price)!==null&&E.units(i.qty,4)>0n)&&E.totals(d).total>=0n;
    if(sound)try{readRecords(clone(packed()));}catch{sound=false;}
    if(!sound){
      if(old)Object.assign(d,old);else b.docs.splice(b.docs.indexOf(d),1);
      Object.assign(b,{created:keep.created,changed:keep.changed});b.next.Invoice=keep.next;
      return back('kept',null,'Paid could not read this invoice.');
    }
    // An invoice being started on the screen moves on to the next free number.
    if(b===state&&!state.docs.includes(doc))doc.number=E.number(state,doc.type).id;
    const total=String(E.totals(d).total);
    return back('in',d,total===String(item.total)?'':'The total in Paid is '+E.money(E.totals(d).total,d.currency)+', different from what Claude worked out. Check it in Paid.',true);
  }
  function announce(news){
    for(const r of news){arrived=arrived.filter(a=>a.doc!==r.doc);arrived.push(r);}
    const typing=root.contains(document.activeElement)&&document.activeElement.matches('input,textarea,select');
    if(!$('dialog')?.open&&!typing&&(['list','money'].includes(screen)||(screen==='editor'&&(news.some(r=>r.doc===doc)||!state.docs.includes(doc)))))redraw();
    showArrived();
  }
  function showArrived(){
    const place=$('#pa-body');if(!place)return;
    $('#pa-arrived')?.remove();
    if(!arrived.length||setting()||['locked','backup','welcome'].includes(screen))return;
    const box=document.createElement('div');box.id='pa-arrived';box.setAttribute('role','status');
    box.innerHTML=arrived.map((r,i)=>`<div><p data-raw>${esc(tr(r.updated?'{number} for {name} was changed from Claude.':'{number} for {name} came from Claude.').replace('{number}',r.doc.number.replace(/-/g,'\u2011')).replace('{name}',name(r.doc)))}</p>${button('arrivedOpen:'+i,'Open')}</div>`).join('');
    localize(box);place.before(box);
  }
  function askLink(key){
    if(separateHost)return tell(language()==='es'?'La conexión con Claude sigue en unfunded.ai/paid/. Usa tu icono anterior para las facturas de Claude.':'Claude is still connected through unfunded.ai/paid/. Use your original Paid icon for invoices from Claude.','pa-bad');
    if(location.protocol==='file:'||!db)return tell('This copy of Paid can’t connect to Claude. Add Paid from unfunded.ai to your Dock or home screen first.','pa-bad');
    if(!state.configured)return tell('Set up Paid first. Then open the connection file again.','pa-bad');
    dialog('Connect Paid to Claude?',small('Invoices you make in Claude then appear here by themselves.')+
      small('For that, Paid sends your business and customer names and those invoices through unfunded.ai. Without a connection, nothing you write leaves this device.'),'Connect',async()=>{
        try{link=await connectLink(key);}catch{tell('Could not connect. Try again.','pa-bad');return;}
        if(linkFrame){linkTold='';linkSync();}else startLink();
        if(setting())redraw();
        tell('Connected to Claude.','pa-good');
      });
  }
  const linkBox=()=>link?`<fieldset id="pa-link"><legend>Claude</legend><div class="pa-fields">${small('Connected. Invoices you make in Claude appear here by themselves.')}${actions(button('unlink','Disconnect'))}</div></fieldset>`:'';
  function resumeBook(){
    setTimeout(startLink,0);
    const filled=books.map(fillBlanks).some(Boolean);
    if(filled&&db)save();
    doc = find(state.active) || E.fresh(state);
    if(state.configured){scheduled();doc=find(state.active)||E.fresh(state);if(doc.type==='Invoice'&&!locked()) step=state.guideStep;build();showNews();} else if(books.length===1&&!state.docs.length) welcome(0); else preferences('setup');
  }
  // What's new: shown once on each device after an update, to everyone who has set up Paid, oldest unseen first,
  // one a day at most (one each time Paid opens). For the next update, add an entry with a later id (ids are
  // compared as text) and its words in English and Spanish (es.js). An entry with items shows them as cards with
  // Show me where (the Help tour) and Turn them on; an entry without items has one Close button.
  const newsList=[{id:'2026-12-20b',kicker:'New in Paid · December 2026',title:'See what you made. Log every mile.',
    lead:'Two new tools for tax time. Free, and they stay on your device. Turn on only what you need.',
    items:[
      {title:'Money out',text:'Add what you spend, like gas, supplies or the phone bill, one line after another. Keep a photo of the receipt if you like.',
        sub:'Then see money in, money out and what you made, by month, quarter or year.',tour:'moneyOut'},
      {title:'Mileage book',text:'One line for each trip: from, to and how many miles. Press Enter and a new empty line opens underneath.',
        sub:'Paid adds up your miles and what they are worth at the IRS rate.',tour:'miles'}]},
    // (22 Dec 2026) The words on every PDF page are now real text too (paid.js, hiddenText). The PDFs look the same.
    {id:'2026-12-22',kicker:'New in Paid · December 2026',title:'Your PDFs can be searched now.',
      lead:'The words in your invoices, estimates and receipts can be found and copied. Look for a customer’s name or an amount inside a PDF, or copy it out. They look exactly the same as before.'},
    // (23 Dec 2026) Credits carried over, job site and PO number, tax on some lines, prices with four decimals.
    {id:'2026-12-23',kicker:'New in Paid · December 2026',title:'Credits, job sites and tax on some lines.',
      lead:'Four things small businesses asked for. Free, as always, and they stay on your device.',
      items:[
        {title:'Prices like $0.1909',text:'Price each now takes up to four decimals, for prices per square foot or per gallon.',
          sub:'Paid rounds the line total to the cent.',tour:'unitPrice'},
        {title:'Credits',text:'Take money off a bill, like a vacancy credit. Tap Make it a credit under a line.',
          sub:'If a customer paid too much, record all of it. Paid offers the rest on their next invoice.',tour:'credit'},
        {title:'Job site and PO number',text:'Show which building you worked at and the customer’s PO or work order number.',
          sub:'They only appear on the invoice when you fill them in.',tour:'poSite'},
        {title:'Tax on some lines only',text:'Leave a line out of sales tax, such as labor. Tap Don’t tax this line.',
          sub:'The invoice shows what the tax was worked out on.',tour:'lineTax'}]}];
  const latestNews=newsList[newsList.length-1].id;
  let newsShown=false;
  function nextNews(){let seen='';try{seen=localStorage.getItem('paid-news')||'';}catch{return null;}return newsList.find(n=>n.id>seen)||null;}
  // It counts as seen only once it is really on screen. If the backup screen, the lock screen, another box
  // or the restart that installs an update gets in the way, it tries again on the next screen.
  function showNews(){
    if(newsShown||!nextNews()||!state.configured||!['editor','list','money'].includes(screen))return;
    newsShown=true;
    setTimeout(()=>{
      const news=nextNews();
      if(!news||$('dialog')?.open||!['editor','list','money'].includes(screen)){newsShown=false;return;}
      newsDialog(news);
      try{localStorage.setItem('paid-news',news.id);}catch{}
    },1500);
  }
  function newsDialog(news){
    const box=$('dialog'),cards=!!news.items?.length;
    box.innerHTML=`<p class="pa-news-kicker">${esc(tr(news.kicker))}</p>
      <h3 id="pa-question" class="pa-news-title" tabindex="-1" autofocus>${esc(tr(news.title))}</h3>
      <p class="pa-news-lead">${esc(tr(news.lead))}</p>
      ${cards?`<div class="pa-news-grid">${news.items.map(n=>`<section class="pa-news-card">
        <h4>${esc(tr(n.title))}</h4><p>${esc(tr(n.text))}</p><p class="pa-news-sub">${esc(tr(n.sub))}</p>
        ${button('newsShow:'+n.tour,'Show me where','pa-news-show')}</section>`).join('')}</div>
      ${actions(button('cancel','Close'),button('confirm','Turn them on','pa-main'))}`:`<div class="pa-news-end">${actions(button('confirm','Close','pa-main'))}</div>`}`;
    box.classList.add('pa-news');box.classList.toggle('pa-news-short',!cards);
    modalAction=()=>{box.classList.remove('pa-news','pa-news-short');if(cards)chooseTools();};
    box.addEventListener('close',()=>box.classList.remove('pa-news','pa-news-short'),{once:true});
    localize(box);
    if(!box.open)box.showModal();
    help();
  }
  function newsShow(id){
    const box=$('dialog');box.classList.remove('pa-news','pa-news-short');box.close();
    setTimeout(()=>window.PaidHelp?.tour?.(root,id),60);
  }
  // Encryption finishes before opening the transaction. The revision check and write stay atomic.
  async function commitBook(snapshot,lock,receipt){
    const data=lock?await seal(snapshot,lock,'records'):snapshot;
    await writeRecords(data,receipt);
  }
  function writeRecords(data,receipt){
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('records','readwrite'),store=tx.objectStore('records');
      const get=store.get('book');
      const paired=receipt&&store.get('link');
      let conflict=false;
      (paired||get).onsuccess=()=>{
        if((get.result?.rev||0)!==rev){conflict=true;tx.abort();return;}
        if(receipt&&paired.result?.key!==receipt.key){tx.abort();return;}
        try{
          if(data!==undefined)store.put({rev:rev+1,data},'book');
          if(receipt)store.put(receipt,'link');
        }catch{
          try{tx.abort();}catch{ /* The storage failure already aborted it. */ }
        }
      };
      tx.oncomplete=()=>{if(data!==undefined)rev++;resolve();};
      tx.onabort=()=>reject(Error(conflict?'conflict':'save'));
    });
  }
  async function save(modified=true,receipt){
    if(modified)state.changed=true;
    if(screen==='editor')state.guideStep=step;
    dirty=true;
    if(!db||saving||changingProtection)return;
    dirty=false;saving=true;
    try{
      await commitBook(lean(clone(packed())),protection,receipt);
      saving=false;
      if(dirty)save(false);else saved();
      if(link){clearTimeout(linkTimer);linkTimer=setTimeout(()=>linkSync(true),1200);}
    }catch(error){
      saving=false;dirty=true;
      volatile(error.message==='conflict'?'Another window saved changes. Save a backup of this window before reloading.':undefined);
    }
  }
  async function flush(){
    while(db&&saving)await new Promise(resolve=>setTimeout(resolve,25));
    if(!db||dirty)throw Error('save');
  }
  // One business saves exactly as before, so older copies of Paid can still open it.
  // Large text is the original layout. It is not written down, so copies of Paid from before
  // the text size choice can still open these records and backups.
  // Money out and Miles are only written down once used, for the same reason.
  const unused=(k,v)=>(k==='spending'||k==='trips')&&(v===false||Array.isArray(v)&&!v.length)||k==='mileRate'&&v===''||
    // Job site, PO number, carried credit and tax-free lines too (20 Dec 2026).
    k==='poSite'&&v===false||['jobSite','poNumber','creditFrom','creditAmount'].includes(k)&&v===''||k==='taxable'&&v===true;
  const leanKey=(k,v)=>k==='textSize'&&v==='Large'||unused(k,v)?undefined:v;
  function lean(copy){
    for(const b of copy.version===4?copy.businesses:[copy]){
      for(const d of [b.defaults,...b.docs])if(d.textSize==='Large')delete d.textSize;
      for(const k of ['spending','trips','mileRate']){
        if(unused(k,b[k]))delete b[k];
        if(b.tools&&unused(k,b.tools[k]))delete b.tools[k];
      }
      if(b.tools&&unused('poSite',b.tools.poSite))delete b.tools.poSite;
      for(const d of b.docs){
        for(const k of ['jobSite','poNumber','creditFrom','creditAmount'])if(unused(k,d[k]))delete d[k];
        for(const row of d.items||[])if(row.taxable===true)delete row.taxable;
      }
    }
    return copy;
  }
  function packed(){
    for(const b of books)b.language=state.language;
    return books.length===1?state:{version:4,language:state.language,current,businesses:books};
  }
  function readRecords(data){
    if(data?.version===4){
      const keys=['version','language','current','businesses'];
      if(Object.keys(data).length!==keys.length||!keys.every(k=>Object.hasOwn(data,k))||!Array.isArray(data.businesses)||
        data.businesses.length<1||data.businesses.length>500||!Number.isInteger(data.current)||
        data.current<0||data.current>=data.businesses.length||!['en','es'].includes(data.language))throw Error('backup');
      for(const b of data.businesses){if(b?.version===4)throw Error('backup');validate(b);b.language=data.language;}
      return {list:data.businesses,at:data.current};
    }
    validate(data);
    return {list:[data],at:0};
  }
  function load(data){
    const r=readRecords(data);
    books=r.list;current=r.at;state=books[current];
  }
  const bizName=b=>b.defaults.business.name.trim()||tr('New business');
  const fileSafe=v=>String(v).replace(/[\\/:*?"<>|\x00-\x1f]/g,' ').replace(/\s+/g,' ').trim();
  const fileTag=()=>books.length>1?fileSafe(bizName(state))+' ':'';
  const lateIn=b=>b.docs.filter(d=>E.status(d)==='Overdue').length;
  const repeatsIn=b=>b.docs.filter(d=>!d.void&&(d.repeatReady||(d.repeat&&d.nextRepeat&&d.nextRepeat<=E.today()))).length;
  function dot(b){
    const n=bizName(b);
    // A business on the default black gets its own colour here, so two dots never look the same.
    const own=b.defaults.business.accent,palette=Object.values(E.accents),i=Math.max(0,books.indexOf(b));
    const color=own!==E.accents.Black||!i?own:palette[1+(i-1)%(palette.length-1)];
    return `<span class="pa-biz-dot" style="background:${esc(color)}" aria-hidden="true">${esc(Array.from(n)[0]?.toUpperCase()||'?')}</span>`;
  }
  function businessChip(){
    if(books.length<2||['backup','locked'].includes(screen))return '';
    return `<div class="pa-biz"><button type="button" class="pa-biz-chip" data-act="businesses" aria-haspopup="dialog" aria-label="${esc(tr('Switch business'))}">
      ${dot(state)}<span class="pa-biz-name" data-raw>${esc(bizName(state))}</span>
      <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m7 10 5 5 5-5"/></svg></button></div>`;
  }
  function switchTo(i,then){
    if(!books[i])return;
    const keepList=screen==='list',lang=state.language;
    current=i;state=books[i];state.language=lang;
    if(!keepList)filter='All';
    query='';historyKey='';year='';views.clear();lastView='';step=-1;page=0;pendingStart=null;
    scheduled();
    doc=find(state.active)||E.fresh(state);
    if(!state.configured)preferences('setup');
    else if(then)then();
    else if(keepList){screen='list';save(false);build();go('#pa-top');}
    else select(doc);
  }
  function businessMenu(){
    dialog('Your businesses',books.map((b,i)=>{
      const late=lateIn(b),ready=repeatsIn(b);
      return `<button type="button" class="pa-biz-row" data-act="switch:${i}"${i===current?' aria-current="true"':''}>${dot(b)}
        <span class="pa-biz-name" data-raw>${esc(bizName(b))}</span><span class="pa-biz-notes">
        ${late?`<span class="pa-badge pa-bad">${late} ${tr(late===1?'late bill':'late bills')}</span>`:''}
        ${ready?`<span class="pa-badge">${ready} ${tr(ready===1?'repeat ready':'repeats ready')}</span>`:''}
        ${i===current?`<span class="pa-biz-here">${tr('You’re here')}</span>`:''}</span></button>`;
    }).join(''),'Add a business',()=>{addBusiness();return false;});
  }
  function addBusiness(){
    if(setting()&&screen!=='settings')return;
    const from=state.configured?bizName(state):'';
    dialog('Add a business',small('Each business keeps its own invoices, customers, numbers and payment details. One backup saves all of them.')+
      (from?`<label class="pa-check"><input type="checkbox" id="pa-copy-business"><span>${esc(tr('Copy payment details and settings from'))} <strong data-raw>${esc(from)}</strong></span></label>`:''),
      'Add business',()=>{
        const copy=$('#pa-copy-business')?.checked,b=E.initial();
        Object.assign(b,{language:state.language,guided:state.guided,since:E.today()});
        // A new business writes its papers in the same language as the one you are in.
        b.defaults.lang=state.defaults.lang;
        if(copy){
          const d=clone(state.defaults);
          d.business={...b.defaults.business,accent:d.business.accent};d.notes='';d.signature='';
          Object.assign(b,{defaults:d,tools:clone(state.tools),quickbooksItem:state.quickbooksItem});
        }
        if(setting())doc=prior;
        addedFrom=current;books.push(b);switchTo(books.length-1);
      });
  }
  function cancelAdd(){
    if(state.configured||books.length<2)return;
    const gone=current;books.splice(gone,1);
    let back=addedFrom>=0&&addedFrom!==gone&&addedFrom<=books.length?addedFrom:0;
    if(back>gone)back--;
    addedFrom=-1;switchTo(Math.min(back,books.length-1));
  }
  function removeBusiness(){
    if(books.length<2)return;
    if(setting())doc=prior;
    const ask=()=>{
      const n=state.docs.length,label=bizName(state);
      dialog('Remove '+label+'?',`<strong data-raw>${esc(label)}</strong>`+
        `<p class="pa-small"><span data-raw>${n}</span> ${esc(tr(n===1?'document will be deleted from this app.':'documents will be deleted from this app.'))}</p>`+
        small('Your other businesses stay as they are. Your last backup still has this business.'),'Yes, remove it',()=>{
          dialog('Remove for good?',`<strong data-raw>${esc(label)}</strong>`+small('This cannot be undone.'),'Remove business',()=>{
            if(books.length<2)return;
            books.splice(current,1);addedFrom=-1;
            switchTo(0);tell('Business removed.','pa-good');
          });
          return false;
        });
    };
    if(books.some(b=>b.changed))requestBackup(ask,false,'Save your changes before removing a business.');else ask();
  }
  function allOwed(){
    const rows=[];
    books.forEach((b,bi)=>b.docs.forEach((d,i)=>{
      if(d.type==='Invoice'&&['Sent','Overdue'].includes(E.status(d))&&E.totals(d).due>0n)rows.push({bi,d,i});
    }));
    return rows;
  }
  function allLine(){
    if(books.length<2||historyKey)return '';
    const rows=allOwed(),late=rows.filter(r=>E.status(r.d)==='Overdue').length;
    return `<button type="button" class="pa-all-biz" data-act="allBusinesses"><span class="pa-all-label">${tr('All businesses')}</span>
      <strong>${sumBy(rows.map(r=>r.d),d=>E.totals(d).due)}</strong>
      <span class="pa-all-note">${late?`<span class="pa-all-late">${late} ${tr(late===1?'late bill':'late bills')}</span> · `:''}${rows.length} ${tr(rows.length===1?'open bill':'open bills')}</span></button>`;
  }
  function allBusinesses(){
    const rows=allOwed(),priority=d=>E.status(d)==='Overdue'?0:1;
    dialog('All businesses',books.map((b,bi)=>{
      const mine=rows.filter(r=>r.bi===bi).sort((a,c)=>priority(a.d)-priority(c.d)||a.d.due.localeCompare(c.d.due));
      return `<div class="pa-all-group"><h4>${dot(b)}<span data-raw>${esc(bizName(b))}</span></h4>`+
        (mine.map(r=>`<button type="button" class="pa-all-bill" data-act="bill:${bi}.${r.i}"><span><strong data-raw>${esc(name(r.d)||r.d.number)}</strong><small data-raw>${esc(r.d.number)}</small></span>
          <span class="pa-right"><strong>${E.money(E.totals(r.d).due,r.d.currency)}</strong>${badge(E.status(r.d)==='Overdue'?'Overdue':E.totals(r.d).paid?'Part paid':'Unpaid',r.d)}</span></button>`).join('')||small('Nothing owed.'))+'</div>';
    }).join(''),'Close',()=>{});
    $('dialog [data-act="cancel"]').hidden=true;
  }
  function protect(){
    if(backupBusy)return;
    if(!db||!cryptoReady())return tell('Protection needs a device that can save and lock records. Save a backup first.','pa-bad');
    const remove=Boolean(protection);
    const fields=remove?passwordField('Current password'):
      passwordField('New password','pa-password',true)+passwordField('Repeat password','pa-repeat-password',true);
    dialog(remove?'Turn off the password?':'Protect Paid',
      small(remove?'Records here and new backups will no longer be encrypted. Older protected backups still need their password.':
      'Use at least 15 characters. Try several unrelated words. This protects your saved records and new backups. It does not lock old files, PDFs or spreadsheets.')+
      fields+small(remove?'Keep your old password for earlier backups.':'Save this password somewhere safe. There is no reset if you lose it.')+
      '<p id="pa-protection-error" class="pa-warning" role="alert"></p>',remove?'Turn off password':'Turn on password',async()=>{
        const field=$('#pa-password'),password=field.value,error=$('#pa-protection-error');
        const fail=msg=>{error.textContent=tr(msg);return false;};
        if(changingProtection)return false;
        if(!remove){
          if(Array.from(password.trim()).length<15)return fail('Use at least 15 characters.');
          if(password!==$('#pa-repeat-password').value)return fail('The passwords don’t match. Enter them again.');
        }
        const box=$('dialog'),prevent=e=>e.preventDefault();
        box.addEventListener('cancel',prevent);box.inert=true;
        try{
          await flush();
          changingProtection=true;
          let next=null;
          if(remove){
            const check=await seal(lean(clone(packed())),protection,'records');
            try{await unseal(check,password,'records');}catch{return fail('Check your current password.');}
          }else next=await keyFor(password);
          if(!box.isConnected||!box.open)return false;
          await commitBook(lean(clone(packed())),next);
          protection=next;
          box.querySelectorAll('input[type=password]').forEach(el=>el.value='');
          build();
          tell(remove?'Password turned off.':'Password on. Save a new protected backup.','pa-good');
        }catch{return fail('Paid could not change the password setting. Keep your current backup.');}
        finally{
          box.removeEventListener('cancel',prevent);box.inert=false;changingProtection=false;
          if(dirty&&db)save(false);
        }
      });
    $('dialog').addEventListener('close',()=>{root.querySelectorAll('dialog input[type=password]').forEach(field=>field.value='');},{once:true});
  }
  async function lockNow(){
    if(!protection||changingProtection)return;
    root.inert=true;
    try{
      await flush();
      root.replaceChildren();
      location.reload();
    }catch{root.inert=false;tell('Save a backup before leaving. This device could not save your latest changes.','pa-bad');}
  }
  addEventListener('pageshow',event=>{if(event.persisted&&protection)lockNow();});
  // A new version of Paid takes over right away. Paid restarts by itself when that cannot
  // interrupt anyone: straight after opening, before any tap, or while the window is out of sight.
  if(navigator.serviceWorker&&navigator.serviceWorker.controller){
    let touched=false,pending=false;
    const opened=Date.now();
    root.addEventListener('pointerdown',()=>touched=true,true);
    root.addEventListener('keydown',()=>touched=true,true);
    const restart=async()=>{try{await flush();}catch{return;}location.reload();};
    navigator.serviceWorker.addEventListener('controllerchange',()=>{
      if(pending)return;pending=true;
      if(document.hidden||(!touched&&Date.now()-opened<20000))restart();
      else document.addEventListener('visibilitychange',()=>{if(document.hidden)restart();});
    });
  }
  addEventListener('beforeunload',event=>{
    if((db&&(dirty||saving||changingProtection||restoring))||(!db&&dirty&&books.some(b=>b.changed))){
      event.preventDefault();event.returnValue=true;
    }
  });
  let prior, prefs;
  const setting = () => ['setup','settings','once'].includes(screen);
  function migrate(book){
    if(book.version===1){
      const blank=E.initial();
      const last=book.docs.at(-1);
      book.defaults={...blank.defaults,...book.defaults};
      if(last){
        book.defaults.taxes=clone(last.taxes);
        if(last.term!=='date') book.defaults.term=last.term;
        if(!book.defaults.business.name) book.defaults.business=clone(last.business);
      }
      Object.assign(book,{version:2,language:'en',configured:Boolean(book.docs.length||book.defaults.business.name),guided:true});
      for(const d of book.docs) d.lang='en';
    }
    if(book.version===2){
      Object.assign(book,{version:3,deleted:[],created:book.docs.length,changed:book.docs.length!==book.backedUp,lastBackup:'',since:E.today()});
      for(const d of [book.defaults,...book.docs]){
        Object.assign(d,{feeValue:'',feeType:'amount'});d.pay.cashapp='';
        if(d===book.defaults) continue;
        Object.assign(d,{payments:[],attachments:[],void:false,partial:false,repeat:'',nextRepeat:'',repeatReady:false,appliedFee:''});
        for(const i of d.items) Object.assign(i,{discount:'',discountType:'%'});
        if(d.type==='Invoice' && d.receipt){
          const r=book.docs.find(row=>row.number===d.receipt);
          if(!r) throw Error('receipt');
          const due=E.totals(d).due;
          if(due) d.payments.push({amount:fixed(due),date:r.paidDate,method:r.method,receipt:r.number});
        }
      }
    }
    return book;
  }
  const fixed=n=>String(n/100n)+'.'+String(n%100n).padStart(2,'0');
  const language=()=>setting()?prefs.language:state.language;
  function tr(value,lang=language()){
    const words=window.PaidWords?.[lang]?.ui;
    if(!words || !value) return value;
    if(Object.hasOwn(words,value)) return words[value];
    for(const [pattern,key] of [
      [/^(\d+) days late$/,'{n} days late'],[/^(\d+) day late$/,'{n} day late'],
      [/^Describe item (\d+)\.$/,'Describe item {n}.'],
      [/^Enter a quantity greater than zero for item (\d+)\.$/,'Enter a quantity greater than zero for item {n}.'],
      [/^Enter the price of item (\d+) with up to two decimal places\.$/,'Enter the price of item {n} with up to two decimal places.'],
      [/^Check the rate for tax (\d+)\.$/,'Check the rate for tax {n}.'],
      [/^Backup size: (.+) MB$/,'Backup size: {n} MB'],
      [/^Remove (.+)\?$/,'Remove {n}?'],[/^Void (.+)\?$/,'Void {n}?'],[/^Delete (.+)\?$/,'Delete {n}?'],
      [/^Add late fee · (.+)$/,'Add late fee · {n}'],
      [/^This adds (.+) to the invoice and reminder\.$/,'This adds {n} to the invoice and reminder.'],
      [/^It contains (\d+) documents?\..+$/,'Restore {n} documents'],
      [/^(.+) exceeds 1,000 rows\..+$/,'Too many rows for {n}']
    ]){
      const match=String(value).match(pattern);
      if(match && words[key]) return words[key].replace('{n}',()=>match[1]);
    }
    return value;
  }
  function localize(node){
    if(!node || language()==='en')return;
    const walker=document.createTreeWalker(node,NodeFilter.SHOW_TEXT);
    for(let n=walker.nextNode();n;n=walker.nextNode()){
      if(n.parentElement.closest('textarea, [data-pick], [data-lang], [data-doc-lang], [data-act^="customer:"], .pa-from strong, .ph-dialog, [data-raw]')) continue;
      const s=n.data.trim(),t=tr(s);
      if(s!==t)n.data=n.data.replace(s,()=>t);
    }
    for(const el of node.querySelectorAll('[placeholder]')) el.placeholder=tr(el.placeholder);
  }
  const dateText=(value,lang=language())=>lang==='es'&&value && !isNaN(Date.parse(value))?
    E.esDate(value):E.dateLabel(value);
  const paper=(d,key)=>window.PaidWords[d.lang]?.[key]||key;
  const paperTitle=d=>paper(d,d.type)+' '+d.number;
  function letter(d,tone){
    const words=window.PaidWords[d.lang].letters;
    const fields={name:name(d),number:d.number,amount:E.money(E.totals(d).due,d.currency),date:dateText(d.due,d.lang),
      business:d.business.name,fee:E.totals(d).fee?words.fee+' '+E.money(E.totals(d).fee,d.currency)+'\n':'',type:paper(d,d.type).toLowerCase()};
    return words[tone].replace(/\{(\w+)\}/g,(_,key)=>fields[key]);
  }
  function preferences(mode){
    if(!setting()) prior=doc;
    screen=mode;
    prefs={quickbooksItem:state.quickbooksItem,prefix:clone(state.prefix),next:clone(state.next),language:state.language};
    doc=clone(mode==='once'?prior:state.defaults);
    build();go('#pa-top');
  }
  function numberField(type,setup=false){
    const input=`<label>${setup?'Next invoice number':'Next number'}<input data-next="${type}" inputmode="numeric" maxlength="11" value="${esc(prefs.next[type])}"></label>`;
    return setup?input:pair(`<label>${type} prefix<input data-prefix="${type}" maxlength="18" value="${esc(prefs.prefix[type])}"></label>`,input);
  }
  const toolNames=[
    ['hours','Hours and minutes'],['discounts','Discounts'],['charges','Tax, shipping and deposit'],
    ['repeat','Repeat invoice'],['notes','Notes and signature'],['attachments','Attachments for customers'],
    ['poSite','PO number and job site'],
    ['costs','Private job costs'],['approval','Extra work and customer approval'],
    ['statement','Statement and customer PDFs'],['books','QuickBooks and my accountant'],
    ['spending','Money out'],['trips','Mileage book']
  ];
  const spendCategories=['Supplies and materials','Tools and equipment','Gas and vehicle','Phone and internet','Rent and utilities',
    'Insurance','Advertising','Meals','Travel','Office','Fees and software','Helpers and subcontractors','Other'];
  const enabled=k=>state.tools[k];
  const gearIcon=`<svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round">
    <path d="M10 2h4l.7 2.5 2 .9 2.3-1.1 2.7 3-1.4 2.2.6 2.1 2 1.4-1 3.8-2.6.1-1.5 1.7.2 2.3-3.7 1.5-1.7-2h-2.1l-1.8 1.7-3.5-1.9.4-2.6-1.4-1.7-2.4-.4L1 11.7l2.3-1.2.8-2.1L3 6.2l3-2.5 2.3 1.1 1.2-.5Z"/><circle cx="12" cy="12" r="3.5"/></svg>`;
  function guideButton(form){
    return '<button type="button" data-ph-now>'+'Guide me'+'</button>';
  }
  // Welcome: language first, then three steps with annotated pictures, then the tools people miss.
  // Shown once, before setup. Settings can show it again (without the language page).
  let wstep=0,wback=false,wtools=null;
  const wsteps=[
    {title:'Add your business once',notes:['Your business or full name.','Your address, phone and email. A proper invoice needs them.','How customers pay you: Zelle, bank transfer, checks or cash.'],
      after:'You do this one time. Change it anytime in Settings.'},
    {title:'Make the invoice',notes:['Who the invoice is for.','What you did, how many, and the price. Add as many lines as you need.','The preview shows the real invoice while you type.','See it bigger to read it up close. Smaller text fits more lines on a page.'],
      after:'Everything saves by itself on this device.'},
    {title:'Send it and get paid',notes:['Download PDF saves the invoice on your phone or computer. Attach it to an email or a text.','Mark as sent once the customer has it.','Record a payment when money comes in, even part of it.'],
      after:'Who owes me, at the top, lists every bill that is still open.'}
  ];
  const toolNotes={hours:'Bill by the hour, like 2 hours 30 minutes.',discounts:'Take money off a line or the whole bill.',
    charges:'Add sales tax, shipping or a deposit.',repeat:'Send the same bill every week or month.',notes:'Add a thank-you note, terms or your signature.',
    attachments:'Add photos or PDFs for the customer.',costs:'See what you made on a job. Customers never see it.',
    approval:'Get a signature for extra work before you do it.',statement:'One page with everything a customer owes.',
    books:'Files for QuickBooks and your accountant.',spending:'Track what you spend, with receipt photos.',
    trips:'Log the miles you drive for work.',poSite:'For customers who ask for their PO or work order number, or which building you worked at.'};
  function welcome(at=0,again=false){
    if(!again&&!setting())prior=null;
    screen='welcome';wstep=at;wback=again;wtools={...state.tools};
    build();go('#pa-top');
  }
  function welcomeScreen(){
    const total=wsteps.length;
    if(wstep===0) return `<section class="pa-welcome pa-welcome-lang" data-raw>
      <h2>Welcome to Paid<span>Bienvenido a Paid</span></h2>
      <p>Free invoices, estimates and receipts. Your records stay on this device.<span>Facturas, cotizaciones y recibos gratis. Tus datos se quedan en este dispositivo.</span></p>
      <h3>Choose your language<span>Elige tu idioma</span></h3>
      <div class="pa-welcome-langs">${button('wlang:en','English','pa-main')}${button('wlang:es','Español','pa-main')}</div>
      <p class="pa-small">Your invoices will be in this language too. You can change it later in Settings.<span>Tus facturas también saldrán en este idioma. Puedes cambiarlo después en Configuración.</span></p>
      <p class="pa-small pa-welcome-restore">Moving from another device?<span>¿Vienes de otro equipo?</span></p>${button('restore','Open a backup file · Abrir copia de seguridad','pa-link')}</section>`;
    if(wstep<=total){
      const i=wstep-1,st=wsteps[i],lang=language(),pic=window.PaidWelcome?.[lang]?.[i],lay=window.PaidWelcome?.layout?.[lang]?.['w'+(i+1)];
      const dots=lay?lay.dots.map(([x,y],k)=>`<span class="pa-welcome-dot" style="left:${x}%;top:${y}%">${k+1}</span>`).join(''):'';
      return `<section class="pa-welcome">
        <p class="pa-welcome-count">${tr('Step')} ${wstep} ${tr('of')} ${total}</p>
        <h2>${esc(tr(st.title))}</h2>
        <div class="pa-welcome-step">
          <figure class="pa-welcome-pic"${lay?` style="aspect-ratio:${lay.ratio}"`:''}>${pic?`<img src="${pic}" alt="">`:''}${dots}</figure>
          <div><ol class="pa-welcome-notes">${st.notes.map(n=>`<li>${esc(tr(n))}</li>`).join('')}</ol>
          <p class="pa-welcome-after">${esc(tr(st.after))}</p></div>
        </div>
        ${welcomeNav()}</section>`;
    }
    const rows=toolNames.map(([k,label])=>`<label class="pa-welcome-tool"><span><strong>${esc(tr(label))}</strong><small>${esc(tr(toolNotes[k]))}</small></span>
      <input type="checkbox" role="switch" data-wtool="${k}" ${wtools[k]?'checked':''}></label>`).join('');
    return `<section class="pa-welcome">
      <h2>${esc(tr('Paid can do more'))}</h2>
      <p class="pa-welcome-lead">${esc(tr('Turn on what you need. Paid stays simple until you do. Change this anytime in More tools.'))}</p>
      <div class="pa-welcome-tools">${rows}</div>
      <h3>${esc(tr('Always included'))}</h3>
      <ul class="pa-welcome-always">${['Part payments','Estimates that turn into invoices','Cash sale receipts','Who owes me and Money in','More than one business','Backups and a password']
        .map(t=>`<li>${esc(tr(t))}</li>`).join('')}</ul>
      ${welcomeNav(true)}</section>`;
  }
  function welcomeNav(last=false){
    const back=wstep>1||(wstep===1&&!wback)?button('wprev','Back'):'';
    const next=last?button('wdone',wback?'Done':'Set up my business','pa-main'):button('wnext','Next','pa-main');
    return `<div class="pa-welcome-nav">${back}${next}</div>${last?'':`<p class="pa-welcome-skip">${button('wdone',wback?'Close':'Skip and set up my business','pa-link')}</p>`}`;
  }
  function welcomeAct(act,key){
    if(act==='wlang'){
      const v=key==='es'?'es':'en';
      state.language=v;state.defaults.lang=v;
      wstep=1;build();go('#pa-top');return;
    }
    if(act==='wnext'){wstep++;build();go('#pa-top');return;}
    for(const el of root.querySelectorAll('[data-wtool]'))wtools[el.dataset.wtool]=el.checked;
    if(act==='wprev'){wstep--;build();go('#pa-top');return;}
    if(act==='wdone'){
      state.tools={...wtools};
      if(wback){doc=prior&&state.docs.includes(prior)?prior:(find(state.active)||E.fresh(state));screen='editor';step=-1;save();build();go('#pa-top');return;}
      preferences('setup');
    }
  }
  function shortcuts(){
    const current=screen==='editor'?'create:'+doc.type:inStatement()||inMiles()?'':inMoney()?'money':'list';
    const options=[['create:Invoice','New invoice'],['create:Estimate','New estimate'],['create:Receipt','Cash receipt'],
      ['list','Who owes me'],['money',moneyTools()?'Money':'Money in'],['backup','Save a backup']];
    return options.map(([action,label])=>`<button type="button" data-act="${action}"${action===current?' aria-current="page"':''}>${esc(label)}</button>`).join('');
  }
  function toolButton(){
    const count=Object.values(state.tools).filter(Boolean).length;
    const statement=enabled('statement')&&!setting();
    const mileage=(enabled('trips')||state.trips.length>0)&&!setting()&&!inMiles();
    const hint=count?'<span>'+count+' '+tr(count===1?'enabled (1)':'enabled')+'</span>':
      '<span class="pa-tool-examples">Tax, hours, photos and more</span><span class="pa-tool-brief">Tax, hours, photos</span>';
    return `<div class="pa-tool-row">
      <button type="button" class="pa-choose" data-act="tools"><strong>More tools</strong>
      ${statement||mileage?'':hint}</button>
      ${statement&&!inStatement()?button('statement','Statement'):''}
      ${mileage?button('mileage','Mileage book'):''}
      ${setting()?'':`<button type="button" data-act="settings" aria-label="${esc(tr('Settings'))}">${gearIcon}<span>Settings</span></button>`}
      </div>`;
  }
  function chooseTools(){
    dialog('More tools',`<p class="pa-small" data-guide="tools">Choose what you use. Turn it off anytime. Saved work stays visible.</p>
      <div class="pa-options">${toolNames.map(([k,label],i)=>`${[0,7,9].includes(i)?`<h4>${i===0?'On the invoice':i===7?'On the job':'Your records'}</h4>`:''}
        <label class="pa-check"><span>${esc(label)}</span><input type="checkbox" role="switch" data-tool="${k}" ${state.tools[k]?'checked':''}></label>`).join('')}</div>`,
      'Save choices',()=>{
        const next={...state.tools};
        for(const el of root.querySelectorAll('[data-tool]'))next[el.dataset.tool]=el.checked;
        const added=k=>next[k]&&!state.tools[k];
        const focus=added('costs')?'#pa-job-costs':added('approval')?'#pa-extra-work':added('charges')?'#pa-extras':
          added('attachments')?'.pa-attachments':added('notes')?'#pa-notes':added('hours')||added('discounts')?'#pa-items':
          added('repeat')?'[data-field="repeat"]':added('statement')?'[data-act="statement"]':added('books')?'#pa-export':'';
        const opened=added('spending')?'Out':added('trips')?'Miles':'';
        state.tools=next;
        if(inStatement()&&!next.statement){filter='All';query='';}
        // A new money tool opens where it lives.
        if(opened){
          save();showList(opened);
          return tell('Choices saved. Change them anytime in More tools.','pa-good');
        }
        const y=window.scrollY;
        save();build();
        const el=focus&&$(focus);
        if(el){
          if(el.matches('details'))el.open=true;
          el.scrollIntoView({block:'center'});
        }else window.scrollTo(0,y);
        tell('Choices saved. Change them anytime in More tools.','pa-good');
      });
  }
  // who made Paid: quiet grey, at the bottom of Settings and near the top of Help. Never on a first screen, never on a document.
  function credit(){
    return `<p class="pa-credit">${esc(tr('Made by'))} <a href="https://unfunded.ai/${language()==='es'?'es/':''}" target="_blank" rel="noopener">unfunded.ai</a></p>`;
  }
  /* The credit link in the app on an iPhone or iPad Home Screen. There the phone shows an outside link in a sheet over the app.
     This hands the link to Safari instead, so the app stays as it was. Everywhere else the link opens a new tab by itself.
     iOS 17.4 and later know the address x-safari-https. If Safari did not come up, the next tap opens the link the old way. */
  let creditOldWay = false;
  document.addEventListener('click', e => {
    const a = e.target.closest ? e.target.closest('.pa-credit a') : null;
    if (!a || creditOldWay || navigator.standalone !== true || typeof Promise.withResolvers !== 'function') return;
    e.preventDefault();
    let left = false;
    const gone = () => { left = true; };
    const signs = [[document, 'visibilitychange'], [window, 'pagehide'], [window, 'blur']];
    signs.forEach(([on, what]) => on.addEventListener(what, gone));
    setTimeout(() => {
      signs.forEach(([on, what]) => on.removeEventListener(what, gone));
      if (!left && !document.hidden) creditOldWay = true;
    }, 1500);
    location.href = 'x-safari-' + a.href;
  }, true);
  function settings(){
    const setup=screen==='setup',once=screen==='once';
    const heading=setup?(books.length>1?'Set up your new business':'Set up Paid'):once?'Just this document':'Settings';
    const businessFields=setup?field('business.name','Business or full name','','Your name or business')+
      `<p class="pa-setup-need">${esc(tr('For a proper invoice, add your address, phone or email, and how customers pay you. You can also do it later in Settings.'))}</p>`+
      details('start-contact','Address, phone and email',field('business.address','Address','text','Street, city and postal code',360)+
        pair(field('business.email','Email','email'),field('business.phone','Phone','tel')),true)+
      details('start-options','Payment details and starting number',payment()+numberField('Invoice',true),true):
      business()+(once?'':businessesBox()+linkBox())+payment();
    const defaults=setup||once?'':`<fieldset><legend>New documents</legend><div class="pa-fields">
      ${field('term','Payment due',[['0','On receipt'],['7','7 days'],['14','14 days'],['30','30 days']])}
      ${pair(field('currency','Currency',E.currencies),field('paper','Paper',[['Letter','US Letter'],'A4']))}
      ${field('textSize','Text size',[['Small','Small text'],['Medium','Medium text'],['Large','Large text']])}
      ${doc.taxes.map((v,i)=>pair(field('taxes.'+i+'.label','Tax name','','Tax '+(i+1),40),field('taxes.'+i+'.rate','Rate (%)','decimal','0'))).join('')}
      ${pair(field('feeValue','Late fee, optional','decimal','0'),field('feeType','Per month',[['amount','Fixed amount'],['%','Percent']]))}
      ${small('Late fees are only added when you choose to apply them.')}
      </div></fieldset>${extras()}
      ${enabled('books')?`<label>QuickBooks product or service<input data-qb-item maxlength="100" value="${esc(prefs.quickbooksItem)}" placeholder="Services"></label>`:''}
      <fieldset><legend>Numbers</legend><div class="pa-fields">${E.types.map(t=>numberField(t)).join('')}
      ${small('Only new documents use these numbers.')}${lastBackup()}${sizeNote()}</div></fieldset>
      <fieldset><legend>Privacy</legend><div class="pa-fields">${small(protection?'Your saved records and new backups are protected.':'Use a password to protect your records and new backups.')}
      ${button('protect',protection?'Turn off password':'Protect Paid')}</div></fieldset>
`;
    return `<section class="pa-settings pa-form"><h3>${heading}</h3>${setup||once?'':toolButton()}${once?'':`<label>Language / Idioma<select data-lang>${options([['en','English'],['es','Español']],prefs.language)}</select></label>`}
      ${setup||once?'':paperLanguage()}${businessFields}${defaults}
      <p class="pa-warning" id="pa-settings-error" role="alert"></p>
      ${setup||once?'':`<div class="pa-welcome-again"><h3>New to Paid?</h3>${small('See the three steps and the extra tools again.')}${actions(button('welcome','Show the welcome tour'))}</div>${credit()}`}
      <div class="${setup?'':'pa-settings-save'}">${actions(setup?(books.length>1&&!state.configured?button('cancelAdd','Cancel'):''):button('cancelSettings','Cancel'),button('saveSettings',setup?'Start my first invoice':prefs.language!==state.language?'Save / Guardar':'Save','pa-main'))}</div></section>`;
  }
  function businessesBox(){
    return `<fieldset id="pa-businesses"><legend>Businesses</legend><div class="pa-fields">
      ${small(books.length>1?'Each business keeps its own invoices, customers, numbers and payment details. Switch at the top of Paid.':
        'Run more than one business? Each one gets its own invoices, customers and numbers.')}
      ${actions(button('addBusiness','Add a business'),books.length>1?button('removeBusiness','Remove this business'):'')}</div></fieldset>`;
  }
  function settingsError(message,selector){
    clearProblem();
    const el=$(selector);
    for(let parent=el?.closest('details');parent;parent=parent.parentElement.closest('details'))parent.open=true;
    el?.focus();
    $('#pa-settings-error').textContent=tr(message);
    if(el) el.insertAdjacentElement('afterend',$('#pa-settings-error'));
    return false;
  }
  function numberProblem(value){
    return !/^\d{1,11}$/.test(value)||Number(value)<1?'Enter a whole number above zero.':'';
  }
  function finishSettings(){
    if(!doc.business.name.trim()) return settingsError('Enter your name or business.','[data-field="business.name"]');
    if(E.decimal(doc.feeValue)===null) return settingsError('Check your late fee.','[data-field="feeValue"]');
    for(const kind of ['Venmo','PayPal','Cash App']){
      const key=kind.toLowerCase().replace(' ','');
      if((doc.pay.qr===kind||doc.pay[key].trim())&&!E.payLink(doc.pay,kind)) return settingsError('Check your '+kind+' name.','[data-field="pay.'+key+'"]');
    }
    for(const [i,t] of doc.taxes.entries()){
      if(E.decimal(t.rate,4)===null||(!t.label.trim()&&E.units(t.rate,4))) return settingsError('Check the tax name and rate.','[data-field="taxes.'+i+'.rate"]');
    }
    if(screen==='once'){
      Object.assign(prior,{business:doc.business,pay:doc.pay});
      doc=prior;
      register();
    }else{
      const ids=new Set([...state.docs.map(d=>d.number),...state.deleted]);
      for(const type of E.types){
        const n=String(prefs.next[type]);
        const sel='[data-next="'+type+'"]';
        const problem=numberProblem(n);
        if(problem)return settingsError(problem,sel);
        const id=prefs.prefix[type]+String(Number(n)).padStart(4,'0');
        if(ids.has(id)) return settingsError('That number is already taken. Choose another.',sel);
        ids.add(id);prefs.next[type]=Number(n);
      }
      const before=state.defaults;
      if(!state.configured){newsShown=true;try{localStorage.setItem('paid-news',latestNews);}catch{}}
      Object.assign(state,prefs,{defaults:clone(doc),configured:true});
      // Documents not sent yet take the new business and payment details,
      // unless they were changed for that one document.
      const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
      const open=[...state.docs,...(prior&&!state.docs.includes(prior)?[prior]:[])];
      for(const d of open){
        if(d.sent||d.void||d.payments.length)continue;
        if(same(d.business,before.business))d.business=clone(state.defaults.business);
        if(same(d.pay,before.pay))d.pay=clone(state.defaults.pay);
      }
      fillBlanks(state);
      doc=state.docs.includes(prior)?prior:E.fresh(state,prior?.type||'Invoice');
    }
    const first=!state.guided;state.guided=true;
    select(doc);if(first) walkthrough();if(db){showSaved=true;save();}
  }
  // A document without your own address, contact details or payment details is not a proper invoice yet.
  function missingNote(){
    if(doc.sent||doc.void||doc.payments.length)return '';
    const b=doc.business,p=doc.pay;
    const contact=!(b.address.trim()&&(b.email.trim()||b.phone.trim()));
    const pay=doc.type!=='Receipt'&&!(p.zelle.trim()||p.venmo.trim()||p.paypal.trim()||p.cashapp.trim()||p.bank.trim()||p.check.trim()||p.cash);
    if(!contact&&!pay)return '';
    const text=contact&&pay?'Your address, phone or email, and how customers pay you are not on this yet. A proper invoice needs them.':
      contact?'Your address and a phone number or email are not on this yet. A proper invoice needs them.':
      'How customers pay you is not on this yet. Add Zelle, your bank, checks or cash.';
    return `<div class="pa-missing" role="note"><strong>${tr('Add your own details')}</strong><p>${tr(text)}</p>${button('settings','Add my details','pa-main')}</div>`;
  }
  const mobileLayout=matchMedia('(max-width:760px)');
  const editChoice={Invoice:'Change this invoice only',Estimate:'Change this estimate only',Receipt:'Change this receipt only'};
  function fromLine(){
    if(mobileLayout.matches){
      const one=editChoice[doc.type];
      return `<details id="pa-edit-business" class="pa-from pa-business-edit">
        <summary><span>From <strong>${esc(doc.business.name)}</strong></span><span>Edit</span></summary>
        <div class="pa-edit-options">${button('once',one,'pa-link')}${button('settings','Change my saved business details','pa-link')}</div>
      </details>`;
    }
    return `<div class="pa-from">From <strong>${esc(doc.business.name)}</strong>
      ${button('settings','Change in Settings','pa-link')} ${button('once','Just this document','pa-link')}</div>`;
  }
  // Switching layouts must not rebuild the form or discard what someone is typing.
  mobileLayout.addEventListener?.('change',()=>{
    const row=$('.pa-from');
    if(!row)return;
    const focused=row.contains(document.activeElement);
    row.outerHTML=fromLine();
    const next=$('.pa-from');
    localize(next);
    if(focused)next.querySelector('summary,button')?.focus({preventScroll:true});
    help();
  });
  function validate(book){
    migrate(book);
    if(book.version===3 && !Object.hasOwn(book,'guideStep')) book.guideStep=-1;
    check(Number.isInteger(book.guideStep) && book.guideStep>=-1 && book.guideStep<=4);
    if(book.version===3 && !Object.hasOwn(book,'quickbooksItem')) book.quickbooksItem='Services';
    function check(ok){ if(!ok) throw Error('backup'); }
    function shape(v,example){
      if (typeof example !== 'object') return check(typeof v===typeof example);
      check(v && typeof v==='object' && Array.isArray(v)===Array.isArray(example));
      if(Array.isArray(v)) return v.forEach(a=>shape(a,example[0]));
      check(Object.keys(v).every(k=>Object.hasOwn(example,k)));
      for(const k of Object.keys(example)) shape(v[k],example[k]);
    }
    const blank = E.initial(), model = E.fresh(blank);
    if(!Object.hasOwn(book,'corrections'))book.corrections=[];
    if(!Object.hasOwn(book,'costs'))book.costs=[];
    // Preserve the previous layout for existing books. New books start with the essentials.
    if(!Object.hasOwn(book,'tools'))book.tools={...blank.tools,hours:true,discounts:true,charges:true,repeat:true,
      notes:true,attachments:true,statement:true,books:true};
    if(!Object.hasOwn(book,'approvals'))book.approvals=[];
    for(const k of ['spending','trips']){
      if(!Object.hasOwn(book,k))book[k]=[];
      if(book.tools&&typeof book.tools==='object'&&!Object.hasOwn(book.tools,k))book.tools[k]=false;
    }
    if(!Object.hasOwn(book,'mileRate'))book.mileRate='';
    if(book.tools&&typeof book.tools==='object'&&!Object.hasOwn(book.tools,'poSite'))book.tools.poSite=false;
    for(const d of Array.isArray(book.docs)?book.docs:[]){
      if(!d||typeof d!=='object')continue;
      for(const k of ['jobSite','poNumber','creditFrom','creditAmount'])if(!Object.hasOwn(d,k))d[k]='';
      for(const row of Array.isArray(d.items)?d.items:[])if(row&&typeof row==='object'&&!Object.hasOwn(row,'taxable'))row.taxable=true;
    }
    blank.spending=[{date:'',description:'',category:'',amount:'',currency:'',photo:''}];
    blank.trips=[{date:'',from:'',to:'',purpose:'',miles:'',round:false}];
    blank.approvals=[{id:'',source:'',description:'',amount:'',before:'',after:'',signer:'',signature:'',date:'',billed:'',
      snapshot:{type:'',number:'',date:'',business:model.business,customer:model.customer,lang:'',paper:'',currency:''}}];
    blank.costs=[{description:'',amount:'',photo:'',source:'',currency:'',date:''}];
    const record={amount:'',date:'',method:''};
    blank.corrections=[{number:'',replacement:'',changed:'',before:record,after:record,voided:'',issued:''}];
    model.payments=[{date:'',method:'',amount:'',receipt:''}];
    model.attachments=[{type:'',name:'',caption:'',data:''}];
    // Older backups contain typed quantities only. Never infer time from a quantity.
    for(const d of book.docs)for(const row of d.items){
      if(!Object.hasOwn(row,'minutes'))row.minutes=0;
      check(Number.isSafeInteger(row.minutes) && row.minutes>=0 && row.minutes<6000000000);
      if(row.minutes)check(row.qty===E.hourQuantity(row.minutes));
    }
    // Records from before the text size choice keep the original, large text.
    for(const d of [book.defaults,...book.docs])if(d&&typeof d==='object'&&!Object.hasOwn(d,'textSize'))d.textSize='Large';
    blank.docs = [model];blank.deleted=[''];
    shape(book,blank);
    check(Number.isSafeInteger(book.backedUp)&&Number.isSafeInteger(book.created)&&book.created>=book.docs.length);
    check(book.version===3 && book.backedUp>=0 && book.backedUp<=book.created && ['en','es'].includes(book.language));
    const ids = new Set(book.deleted);
    const records=new Map(book.docs.map(d=>[d.number,d]));
    const calendarDate=v=>/^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v);
    check(!book.lastBackup || calendarDate(book.lastBackup));
    check(!book.since || calendarDate(book.since));
    for(const type of E.types) check(Number.isSafeInteger(book.next[type]) && book.next[type]>0 && book.next[type]<1e12);
    const picture = s => check(!s || /^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/]+=*$/.test(s));
    for(const d of [book.defaults,...book.docs]){
      check(['Small','Medium','Large'].includes(d.textSize));
      check(E.currencies.includes(d.currency) && ['A4','Letter'].includes(d.paper) && Object.values(E.accents).includes(d.business.accent));
      picture(d.business.logo);
      picture(d.signature);
      check(['en','es'].includes(d.lang)&&d.taxes.length===2);
      if(d===book.defaults) continue;
      check(d.number && !ids.has(d.number) && E.types.includes(d.type) && d.items.length && d.taxes.length===2);
      check(['%','amount'].includes(d.discountType) && ['0','7','14','30','date'].includes(d.term));
      ids.add(d.number);
      // Earlier versions could save these derived values mid-edit.
      if(!d.date && d.nextRepeat==='NaN-NaN-NaN')d.nextRepeat='';
      for(const field of ['due','nextRepeat']){
        if(/^\d{1,3}-\d{2}-\d{2}$/.test(d[field]))d[field]=d[field].padStart(10,'0');
      }
      check([d.date,d.due,d.paidDate,d.nextRepeat].every(v=>!v||calendarDate(v)));
      check(!d.method||E.methods.includes(d.method));
      check(d.creditFrom?E.units(d.creditAmount)>0n&&E.decimal(d.creditAmount)!==null:d.creditAmount==='');
      for(const p of d.payments){
        check(calendarDate(p.date)&&E.methods.includes(p.method)&&E.units(p.amount)>0n);
        if(p.receipt)check(records.get(p.receipt)?.type==='Receipt');
      }
      d.items.forEach(i=>picture(i.picture));
      for(const a of d.attachments){
        if(a.type==='photo') picture(a.data);
        else check(a.type==='pdf' && /^data:application\/pdf;base64,[a-zA-Z0-9+/]+=*$/.test(a.data));
      }
    }
    for(const [i,a] of book.approvals.entries()){
      const src=records.get(a.source),s=a.snapshot;
      check(a.id==='CO-'+(1001+i) && src && s.number===src.number && s.type===src.type && ['Invoice','Estimate'].includes(s.type));
      check(!a.billed||records.get(a.billed)?.type==='Invoice');
      check(s.currency===src.currency && ['en','es'].includes(s.lang) && ['Letter','A4'].includes(s.paper) && calendarDate(a.date));
      check(a.signer.trim() && a.description.trim() && a.signature && E.units(a.amount)>0n &&
        [a.before,a.amount,a.after].every(v=>v && E.decimal(v)!==null) && E.units(a.before)+E.units(a.amount)===E.units(a.after));
      picture(a.signature);picture(s.business.logo);
    }
    for(const c of book.costs){
      const owner=records.get(c.source);
      check(owner && ['Invoice','Estimate'].includes(owner.type) && owner.currency===c.currency &&
        c.description.trim() && calendarDate(c.date) && E.units(c.amount)>0n);
      picture(c.photo);
    }
    for(const x of book.spending){
      check(calendarDate(x.date)&&x.description.trim()&&spendCategories.includes(x.category)&&
        E.currencies.includes(x.currency)&&E.units(x.amount)>0n&&E.decimal(x.amount)!==null);
      picture(x.photo);
    }
    for(const t of book.trips)check(calendarDate(t.date)&&t.to.trim()&&E.decimal(t.miles,1)!==null&&E.units(t.miles,1)>0n);
    check(!book.mileRate||E.decimal(book.mileRate,3)!==null&&E.units(book.mileRate,3)>0n);
    if(!records.has(book.active))book.active='';
    for(const d of book.docs) if(d.type==='Receipt'&&d.reference) check(ids.has(d.reference));
    for(const d of book.docs) if(d.creditFrom) check(ids.has(d.creditFrom));
    for(const d of book.docs){
      if(d.receipt)check(records.get(d.receipt)?.type==='Receipt' && records.get(d.receipt).reference===d.number);
      if(d.invoice)check(records.get(d.invoice)?.type==='Invoice');
    }
  }
  function download(blob,file){
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = file;
    root.append(a); a.click(); a.remove();
    setTimeout(()=>URL.revokeObjectURL(a.href),60000);
  }
  let pendingStart, pendingBackup, replacingBook=false;
  const pending=()=>books.reduce((n,b)=>n+b.created-b.backedUp,0);
  const blocked=()=>pending()>=10 || books.some(b=>b.changed && (b.lastBackup||b.since).slice(0,7)<E.today().slice(0,7));
  function start(action,count=1){
    if(!blocked() && pending()+count<=10)return action();
    requestBackup(action);
  }
  let backupReason='';
  function requestBackup(action,replace=false,reason=''){
    replacingBook=replace;backupReason=reason;
    pendingStart=action;screen='backup';build();go('#pa-top');
  }
  function lastBackup(){
    return small(state.lastBackup?tr('Last backup')+': '+dateText(state.lastBackup):'No backup saved yet.');
  }
  function sizeNote(){
    const mb=new Blob([JSON.stringify(packed(),leanKey)]).size/1048576;
    return small('Backup size: '+Math.max(.01,mb).toFixed(2)+' MB')+
      (mb>20?'<p class="pa-warning">Your attachments make this a large backup. Check your free space.</p>':'');
  }
  function prepareRestore(data,backupLock){
    const incoming=data.version===4?data.businesses:[data];
    const count=incoming.reduce((n,b)=>n+b.docs.length,0);
    const names=incoming.map(b=>b.defaults.business.name.trim()||tr('New business'));
    const canAdd=incoming.length===1&&books.some(b=>b.configured);
    const same=canAdd&&books.some(b=>b.configured&&b.defaults.business.name.trim().toLowerCase()===names[0].toLowerCase());
    const choice=canAdd?`<fieldset class="pa-restore-choice"><legend>What should Paid do?</legend>
        <label class="pa-check"><input type="radio" name="pa-restore" value="add"${same?'':' checked'}><span>Add it as another business</span></label>
        <label class="pa-check"><input type="radio" name="pa-restore" value="replace"${same?' checked':''}><span>Replace everything in this app</span></label></fieldset>`+
        small('Replace removes all businesses and settings here. Save your current backup first. This cannot be undone.'):'';
    const approve=()=>dialog('Open this backup?',
      `<strong data-guide="restore" data-raw>${esc(names.join(' · '))}</strong>`+
      (canAdd?`<p class="pa-small"><span data-raw>${count}</span> ${esc(tr(count===1?'document':'documents'))}</p>`+choice:
      small('It contains '+count+(count===1?' document.':' documents.')+' It will replace the records and settings in this app. Save your current backup first. This cannot be undone.'))+
      (backupLock&&!protection&&!canAdd?small('Use the backup password to open Paid on this device.'):protection?small('Your current Paid password stays the same.'): '')+
      small('Only open your own backup. Check the payment details before sending a bill.'),
      'Open backup',async()=>{
        const box=$('dialog'),submit=$('dialog [data-act="confirm"]');
        if(submit.disabled)return false;
        const adding=canAdd&&root.querySelector('input[name="pa-restore"]:checked')?.value==='add';
        submit.disabled=true;restoring=true;
        try{
          if(db)await flush();
          if(!box.open||!submit.isConnected)return false;
          if(adding){
            const book=incoming[0],before=current;
            book.language=state.language;book.changed=true;
            books.push(book);current=books.length-1;state=book;
            try{if(db)await commitBook(lean(clone(packed())),protection);}
            catch(error){books.pop();current=before;state=books[before];throw error;}
          }else{
            const lock=protection||backupLock;
            if(db)await commitBook(data,lock);
            protection=lock;load(data);
          }
          filter='All';year='';query='';historyKey='';views.clear();lastView='';
          scheduled();select(find(state.active)||E.fresh(state));
          if(!state.configured)preferences('setup');
          tell(adding?'Business added from the backup.':'Backup opened.','pa-good');
        }catch{
          if(box.open)box.close();
          tell('Could not open this backup. Check your free space and reopen Paid.','pa-bad');
        }finally{restoring=false;submit.disabled=false;}
      });
    if(books.some(b=>b.docs.length&&b.changed))requestBackup(approve,true);else approve();
  }
  function backupScreen(){
    const next=backupReason||(replacingBook?'Save your changes here before opening a different backup.':
      pending()>=10?(state.lastBackup?'You’ve made 10 documents since your last backup.':'You’ve made 10 documents. Save your first backup now.'):
      blocked()?'It’s a new month and you have changes to save.':'Save a current copy before you continue.');
    return `<section class="pa-form pa-settings"><h3>Save your backup to keep your invoices safe</h3>
      ${small(next)}${small('You can still open and print your work. Paid checks your backup before you continue.')}
      ${lastBackup()}${sizeNote()}${button('backup','Save a backup file','pa-main')}
      ${state.docs.length?button('return','Back to document','pa-link'):button('restore','Open a backup file','pa-link')}</section>`;
  }

  // Counting a download request as a backup would also count cancelled downloads.
  // Reset the gate only after reading a byte-for-byte match from a saved file.
  let backupBusy=false;
  async function verifiedFile(file,attempt){
    if(!file||file.size!==attempt.blob.size)return false;
    const block=1024*1024;
    for(let i=0;i<file.size;i+=block){
      const a=new Uint8Array(await file.slice(i,i+block).arrayBuffer());
      const b=new Uint8Array(await attempt.blob.slice(i,i+block).arrayBuffer());
      if(a.length!==b.length||!a.every((v,j)=>v===b[j]))return false;
    }
    return true;
  }
  async function finishBackup(file,attempt){
    if(attempt!==pendingBackup)return;
    let matches=false;
    try{matches=await verifiedFile(file,attempt);}catch{}
    if(attempt!==pendingBackup)return;
    const note=$('dialog[open] #pa-verify-note');
    if(!matches){
      if(note)note.textContent=tr('That file doesn’t match. Choose the new Paid backup you just saved.');
      else offerDownload(attempt);
      return;
    }
    if(attempt.startedWith!==protection || attempt.original!==JSON.stringify(packed(),leanKey)){
      pendingBackup=null;
      if(note)$('dialog').close();
      tell('Your records changed. Save a fresh backup.','pa-bad');return;
    }
    pendingBackup=null;
    if(note)$('dialog').close();
    for(const b of books){b.lastBackup=attempt.date;b.backedUp=b.created;b.changed=false;}
    save(false);storageNote();
    if(screen==='backup'){
      const action=pendingStart;pendingStart=null;screen='editor';build();action?.();
    }else if(setting()) redraw();
    tell('Backup checked. Keep a second copy somewhere private.','pa-good');
  }
  function offerDownload(attempt,automatic=false){
    if(attempt!==pendingBackup)return;
    if(!automatic){
      dialog('Backup not saved yet','<span data-guide="backup"></span>'+small('Tap Download a copy to save the file. Your records are still here.'),'Download a copy',()=>{
        offerDownload(attempt,true);return false;
      });
      $('dialog').addEventListener('close',()=>{if(pendingBackup===attempt)pendingBackup=null;},{once:true});
      return;
    }
    download(attempt.blob,attempt.filename);
    dialog('Check your saved backup',
      small('Tap Choose saved file. Then tap this file in Downloads or Files.')+
      `<strong class="pa-filename" data-raw>${attempt.filename.split(' ').map(word=>`<span>${esc(word)}</span>`).join(' ')}</strong>`+
      small('Paid will check this file without replacing your records.')+
      button('downloadBackup','Download again','pa-link')+
      '<p id="pa-verify-note" class="pa-warning" role="alert"></p>',
      'Choose saved file',()=>{$('#pa-verify').click();return false;});
    $('dialog').addEventListener('close',()=>{if(pendingBackup===attempt)pendingBackup=null;},{once:true});
  }
  async function backup(){
    if(backupBusy)return;
    backupBusy=true;
    const now=new Date(),date=E.today(now);
    const filename='Paid backup '+date+' '+now.toTimeString().slice(0,8).replaceAll(':','-')+'.json';
    const startedWith=protection;
    const original=JSON.stringify(packed(),leanKey);
    const fresh=b=>({...b,lastBackup:date,backedUp:b.created,changed:false});
    const copy=JSON.parse(original);
    const snap=copy.version===4?{...copy,businesses:copy.businesses.map(fresh)}:fresh(copy);
    try{
      // Ask for a destination during the click, before any asynchronous work.
      let handle,manual=false;
      if(typeof window.showSaveFilePicker==='function'){
        try{handle=await window.showSaveFilePicker({suggestedName:filename,types:[{description:'Paid',accept:{'application/json':['.json']}}]});}
        catch{manual=true;}
      }
      if(startedWith!==protection || original!==JSON.stringify(packed(),leanKey))return tell('Your records changed. Save a fresh backup.','pa-bad');
      const contents=JSON.stringify(protection?await seal(snap,protection,'backup'):snap);
      const blob=new Blob([contents],{type:'application/json'});
      const attempt=pendingBackup={filename,blob,date,original,startedWith};
      if(handle){
        try{
          const stream=await handle.createWritable();
          try{await stream.write(blob);await stream.close();}
          catch(error){await stream.abort().catch(()=>{});throw error;}
          const file=await handle.getFile();
          await finishBackup(file,attempt);return;
        }catch{manual=true;}
      }
      offerDownload(attempt,!manual);
    }catch{pendingBackup=null;tell('Could not save the backup. Your work is still here. Try again.','pa-bad');}
    finally{backupBusy=false;}
  }
  function repeatDate(iso,freq,anchor){
    if(!iso || !anchor)return '';
    if(freq==='week') return E.later(iso,7);
    const d=new Date(iso+'T12:00:00');
    d.setMonth(d.getMonth()+(freq==='quarter'?3:1),1);
    const last=new Date(d.getFullYear(),d.getMonth()+1,0).getDate();
    d.setDate(Math.min(Number(anchor.slice(-2)),last));
    return E.today(d);
  }
  function duplicate(d,date=E.today()){
    const base=E.fresh(state,d.type);
    const days=Math.max(0,(Date.parse(d.due)-Date.parse(d.date))/86400000)||0;
    return {...clone(d),number:base.number,date,due:E.later(date,days),void:false,reference:'',receipt:'',invoice:'',
      sent:false,paidDate:'',method:'',deposit:'',payments:[],partial:false,appliedFee:'',repeat:'',nextRepeat:'',repeatReady:false,creditFrom:'',creditAmount:''};
  }
  function scheduled(){
    for(const source of state.docs.slice()){
      if(source.void || !source.repeat || !source.nextRepeat || issues(source)) continue;
      while(source.nextRepeat<=E.today() && !blocked()){
        const due=source.nextRepeat;
        const next=duplicate(source,due);next.repeatReady=true;
        source.nextRepeat=repeatDate(due,source.repeat,source.date);
        if(source.nextRepeat<=due) {source.repeat='';break;}
        append(next);save();
      }
    }
  }
  function append(d){
    const seq=E.number(state,d.type);
    d.number=seq.id;state.next[d.type]=seq.next;
    state.docs.push(d);state.created++;
  }
  function register(){
    if(!state.docs.includes(doc)){append(doc);state.active=doc.number;}
  }
  function update(path){
    if(setting()) return;
    if(/^(items|customer|discount|taxes|shipping|deposit|appliedFee|currency)/.test(path))freeInvoices.delete(doc);
    if((path==='repeat'||path==='date')&&doc.repeat) doc.nextRepeat=repeatDate(doc.date,doc.repeat,doc.date);
    register();
    const activeView=views.get(history.state?.paidView);
    if(activeView?.screen==='editor')activeView.active=state.active;
    showSaved=true;
    save();storageNote();
    // A row may have been removed. Rebuild the fields before calculating visible line totals.
    if(path==='items')redraw();else refresh();
  }
  function select(d){
    step=-1;
    showSaved=false;
    doc=d; state.active=state.docs.includes(doc)?doc.number:'';
    page=0; screen='editor'; save(false); build(); go('#pa-top');
  }
  function convert(receipt,details){
    const next = E.fresh(state,receipt?'Receipt':'Invoice');
    const copy = {...clone(doc),type:next.type,number:next.number,date:next.date,term:next.term,due:next.due,
      reference:doc.number, sent:false};
    if(receipt){
      copy.date=copy.paidDate=details.date;
      copy.method=details.method;
      doc.receipt=next.number;
    } else doc.invoice=next.number;
    doc=copy; register(); save(); select(copy);
  }
  function options(arr,current){
    return arr.map(o=>{
      const [v,t]=Array.isArray(o)?o:[o,o];
      return `<option value="${esc(v)}"${v===current?' selected':''}>${esc(t)}</option>`;
    }).join('');
  }
  const button=(act,label,cls='')=>`<button type="button" data-act="${act}" class="${cls}">${esc(label)}</button>`;
  const pair=(...content)=>`<div class="pa-pair">${content.join('')}</div>`;
  const actions=(...content)=>`<div class="pa-actions">${content.join('')}</div>`;
  const small=text=>`<p class="pa-small">${esc(text)}</p>`;
  function field(path,label,kind='',hint='',max=120){
    const raw=read(doc,path);
    const value=path==='taxes.0.label' && raw==='Sales tax'?tr(raw):raw, data=`data-field="${path}"`;
    const attrs=`${data} placeholder="${esc(hint)}" maxlength="${max}"`+
      (path==='customer.email'?' inputmode="email" autocomplete="email"':'');
    let control;
    if(Array.isArray(kind)) control=`<select ${data}>${options(kind,value)}</select>`;
    else if(kind==='text') control=`<textarea ${attrs} rows="1" data-grow>${esc(value)}</textarea>`;
    else if(kind==='check') return `<label class="pa-check"><input type="checkbox" ${data} ${value?'checked':''}>${label}</label>`;
    else control=`<input ${attrs} value="${esc(value)}" ${kind==='decimal'?'inputmode="decimal"':`type="${kind || 'text'}"`}>`;
    return `<label>${label}${control}</label>`;
  }
  function details(id,label,html,expanded=false){
    return `<details id="pa-${id}" ${expanded?'open':''}><summary>${label}</summary><div class="pa-fields">${html}</div></details>`;
  }
  function photo(path,label){
    const url=read(doc,path);
    return `${url?`<img class="pa-photo" alt="${esc(label)}" src="${esc(url)}">`:''}${actions(button('photo:'+path,(url?'Change ':'Add ')+label),url?button('remove:'+path,'Remove '+label):'')}`;
  }
  function business(){
    return `<fieldset><legend>Your business</legend><div class="pa-fields">
      ${field('business.name','Business or full name','','Your name or business')}
      ${details('business','Logo, color and contact details',
        photo('business.logo','logo')+field('business.address','Address','text','Street, city and postal code',360)+
        pair(field('business.email','Email','email'),field('business.phone','Phone','tel'))+
        pair(field('business.website','Website'),field('business.tax','Tax number, optional'))+
        `<label>Document color<select data-field="business.accent">${options(Object.entries(E.accents).map(([k,v])=>[v,k]),doc.business.accent)}</select></label>`)}
      ${field('business.art','Include artwork photos and details','check')}
    </div></fieldset>`;
  }
  function library(items){
    const unique = new Map();
    for(const d of state.docs.slice().reverse()){
      if(d===doc || (items && d.currency!==doc.currency)) continue;
      for(const entry of items? d.items : [d.customer]){
        const key = items ? entry.description.trim() : (entry.name.trim() || entry.company.trim());
        const label = items ? key+' · '+E.unitMoney(entry.price,doc.currency) : key+(entry.company && entry.name?' · '+entry.company:'')+(entry.email?' · '+entry.email:'');
        if (key && !unique.has(label)) unique.set(label,entry);
      }
    }
    return [...unique];
  }
  function pick(items){
    const list=library(items);
    if(!list.length) return '';
    const label=items?'Add a saved item':'Choose a saved customer';
    return `<label>${label}<select data-pick="${items?'item':'customer'}">${options([['',tr('Select…')],...list.map(([k],i)=>[String(i),k])],'')}</select></label>`;
  }
  function customer(){
    return `<fieldset><legend>Customer</legend><div class="pa-fields">${pick(false)}
      ${field('customer.name','Customer name','','Who is this for?')}
      ${field('customer.email','Customer email','email','Optional',254)}
      ${details('customer','Company and address',field('customer.company','Company, optional')+field('customer.address','Address','text','',360))}
      ${enabled('poSite')||doc.jobSite||doc.poNumber?siteFields():''}
      </div></fieldset>`;
  }
  // Two optional boxes, side by side. Job sites used before for this customer are suggested.
  // Money a customer overpaid on one invoice can go toward the next one.
  const sameCustomer=(a,b)=>!!name(a)&&name(a).toLowerCase()===name(b).toLowerCase();
  // The receipt of an invoice repeats its credit, so only invoices count here.
  const creditUsers=src=>state.docs.filter(d=>d.type==='Invoice'&&!d.void&&d.creditFrom===src.number);
  const creditUsed=src=>creditUsers(src).reduce((n,d)=>n+E.units(d.creditAmount),0n);
  const creditLeft=src=>E.totals(src).credit-creditUsed(src);
  // Money already moved to another invoice must not disappear from under it.
  const creditInUse=src=>tell(tr('Its credit is used on {number}. Open that invoice and tap Remove credit first.').replace('{number}',creditUsers(src)[0].number),'pa-bad');
  function creditOffer(){
    if(doc.type!=='Invoice'||locked()||!state.docs.includes(doc))return '';
    if(doc.creditFrom)return `<div class="pa-credit-note">${small(tr('Credit from')+' '+doc.creditFrom+' · '+amount(E.units(doc.creditAmount)))}${button('uncredit','Remove credit','pa-link')}</div>`;
    const src=state.docs.find(d=>d!==doc&&d.type==='Invoice'&&!d.void&&d.currency===doc.currency&&sameCustomer(d,doc)&&creditLeft(d)>0n);
    if(!src)return '';
    const text=tr('{name} has {amount} credit from {number}.').replace('{name}',name(src)).replace('{amount}',amount(creditLeft(src))).replace('{number}',src.number.replace(/-/g,'\u2011'));
    return `<div class="pa-credit-note"><p class="pa-small" data-raw>${esc(text)}</p>${button('useCredit:'+src.number,'Use it on this invoice','pa-link')}</div>`;
  }
  function siteFields(){
    const who=name(doc).toLowerCase();
    const sites=[...new Set(state.docs.filter(d=>d!==doc&&who&&name(d).toLowerCase()===who).map(d=>d.jobSite.trim()).filter(Boolean))];
    return pair(field('jobSite','Job site','','Building or address',160).replace('data-field="jobSite"','data-field="jobSite" list="pa-sites" autocomplete="off"'),
      field('poNumber','PO or work order number','','Optional',40))+
      `<datalist id="pa-sites">${sites.map(v=>`<option value="${esc(v)}"></option>`).join('')}</datalist>`;
  }

  function paperLanguage(){
    return `<label>Documents in<select data-doc-lang data-field="lang">${options([['en','English'],['es','Español']],doc.lang)}</select></label>`;
  }
  function documentFields(){
    const estimate = doc.type==='Estimate';
    return `<fieldset><div class="pa-heading"><h3>${esc(title(doc))}</h3>${button('jump','Preview','pa-link pa-mobile')}</div>
      ${doc.type==='Invoice'&&doc.sent&&!doc.void&&state.docs.includes(doc)?'<p class="pa-warning">'+esc(tr('The customer already has this bill. If you change it, send them the new PDF.'))+'</p>':''}
      <div class="pa-fields">${doc.type==='Receipt'?field('date','Issue date','date'):pair(field('date','Issue date','date'),field('term',estimate?'Valid for':'Payment due',[
        ['0',estimate?'Today':'On receipt'],['7','7 days'],['14','14 days'],['30','30 days'],['date','Choose date']]))}
      <div id="pa-custom" ${doc.term==='date'?'':'hidden'}>${field('due',estimate?'Valid until':'Due date','date')}</div>
      ${doc.type==='Invoice'&&(enabled('repeat')||doc.repeat)?field('repeat','Repeat invoice',[['','Do not repeat'],['week','Every week'],['month','Every month'],['quarter','Every 3 months']]):''}
      ${details('format','Numbers, currency and paper',paperLanguage()+
        pair(field('currency','Currency',E.currencies),field('paper','Paper',[['Letter','US Letter'],'A4'])))}
      </div></fieldset>`;
  }
  function enterTime(index){
    const row=doc.items[index];
    const raw=E.units(row.qty,4);
    const minutes=(raw*60n+5000n)/10000n;
    // Only a line already in hours opens with its time filled in. 13 feet of pipe must not open as 13 hours.
    const reusable=row.minutes>0;
    const input=(id,label,value)=>`<label>${label}<input id="pa-${id}" type="text" inputmode="numeric" maxlength="9" placeholder="0" value="${reusable?value:''}"></label>`;
    function calculate(submit){
      const hours=$('#pa-hours').value.trim(),mins=$('#pa-minutes').value.trim();
      const note=$('#pa-time-note'),out=$('#pa-duration');
      const fail=msg=>{
        note.className='pa-warning';
        note.textContent=tr(msg);out.textContent='';return '';
      };
      if(!/^\d{0,8}$/.test(hours)) return fail('Use whole hours. Put the minutes in the next box.');
      if(!/^\d{0,2}$/.test(mins) || Number(mins)>59) return fail('Enter minutes from 0 to 59.');
      const total=Number(hours)*60+Number(mins);
      if(!total&&submit) return fail('Enter the time you worked first.');
      const qty=E.hourQuantity(total);
      out.textContent=total?tr('Quantity')+' · '+qty:'';
      note.className='pa-small';
      note.textContent=tr(total%3?'The quantity is rounded for display. Your bill uses the exact minutes.':'Use a separate line for each hourly rate.');
      return qty;
    }
    dialog('Hours and minutes',
      (row.description.trim()?`<strong data-raw>${esc(row.description)}</strong>`:'')+
      small('Enter your time. Paid works out the quantity. Enter your hourly rate in Price each.')+
      pair(input('hours','Hours',minutes/60n),input('minutes','Minutes',minutes%60n))+
      '<output id="pa-duration" aria-live="polite"></output><p id="pa-time-note" role="status"></p>',
      'Use this time',()=>{
        const qty=calculate(true);
        if(!qty)return false;
        const field=$('[data-field="items.'+index+'.qty"]');
        row.minutes=Number($('#pa-hours').value)*60+Number($('#pa-minutes').value);
        field.value=row.qty=qty;
        update('items.'+index+'.qty');
      });
    $('#pa-hours').oninput=$('#pa-minutes').oninput=()=>calculate(false);
    calculate(false);
  }
  // Leaving a line out of tax is offered only when there is a tax and more than one line.
  const taxChoice=row=>row.taxable===false||doc.items.length>1&&doc.taxes.some(t=>E.units(t.rate,4)>0n);
  function items(){
    const charges=doc.taxes.some(t=>t.rate)||!!(doc.shipping||doc.deposit);
    return `<fieldset id="pa-items"><legend>Items</legend><div class="pa-fields">${doc.business.art||!enabled('hours')?'':small('One line per part or rate. Put the unit in Description, like Pipe (ft) or Labor (hours).')}${pick(true)}
      ${doc.items.map((v,i)=>{
        const key='items.'+i+'.';
        return `<div class="pa-item pa-fields">
          ${field(key+'description',doc.business.art?'Artwork title':'Description','',doc.business.art?'Title of the work':'What did you provide?',280)}
          <div class="pa-cost">${field(key+'qty','Quantity','decimal','1',16)}${field(key+'price','Price each','decimal','0.00',19)}
          <div class="pa-line">Line total<strong data-line="${i}"></strong></div></div>
          <p class="pa-warning" data-price-error="${i}" role="alert" hidden></p>
          <div class="pa-line-tools">
          ${(enabled('hours')&&!doc.business.art)||v.minutes?button('time:'+i,'Hours and minutes','pa-link'):''}
          ${enabled('discounts')||v.discount?details('cut-'+i,'Item discount',pair(field(key+'discount','Item discount','decimal','0'),field(key+'discountType','Discount by',[['%','Percent'],['amount','Amount']])),!!v.discount):''}</div>
          ${doc.business.art?photo(key+'picture','picture')+field(key+'medium','Medium')+pair(field(key+'size','Size'),field(key+'edition','Edition')):''}
          <div class="pa-line-more">${button('credit:'+i,E.priceUnits(v.price)<0n?'Make it a charge':'Make it a credit','pa-link')}
          ${button('tax:'+i,v.taxable===false?'Tax this line':'Don’t tax this line','pa-link').replace('<button','<button'+(taxChoice(v)?'':' hidden'))}
          ${doc.items.length>1?button('drop:'+i,'Remove item','pa-link'):''}</div></div>`;
      }).join('')}
      ${button('add','Add another item')}
      <div id="pa-credit">${creditOffer()}</div>
      ${enabled('discounts')||doc.discount?pair(field('discount','Discount','decimal','0'),field('discountType','Discount by',[['%','Percent'],['amount','Amount']])):''}
      ${enabled('charges')||charges?details('extras','Tax, shipping and deposit',
        doc.taxes.map((v,i)=>pair(field('taxes.'+i+'.label','Tax name','','Tax '+(i+1),40),field('taxes.'+i+'.rate','Rate (%)','decimal','0'))).join('')+
        small('Tax applies after the discount, before shipping. Leave unused rates blank.')+
        pair(field('shipping','Shipping','decimal','0.00'),field('deposit','Deposit paid','decimal','0.00')),charges):''}
      <div id="pa-sums"></div></div></fieldset>`;
  }
  function payment(){
    const methods=field('pay.zelle','Zelle','','Email or phone')+
        pair(field('pay.venmo','Venmo','','@name'),field('pay.paypal','PayPal','','paypal.me/name'))+
        field('pay.cashapp','Cash App','','$cashtag')+
        field('pay.qr','Show a QR code for',[['','No code'],'Venmo','PayPal','Cash App'])+
        field('pay.bank','Bank transfer details','text','',480)+field('pay.check','Checks payable to')+
        field('pay.cash','Accept cash','check');
    return `<fieldset><legend>How to pay you</legend><div class="pa-fields">
      ${small('Fill in the ways customers can pay you. These details appear on the bill.')}
      ${screen==='setup'?methods:details('pay','Add or change payment details',methods,
        step===3&&!setting()&&Object.values(doc.pay).some(Boolean))}
      </div></fieldset>`;
  }
  function extras(){
    if(!enabled('notes')&&!doc.notes&&!doc.signature)return '';
    return `<fieldset id="pa-notes"><legend>Notes and terms</legend><div class="pa-fields">
      ${field('notes',setting()?'Saved for new documents':'For this document','text','Thank you for your business.',1800)}
      ${doc.signature?`<img alt="Your signature" class="pa-photo" src="${doc.signature}">`:''}
      ${actions(button('sign',doc.signature?'Sign again':'Add signature'),doc.signature?button('remove:signature','Remove signature'):'')}
      </div></fieldset>`;
  }
  function sendControls(){
    if(locked()) return actions(doc.receipt||doc.invoice||doc.reference?button('linked','Open '+(doc.receipt?'receipt':'invoice')):'',button('new','New invoice or estimate'));
    if(doc.type==='Receipt') return actions(button('finishSale','Create receipt'));
    return actions(button('sent',doc.sent?'Marked as sent':'Mark as sent'),doc.type==='Estimate'?button('invoice','Turn into invoice'):button('payment','Record a payment'))+
      (doc.sent&&doc.type==='Invoice'?actions(button('calendar','Put the due date in my calendar')):'');   // (22 Dec 2026) was Add to my calendar: testers asked what it adds
  }
  // Never put a supplier receipt on the document. Only the owner's saved book
  // contains costs. A converted estimate and its invoice share a job.
  function jobKey(d){
    const source=d.type==='Invoice' && d.reference && find(d.reference);
    return source?.type==='Estimate'&&source.currency===d.currency?source.number:d.number;
  }
  function jobCosts(d){return state.costs.filter(c=>c.source===jobKey(d));}
  function jobLine(label,value,strong=false){
    return `<p class="pa-total"><span>${esc(tr(label))}</span>${strong?`<strong>${esc(value)}</strong>`:`<span>${esc(value)}</span>`}</p>`;
  }
  function costSummary(){
    const costs=jobCosts(doc);
    if(!costs.length)return '';
    const t=E.totals(doc), base=t.subtotal-t.discount, total=costs.reduce((sum,c)=>sum+E.units(c.amount),0n);
    return jobLine('Work and parts before tax',amount(base))+jobLine('Your costs',amount(total))+
      jobLine(total>base?'Costs over price':'Left before other costs',amount(total>base?total-base:base-total),true);
  }
  function costsPanel(){
    const list=jobCosts(doc);
    if((!enabled('costs') || doc.void || !['Estimate','Invoice'].includes(doc.type))&&!list.length)return '';
    return details('job-costs','Private job costs',small('Only you see these costs and receipts. They stay off customer documents.')+
      list.map(c=>{
        const i=state.costs.indexOf(c);
        return `<div class="pa-job-entry"><div class="pa-total"><strong data-raw>${esc(c.description)}</strong><strong>${E.money(E.units(c.amount),c.currency)}</strong></div>
          <div class="pa-entry-links">${button('costEdit:'+i,'Edit cost','pa-link')}${c.photo?button('viewCost:'+i,'View receipt','pa-link'):''}${button('deleteCost:'+i,'Remove','pa-link')}</div></div>`;
      }).join('')+`<div id="pa-cost-summary">${costSummary()}</div>`+
      (doc.void?'':button('costAdd','Add a cost')));
  }
  function costEditor(existing){
    const d=doc;
    let photo=existing?.photo||'',busy=false;
    dialog(existing?'Edit cost':'Add a cost',`<p class="pa-small" data-guide="costs">Private. Your customer won’t see this.</p>
      <label>What did you buy?<input id="pa-cost-what" maxlength="180" value="${esc(existing?.description||'')}"></label>
      <label>What you paid<input id="pa-cost-amount" type="text" inputmode="decimal" placeholder="0.00" maxlength="19" value="${esc(existing?.amount||'')}"></label>
      <input id="pa-cost-photo" type="file" accept="image/*" hidden>
      <img class="pa-photo" id="pa-cost-scan" alt="" hidden>
      ${button('costPhoto','Add receipt photo')}${small('Receipt photo is optional.')}
      <p class="pa-warning pa-job-error" role="alert"></p>`,'Save cost',()=>{
        if(busy||d!==doc)return false;
        const description=$('#pa-cost-what').value.trim(), raw=$('#pa-cost-amount').value.trim();
        if(!description||!E.units(raw)||ambiguous(raw)){
          error.textContent=tr(!description?'Enter what you bought.':'Enter a price above zero, like 65.00.');
          return false;
        }
        const item={description,amount:fixed(E.units(raw)),photo,source:jobKey(d),currency:d.currency,date:existing?.date||E.today()};
        if(!existing){register();item.source=jobKey(d);state.costs.push(item);}
        else Object.assign(existing,item);
        save();redraw();tell('Private cost saved.','pa-good');
      });
    const file=$('#pa-cost-photo'),scan=$('#pa-cost-scan'),error=$('dialog .pa-job-error'),submit=$('dialog [data-act="confirm"]');
    const display=()=>{
      if(photo){scan.src=photo;scan.hidden=false;$('dialog [data-act="costPhoto"]').textContent=tr('Replace receipt photo');}
    };
    display();
    file.onchange=async()=>{
      const selected=file.files?.[0];file.value='';
      if(!selected||busy)return;
      busy=submit.disabled=true;error.textContent='';
      try{
        const data=await image(selected,'attachment');
        if(file.isConnected && file.closest('dialog').open){photo=data;display();}
      }catch{error.textContent=tr('Choose a JPG, PNG or WebP picture.');}
      finally{busy=submit.disabled=false;}
    };
  }
  function approvalsFor(d){
    const key=jobKey(d);
    return state.approvals.filter(a=>a.source===key||a.source===d.number);
  }
  function approvalsPanel(){
    const list=approvalsFor(doc);
    const add=!doc.void&&!doc.invoice&&!doc.receipt&&['Invoice','Estimate'].includes(doc.type);
    if(!list.length&&(!add||!enabled('approval')))return '';
    return details('extra-work','Extra work',small('Have the customer sign for changes. The original price stays the same.')+
      list.map(a=>{
        const i=state.approvals.indexOf(a), bill=find(a.billed);
        return `<div class="pa-job-entry">
          <div class="pa-total"><strong data-raw>${esc(a.description)}</strong><strong>${amount(E.units(a.amount))}</strong></div>
          <p class="pa-small" data-raw>${esc(a.id+' · '+a.signer+' · '+dateText(a.date))}</p>
          ${jobLine('New job total',amount(E.units(a.after)),true)}
          ${button('approvalPDF:'+i,'Approval PDF')}
          ${bill?button('open:'+state.docs.indexOf(bill),tr(bill.void?'Void':'Invoice')+' '+bill.number,'pa-link')
          :doc.void?'':button('extraBill:'+i,'Draft a separate invoice','pa-link')}
          </div>`;
      }).join('')+(add?button('approvalAdd','Add extra work'):''));
  }
  function sameAgreement(d,list){
    if(!list.length)return true;
    const t=E.totals(d),first=list[0];
    return statementKey(d)===statementKey(first.snapshot) && t.total-t.fee===E.units(first.before);
  }
  function approvalAdd(){
    if(!valid()||doc.void||doc.receipt||doc.invoice)return;
    const d=doc,list=approvalsFor(d),last=list.at(-1);
    if(!sameAgreement(d,list))return tell('The customer or original price has changed. Check the signed approval first.','pa-bad');
    const t=E.totals(d), before=last?E.units(last.after):t.total-t.fee;
    dialog('Add extra work',`<div data-guide="approval">${jobLine('Previously agreed total',amount(before),true)}</div>
      <label>What changed?<textarea id="pa-approval-what" maxlength="500" rows="3"></textarea></label>
      <label>Extra charge, including tax<input id="pa-approval-amount" inputmode="decimal" maxlength="19" placeholder="0.00"></label>
      ${small('Only enter the extra amount. This won’t change the original bill.')}
      <p class="pa-warning pa-job-error" role="alert"></p>`,'Review with customer',()=>{
      const description=$('#pa-approval-what').value.trim(),raw=$('#pa-approval-amount').value.trim();
      const extra=E.units(raw);
      if(!description||!extra||ambiguous(raw)||E.decimal(fixed(before+extra))===null){
        $('dialog .pa-job-error').textContent=tr(!description?'Describe the extra work.':'Enter a price above zero, like 65.00.');
        return false;
      }
      const {type,number,date,business,customer,lang,paper,currency}=d;
      const snapshot=clone({type,number,date,business,customer,lang,paper,currency});
      const order={source:d.number,description,amount:fixed(extra),before:fixed(before),after:fixed(before+extra),snapshot,billed:''};
      // Keep supplier costs out of sight when the customer is handed the screen.
      if($('#pa-job-costs'))$('#pa-job-costs').open=false;
      dialog('Review with customer',`<div data-guide="approval" data-raw>${esc(d.business.name+' · '+number+' · '+name(d))}</div>
        <strong data-raw class="pa-order-text">${esc(description)}</strong>
        <div>${jobLine('Previously agreed total',amount(before))}${jobLine('Extra charge, including tax',amount(extra))}${jobLine('New job total',amount(before+extra),true)}</div>
        <label>Customer name<input id="pa-signer" autocomplete="off" maxlength="100"></label>
        <p>I approve the additional work described above and the new total for this job.</p>
        <canvas id="pa-pad" width="900" height="320" aria-label="Draw your signature"></canvas>
        ${button('clear','Clear signature','pa-link')}
        <p class="pa-warning pa-job-error" role="alert"></p>`,'Save approval',()=>{
        const signer=$('#pa-signer').value.trim();
        if(!signer||!changed){
          $('dialog .pa-job-error').textContent=tr(!signer?'Enter the name of the person signing.':'Ask the customer to sign in the box.');
          return false;
        }
        if(doc!==d||!state.docs.includes(d)||state.approvals.includes(order))return false;
        Object.assign(order,{id:'CO-'+(1001+state.approvals.length),date:E.today(),signer,signature:$('#pa-pad').toDataURL('image/png')});
        state.approvals.push(order);
        save();redraw();tell('Approval saved. The original price hasn’t changed.','pa-good');
      });
      wirePad();
      $('#pa-signer').oninput=()=>{
        $('dialog .pa-job-error').textContent='';
        if(changed)$('dialog [data-act="clear"]').click();
      };
      $('dialog').scrollTop=0;
      return false;
    });
  }
  function billExtra(a){
    if(!a||a.billed)return;
    start(()=>{
      if(!state.approvals.includes(a)||a.billed)return;
      const source=find(a.source);
      if(!source||source.void||!sameAgreement(source,approvalsFor(source))||
        (source.invoice&&!sameAgreement(find(source.invoice),approvalsFor(source)))){
        return tell('The customer or original price has changed. Check the signed approval first.','pa-bad');
      }
      const s=a.snapshot,d=E.fresh(state);
      Object.assign(d,{customer:clone(s.customer),business:clone(s.business),currency:s.currency,lang:s.lang,paper:s.paper,
        pay:clone(find(a.source).pay),taxes:E.initial().defaults.taxes,signature:'',feeValue:'',
        notes:a.id+' · '+a.source+' · '+tr('Includes any applicable tax.',s.lang),
        items:[{...E.item(),description:a.description,price:a.amount}]});
      append(d);a.billed=d.number;save();select(d);
      tell('Draft for the extra work only. Check the total before sending.');
    });
  }
  function attachmentPanel(){
    if(!enabled('attachments')&&!doc.attachments.length)return '';
    return `<section class="pa-fields pa-attachments"><h3>Attachments</h3>
      ${small('Customers see these files. For your own receipts, choose Private job costs in More tools.')}
      ${doc.attachments.map((a,i)=>`<div class="pa-fields">
        ${a.type==='photo'?`<img class="pa-photo" src="${a.data}" alt="${esc(a.name)}">`:small(a.name)}
        ${field('attachments.'+i+'.caption','Caption','','Materials receipt',140)}
        ${actions(i?button('up:'+i,'Move up'):'',i<doc.attachments.length-1?button('down:'+i,'Move down'):'',button('removeFile:'+i,'Remove'))}</div>`).join('')}
      ${button('attach','Add attachments')}
      ${small('Photos become pages in the PDF. Other PDFs travel as separate files.')}
      ${doc.attachments.length?sizeNote():''}</section>`;
  }
  function dataURL(file){
    return new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onerror=reject; reader.onload=()=>resolve(reader.result);reader.readAsDataURL(file);
    });
  }
  async function attach(files){
    const target=doc, rows=[];
    try{
      for(const f of files){
        const pdf=f.type==='application/pdf'||/\.pdf$/i.test(f.name);
        if(pdf&&!((await f.slice(0,5).text())==='%PDF-')) throw Error();
        rows.push({type:pdf?'pdf':'photo',name:f.name,caption:'',data:pdf?await dataURL(f.slice(0,f.size,'application/pdf')):await image(f,'attachment')});
      }
      if(target!==doc||screen!=='editor') return;
      doc.attachments.push(...rows);update('attachments');redraw();
    }catch{tell('Choose a photo or a PDF file.','pa-bad');}
  }
  function attachedFiles(d){
    return d.attachments.filter(a=>a.type==='pdf').map(a=>{
      const s=atob(a.data.split(',')[1]);
      const bytes=Uint8Array.from(s,c=>c.charCodeAt(0));
      const name=a.name.replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').replace(/\.pdf$/i,'')+'.pdf';
      return {name,blob:new Blob([bytes],{type:'application/pdf'})};
    });
  }
  let step=-1;
  function walkthrough(){
    if(!state.configured){preferences('setup');return;}
    if(setting()) doc=prior;
    if(doc.type!=='Invoice'||locked()||doc.sent||doc.payments.length)
      return start(()=>{select(E.fresh(state));stepTo(0);});
    screen='editor';page=0;stepTo(0);
  }
  const steps=[
    ['Who is the customer?','Enter a name so the customer can see who the invoice is for.'],
    ['What work did you do?','List parts, regular hours and overtime separately.'],
    ['When is payment due?','Choose the invoice date and how long the customer has to pay.'],
    ['How will they pay you?','Add payment details if you need them, or tap Next.'],
    ['Send your invoice','Download PDF saves a copy of the bill. Share PDF lets you send it.']
  ];
  function guided(){
    const fields=[customer,items,documentFields,payment,()=>''][step]();
    return `<section class="pa-fields pa-guide"><div class="pa-heading">
      ${button('steps',tr('Step')+' '+(step+1)+' '+tr('of')+' 5','pa-link')}${button('skip','Skip the walk-through','pa-link')}</div>
      <progress max="5" value="${step+1}"></progress><h3>${steps[step][0]}</h3>${small(step===1&&(doc.business.art||!enabled('hours'))?'Describe the work and enter a price to see the total.':steps[step][1])}
      ${fields}
      ${step===4?'':actions(step?button('back','Back'):'',button('nextStep','Next','pa-main'))}</section>`;
  }
  function stepTo(n){step=n;save(false);build();go('#pa-top');}
  function guideNext(){
    const problem=issues(doc,path=>issueStep(path)===step);
    if(problem)return valid(problem);
    if(step===1 && !checkTotal(guideNext))return;
    if(step===3)return reviewInvoice();
    stepTo(step+1);
  }
  function reviewInvoice(){
    if(valid()&&checkTotal(reviewInvoice))stepTo(4);
  }
  function help(){
    window.PaidHelp?.mount({root,documentType:doc?.type,
      editChoice:mobileLayout.matches?tr(editChoice[doc?.type]||editChoice.Invoice):'',
      closed:screen==='editor'&&!!locked(),once:screen==='once',tools:state.tools,toolNames:Object.fromEntries(toolNames.map(([k,label])=>[k,tr(label)])),protected:!!protection,lang:language(),walkStep:screen==='editor'?step:-1,screen:inStatement()?'statement':inMoney()?'income':inMiles()?'miles':screen==='list'?'ledger':screen==='once'?'settings':screen,
      checkPrice:resume=>!!issues(doc,path=>issueStep(path)===1) || checkTotal(resume),
      invalidFields:()=>new Set(Array.from(documentIssues(doc),problem=>problem[0])),
      checkField:el=>{
        if(el.dataset.next){
          const key=el.dataset.next,id=prefs.prefix[key]+String(Number(el.value)).padStart(4,'0');
          const problem=numberProblem(el.value)||((find(id)||state.deleted.includes(id))?'That number is already taken. Choose another.':'');
          return !problem||settingsError(problem,'[data-next="'+key+'"]');
        }
        if(el.closest('dialog')?.querySelector('#pa-remainder'))return checkPaymentField(el);
        const path=el.dataset.field;
        if(!path||locked()&&!setting())return true;
        const issue=issues(doc,key=>key===path ||
          (path==='term'&&!setting()&&['date','due'].includes(key)) ||
          (path==='pay.qr'&&key.startsWith('pay.')) ||
          (path.endsWith('.rate')&&key===path.replace(/\.rate$/,'.label')));
        if(!issue)return true;
        showProblem(issue);
        return false;
      },
      go:target=>{
        if(!state.configured || screen==='backup'||screen==='locked') return;
        if(setting()) doc=prior;
        screen='editor';step=-1;
        if(target==='settings') preferences('settings');
        else if(target==='ledger') showList();
        else if(target==='income')showList('Income');
        else if(target==='miles')showList('Miles');
        else if(target==='statement')showList('Bills');
        else if(target==='backup'){pendingStart=null;screen='backup';build();}
        else select(doc);
      },walk:walkthrough});
  }
  function editor(){
    return `${!locked()&&doc.payments.length&&step<0?`<h3 class="pa-current">${tr('Balance due')} ${amount(E.totals(doc).due)}</h3>`:''}<div class="pa-grid ${step>=0&&step<4?'pa-walk':step===4?'pa-last':''}"><div class="pa-form">
      ${toolButton()}
      ${step>=0?guided():locked()?`<section class="pa-closed"><div class="pa-heading"><h3>${esc(title(doc))}</h3>${doc.void?badge('Void',doc):doc.partial?badge('Part paid',doc):E.status(doc)==='Paid'?badge('Paid',doc):''}</div>${small(doc.void?'Void':doc.type==='Receipt'?
        (doc.payments.length>1?name(doc)+' · '+tr('Final payment')+' · '+dateText(doc.paidDate):name(doc)+' '+tr('paid by')+' '+tr(doc.method)+' '+tr('on')+' '+dateText(doc.paidDate)+'.'):doc.receipt?tr('Paid. See')+' '+doc.receipt+'.':tr('Converted to')+' '+doc.invoice+'.')}
        ${sendControls()}</section>`:fromLine()+missingNote()+documentFields()+customer()+items()+extras()}
      ${(step<0||step===4)&&doc.type==='Invoice'&&!doc.void?paymentHistory():''}
      ${step<0&&doc.type==='Receipt'?receiptPayments(doc):''}
      ${step<0?correctionHistory(doc):''}
      ${step===4?extras():''}
      ${step<0||step===4?attachmentPanel()+costsPanel()+approvalsPanel():''}
      <div id="pa-remind"></div>
      ${!locked()&&step<0&&doc.type==='Receipt'?sendControls():''}
    </div>
    <section id="pa-preview" tabindex="-1">
      <div class="pa-heading"><h3>Preview</h3><button type="button" class="pa-zoom" data-act="zoom" aria-label="${esc(tr('See it bigger'))}" title="${esc(tr('See it bigger'))}"><svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5M10.5 7.5v6M7.5 10.5h6"/></svg><span>${esc(tr('See it bigger'))}</span></button><span id="pa-caption"></span></div>
      ${sizeChoice()}<div class="pa-sheet"><div id="pa-paper" data-act="zoom"></div></div>
      <div id="pa-pages" hidden>${actions(button('prev','Previous page'),button('next','Next page'))}</div>
      <div id="pa-validation" role="status"></div>
      <div class="pa-export" ${step>=0&&step<4?'hidden':''}>${books.length>1?`<p class="pa-small pa-sending">${tr('Sending from')} <strong data-raw>${esc(doc.business.name)}</strong></p>`:''}${button('pdf','Download PDF','pa-main')}${actions(button('share','Share PDF'),button('email','Email it'))}</div>
      ${doc.attachments.some(a=>a.type==='pdf')?button('allFiles','Download all'):''}
      <p class="pa-small" ${step>=0&&step<4?'hidden':''}>${tr(canShareFiles()?'Share PDF sends the file by email, text or another app. You pick who gets it.':'For email, download the PDF and attach it yourself.')}</p>
      ${!locked()&&doc.type!=='Receipt'&&(step===4||step<0)?`<div class="pa-fields pa-finish">
        ${doc.payments.length?`<h3>${tr('Balance due')} ${amount(E.totals(doc).due)}</h3>`:''}
        ${!doc.sent&&doc.type==='Invoice'&&!doc.payments.length?small('Once you give the customer the bill, tap Mark as sent so it counts in Who owes me.'):''}
        ${sendControls()}${step===4?actions(button('back','Back'),button('skip','Finish')):''}</div>`:''}
      ${step===4?'':button('top','Back to form','pa-mobile pa-link')}
    </section></div>`;
  }
  let query='', historyKey='', year='';
  const personKey=c=>[c.name,c.company,c.email].map(s=>s.trim().toLowerCase()).join('|');
  function sumBy(rows,get){
    const by=new Map();
    for(const d of rows) by.set(d.currency,(by.get(d.currency)||0n)+get(d));
    return [...by].map(([c,n])=>E.money(n,c)).join(' · ')||E.money(0n,state.defaults.currency);
  }
  function todayLine(){
    const overdue=state.docs.filter(d=>E.status(d)==='Overdue');
    const ready=state.docs.filter(d=>d.repeatReady&&!d.void);
    if(!overdue.length&&!ready.length) return '';
    return `<div class="pa-today">${overdue.length?`<span class="pa-warning">${overdue.length} ${tr(overdue.length===1?'late invoice':'late invoices')} · ${sumBy(overdue,d=>E.totals(d).due)}</span>${button('late',tr('Send reminders'),'pa-link')}`:''}
      ${ready.length?button('repeats',ready.length+' '+tr(ready.length===1?'repeat invoice ready':'repeat invoices ready'),'pa-link'):''}</div>`;
  }
  // A customer PDF must never inherit a partial screen filter or a fuzzy name match.
  const issued=d=>!d.void && (d.type==='Invoice'||(d.type==='Receipt'&&!d.reference)) && E.status(d)!=='Draft';
  function statementKey(d){
    const c=d.customer,b=d.business;
    return JSON.stringify([c.name,c.company,c.email,c.address,b.name,b.tax,d.currency].map(s=>s.trim().toLowerCase()));
  }
  async function customerPDF(d){
    if(!issued(d)||!name(d))return tell('Open an issued bill with a customer name.','pa-bad');
    const key=statementKey(d);
    const bills=state.docs.filter(row=>issued(row)&&statementKey(row)===key)
      .sort((a,b)=>a.date.localeCompare(b.date));
    const rows=bills.map(row=>({...row,lang:d.lang,paper:d.paper,customer:d.customer,business:d.business}));
    download(await E.statementPDF(rows),fileTag()+tr('Statement')+' '+d.number+' '+E.today()+'.pdf');
    tell('Check the customer and totals in the PDF before sharing it.');
  }
  function statement(){
    const q=query.trim().toLowerCase();
    const bills=state.docs.map((d,i)=>({d,i})).filter(({d})=>
      issued(d) &&
      [d.number,d.receipt,d.customer.name,d.customer.company,d.jobSite||'',d.poNumber||''].some(value=>value.toLowerCase().includes(q)))
      .map(({d,i})=>({d,i,status:E.status(d),t:E.totals(d)}));
    const unpaid=bills.filter(b=>b.status!=='Paid'&&b.t.due>0n), late=unpaid.filter(b=>b.status==='Overdue');
    const settled=bills.filter(b=>b.status==='Paid');
    const group={Bills:bills,Outstanding:unpaid,Late:late,Settled:settled};
    const visible=group[filter];
    const priority={Overdue:0,Sent:1,Paid:2};
    const paidDate=d=>d.paidDate||find(d.receipt)?.paidDate||d.payments.at(-1)?.date||d.date;
    visible.sort((a,b)=>priority[a.status]-priority[b.status]||
      (a.status==='Paid'?paidDate(b.d).localeCompare(paidDate(a.d)):a.d.due.localeCompare(b.d.due))||b.i-a.i);
    const tab=(key,label,cls='')=>{
      const list=group[key],values=list.map(({d,t})=>({currency:d.currency,n:key==='Settled'?t.total:t.due}));
      return `<button type="button" class="pa-tile" data-act="group:${key}" aria-pressed="${filter===key}">
        <span>${tr(label)} <b class="${list.length?cls:''}">${list.length}</b></span>
        <strong>${sumBy(values,r=>r.n)}</strong></button>`;
    };
    return `<section class="pa-ledger pa-statement">${toolButton()}
      <div class="pa-heading"><h3>Statement</h3>${button('records','All records','pa-link')}</div>
      <div class="pa-tiles">${tab('Outstanding','Unpaid')}${tab('Late','Late','pa-bad')}${tab('Settled','Paid','pa-good')}</div>
      ${small('Unpaid includes late bills. Paid shows bills paid in full.')}
      <label>Search<input data-search type="search" placeholder="Customer, company or number" value="${esc(query)}"></label>
      <div class="pa-heading pa-st-head"><h4 aria-live="polite">${tr(({Bills:'All bills',Outstanding:'Unpaid',Late:'Late',Settled:'Paid'})[filter])} · ${visible.length}</h4>
      ${filter==='Bills'?'':button('group:Bills','Show all','pa-link')}</div>
      ${visible.map(({d,i,t,status})=>{
        const paid=status==='Paid', free=!paid&&t.total===0n, due=paid?paidDate(d):free?d.date:d.due;
        const entries=d.type==='Invoice'?d.payments:[{date:d.paidDate,method:d.method,amount:fixed(t.total)}];
        const money=n=>E.money(n,d.currency);
        return `<details class="pa-bill" id="pa-bill-${i}"><summary>
          <span><strong data-raw>${esc(name(d))}</strong><small>${esc(d.number)} · ${tr(paid?'Paid':free?'Issued':'Due')} ${dateText(due)}</small></span>
          <span class="pa-right"><strong>${money(paid?t.total:t.due)}</strong>${badge(free?'No charge':status==='Sent'?(t.paid?'Part paid':'Unpaid'):status,d)}</span>
          </summary><div class="pa-fields">
          <p class="pa-total"><span>Total</span><strong>${money(t.total)}</strong></p>
          ${t.deposit&&d.type==='Invoice'?`<div class="pa-correction">${small(tr('Deposit paid')+' · '+money(t.deposit))}${correctionLink(d,'deposit')}</div>`:''}
          ${entries.map((p,j)=>`<div class="pa-correction"><p class="pa-total"><span>${dateText(p.date)} · ${esc(tr(p.method))}</span><strong>${money(E.units(p.amount))}</strong></p>
            <div class="pa-entry-links">${correctionLink(d,d.type==='Receipt'?'sale':j)}
            ${p.receipt&&p.receipt!==d.receipt&&find(p.receipt)?.partial?button('open:'+state.docs.indexOf(find(p.receipt)),'Open receipt','pa-link'):''}</div></div>`).join('')}
          <p class="pa-total"><span>Balance due</span><strong>${money(paid?0n:t.due)}</strong></p>
          ${actions(button('open:'+i,d.type==='Receipt'?'Open receipt':'Open invoice'),
            d.receipt?button('open:'+state.docs.indexOf(find(d.receipt)),'Open receipt'):!paid&&!free?button('settle:'+i,'Record a payment'):'')}
          ${status==='Overdue'?button('reminder:'+i,'Reminder'):''}
          ${name(d)?`<div class="pa-job-entry"><strong data-raw>${esc([d.customer.company,d.customer.email,d.customer.address,d.currency].filter(Boolean).join(' · '))}</strong>
            ${button('customerPDF:'+i,'Customer statement PDF')}
            ${small('All issued bills with matching customer details, business and currency, even if filtered out.')}</div>`:''}
          ${button('customer:'+i,'Customer history','pa-link')}${correctionHistory(d)}
          </div></details>`;
      }).join('')||small(q?'No matching bills.':filter==='Bills'?'Sent invoices and completed sales will appear here.':filter==='Late'?'No late bills.':filter==='Settled'?'No bills paid in full yet.':'No unpaid bills.')}
    </section>`;
  }
  const inStatement=()=>screen==='list'&&['Bills','Outstanding','Late','Settled'].includes(filter);
  const inMoney=()=>screen==='list'&&['Income','Out'].includes(filter);
  const inMiles=()=>screen==='list'&&filter==='Miles';
  // Money out and the mileage book. Everything stays in this book on this device.
  const moneyTools=()=>enabled('spending')||state.spending.length>0;
  const showOut=()=>enabled('spending')||state.spending.length>0;
  let period='month';
  const periods=[['month','This month'],['lastMonth','Last month'],['quarter','This quarter'],['lastQuarter','Last quarter'],
    ['year','This year'],['lastYear','Last year'],['all','All time']];
  function span(key){
    const now=new Date(E.today()+'T12:00:00'),y=now.getFullYear(),m=now.getMonth(),q=m-m%3;
    const iso=(yy,mm)=>E.today(new Date(yy,mm,1,12));
    return ({month:[iso(y,m),iso(y,m+1)],lastMonth:[iso(y,m-1),iso(y,m)],quarter:[iso(y,q),iso(y,q+3)],
      lastQuarter:[iso(y,q-3),iso(y,q)],year:[iso(y,0),iso(y+1,0)],lastYear:[iso(y-1,0),iso(y,0)]})[key]||['','9999-12-32'];
  }
  const within=(date,[from,to])=>!!date&&date>=from&&date<to;
  // IRS business rate in thousandths of a dollar, by the date of the trip (the same table as Drove). A new rate goes in as soon as the IRS announces it.
  const irsRate=date=>date>='2027-01-01'?765n:date>='2026-07-01'?760n:date>='2026-01-01'?725n:date>='2025-01-01'?700n:date>='2024-01-01'?670n:655n;
  const rateFor=date=>state.mileRate?E.units(state.mileRate,3):irsRate(date);
  const tripTenths=t=>E.units(t.miles,1)*(t.round?2n:1n);
  const tripValue=t=>(tripTenths(t)*rateFor(t.date)+50n)/100n;
  const milesText=n=>String(n/10n)+(n%10n?'.'+String(n%10n):'');
  const rateText=n=>'$'+String(n/1000n)+'.'+String(n%1000n).padStart(3,'0').replace(/0$/,'');
  const signed=(n,c)=>n<0n?'−'+E.money(-n,c):E.money(n,c);
  function outgoing(){
    const own=state.spending.map((x,i)=>({date:x.date,currency:x.currency,n:E.units(x.amount),x,i}));
    const jobs=state.costs.map((c,i)=>({date:c.date,currency:c.currency,n:E.units(c.amount),cost:c,i}));
    return [...own,...jobs];
  }
  function taxIn(range){
    const rows=[];
    for(const p of window.PaidExports.income(state.docs)){
      if(!within(p.date,range))continue;
      const d=find(p.number);if(!d)continue;
      const t=E.totals(d),tax=t.taxes.reduce((a,b)=>a+b,0n),paid=p.amount<t.total?p.amount:t.total;
      if(tax>0n&&t.total>0n)rows.push({currency:p.currency,n:(tax*paid+t.total/2n)/t.total});
    }
    return rows.filter(r=>r.n>0n);
  }
  function made(ins,outs){
    const by=new Map();
    for(const p of ins)by.set(p.currency,(by.get(p.currency)||0n)+p.amount);
    for(const x of outs)by.set(x.currency,(by.get(x.currency)||0n)-x.n);
    return [...by].map(([c,n])=>signed(n,c)).join(' · ')||E.money(0n,state.defaults.currency);
  }
  let outDraft=null, tripDraft=null;
  const blankOut=()=>({date:E.today(),description:'',category:spendCategories[0],amount:'',photo:''});
  const blankTrip=()=>({date:E.today(),from:state.trips.at(-1)?.to||'',to:'',purpose:'',miles:'',round:false});
  const unique=list=>[...new Set(list.map(v=>v.trim()).filter(Boolean))].slice(0,300);
  const places=()=>unique([...state.trips.slice().reverse().flatMap(t=>[t.to,t.from]),
    ...state.docs.slice().reverse().flatMap(d=>[d.customer.company,d.customer.name])]);
  const datalist=(id,list)=>`<datalist id="${id}">${list.map(v=>`<option value="${esc(v)}">`).join('')}</datalist>`;
  function draftInput(id,draft,label,key,extra=''){
    return `<label>${label}<input id="${id}" data-draft="${draft}.${key}" value="${esc((draft==='out'?outDraft:tripDraft)[key])}" ${extra}></label>`;
  }
  function outForm(){
    outDraft??=blankOut();
    return `<div class="pa-fields pa-quick" id="pa-out-new">
      ${draftInput('pa-out-what','out','What did you pay for?','description','maxlength="180" list="pa-out-past" autocomplete="off"')}
      ${pair(draftInput('pa-out-amount','out','Amount','amount','inputmode="decimal" placeholder="0.00" maxlength="19"'),
        draftInput('pa-out-date','out','Date','date','type="date"'))}
      <label>Category<select id="pa-out-cat" data-draft="out.category">${options(spendCategories,outDraft.category)}</select></label>
      ${outDraft.photo?`<img class="pa-photo" alt="" src="${esc(outDraft.photo)}">`:''}
      ${actions(button('outPhoto',outDraft.photo?'Replace receipt photo':'Add receipt photo'),button('outAdd','Add expense'))}
      <p class="pa-warning" id="pa-out-error" role="alert"></p>
      ${datalist('pa-out-past',unique(state.spending.slice().reverse().map(x=>x.description)))}
      <input id="pa-out-file" type="file" accept="image/*" hidden></div>`;
  }
  // The mileage book: one line per trip, a new empty line under the last one.
  function milesBook(){
    tripDraft??=blankTrip();
    const range=span(period),cur=state.defaults.currency;
    const rows=state.trips.map((t,i)=>({t,i})).filter(({t})=>within(t.date,range))
      .sort((a,b)=>a.t.date.localeCompare(b.t.date)||a.i-b.i);
    const cell=(attr,key,label,value,extra='')=>`<label class="pa-cell pa-c-${key}"><span>${label}</span><input ${attr} value="${esc(value)}" ${extra}></label>`;
    const kinds={date:'type="date"',from:'maxlength="120" list="pa-places" autocomplete="off"',to:'maxlength="120" list="pa-places" autocomplete="off"',
      miles:'inputmode="decimal" maxlength="9"',purpose:'maxlength="180" list="pa-whys" autocomplete="off"'};
    const labels={date:'Date',from:'From',to:'To',miles:'Miles',purpose:'Why'};
    const order=['date','from','to','miles','purpose'];
    const line=({t,i})=>`<div class="pa-trip" data-row="${i}">
      ${order.map(k=>cell(`data-trip="${i}.${k}"`,k,labels[k],t[k],kinds[k])).join('')}
      <label class="pa-cell pa-c-round"><span>Round trip</span><input type="checkbox" role="switch" data-trip="${i}.round" ${t.round?'checked':''}></label>
      <p class="pa-cell pa-c-value" data-value="${i}">${E.money(tripValue(t),cur)}</p>
      <button type="button" class="pa-c-remove" data-act="tripRemove:${i}" aria-label="${esc(tr('Remove this trip'))}"><span aria-hidden="true">×</span></button></div>`;
    const ids={date:'pa-trip-date',from:'pa-trip-from',to:'pa-trip-to',miles:'pa-trip-miles',purpose:'pa-trip-why'};
    const fresh=enabled('trips')?`<div class="pa-trip pa-trip-new" id="pa-trip-new">
      ${order.map(k=>cell(`id="${ids[k]}" data-draft="trip.${k}"`,k,labels[k],tripDraft[k],kinds[k]+(k==='from'?` placeholder="${esc(tr('Home'))}"`:k==='miles'?' placeholder="0"':''))).join('')}
      <label class="pa-cell pa-c-round"><span>Round trip</span><input type="checkbox" role="switch" id="pa-trip-round" data-draft="trip.round" ${tripDraft.round?'checked':''}></label>
      ${button('tripAdd','Add','pa-main pa-c-add')}</div>
      <p class="pa-warning" id="pa-trip-error" role="alert"></p>`:'';
    const tenths=rows.reduce((n,{t})=>n+tripTenths(t),0n),worth=rows.reduce((n,{t})=>n+tripValue(t),0n);
    return `<section class="pa-ledger pa-fields pa-miles">${toolButton()}
      <div class="pa-heading"><h3>Mileage book</h3><label>Show<select id="pa-period" data-period>${options(periods.map(([k,v])=>[k,tr(v)]),period)}</select></label></div>
      <div class="pa-book-intro">
        <p>Write down the miles you drive for work. One line for each trip.</p>
        <ol><li>Type where you started, where you went and how many miles.</li>
          <li>Press Enter or tap Add. The line is saved and a new empty line opens underneath. Every line saves itself.</li>
          <li>The new line starts where you ended. Just type where you went next.</li></ol>
        ${small('To change a line, type in it. It saves by itself. Paid adds up your miles and what they are worth at the IRS rate.')}
      </div>
      <div id="pa-book-sum" class="pa-fields pa-sum">${jobLine('Miles',milesText(tenths)+' mi')}${jobLine('Worth',E.money(worth,cur),true)}</div>
      <div class="pa-book" data-ph-skip>
        <div class="pa-trip pa-trip-head" aria-hidden="true">${order.map(k=>`<span>${tr(labels[k])}</span>`).join('')}<span>${tr('Round trip')}</span><span>${tr('Worth')}</span><span></span></div>
        ${rows.map(line).join('')}${fresh}
        ${rows.length||enabled('trips')?'':small('Trips you add appear here.')}
      </div>
      ${rows.length||enabled('trips')?`<button type="button" class="pa-all-saved" data-act="bookDone"><span aria-hidden="true">✓</span> ${esc(tr('All saved'))} · ${rows.length} ${esc(tr(rows.length===1?'trip':'trips'))}</button>`:''}
      ${datalist('pa-places',places())}${datalist('pa-whys',unique(state.trips.slice().reverse().map(t=>t.purpose)))}
      <label>Rate per mile<input id="pa-mile-rate" inputmode="decimal" maxlength="7" placeholder="${esc(tr('IRS rate'))}" value="${esc(state.mileRate)}"></label>
      ${small('Leave it empty to use the IRS rate for each trip’s date.')}
    </section>`;
  }
  function refreshBook(){
    const range=span(period),cur=state.defaults.currency;
    const rows=state.trips.filter(t=>within(t.date,range));
    state.trips.forEach((t,i)=>{const el=$('[data-value="'+i+'"]');if(el)el.textContent=E.money(tripValue(t),cur);});
    const sum=$('#pa-book-sum');
    if(sum)sum.innerHTML=jobLine('Miles',milesText(rows.reduce((n,t)=>n+tripTenths(t),0n))+' mi')+jobLine('Worth',E.money(rows.reduce((n,t)=>n+tripValue(t),0n),cur),true);
    localize(sum);
  }
  const split=line=>line.replace('class="pa-total"','class="pa-total pa-split"');
  function moneyScreen(income,q){
    const range=span(period),cur=state.defaults.currency;
    const match=(...v)=>!q||v.some(s=>String(s||'').toLowerCase().includes(q));
    const ins=income.filter(p=>within(p.date,range));
    const outs=outgoing().filter(x=>within(x.date,range)&&match(x.x?.description,x.x&&tr(x.x.category),x.cost?.description,x.cost?.source));
    const tax=taxIn(range);
    if(filter==='Out'&&!showOut())filter='Income';
    const tab=(key,label,count,total)=>`<button type="button" class="pa-tile" data-act="mtab:${key}" aria-pressed="${filter===key}">
      <span>${tr(label)} <b>${count}</b></span><strong>${esc(total)}</strong></button>`;
    const positions=new Map(state.docs.map((d,i)=>[d.number,i]));
    const lists={
      Income:()=>ins.sort((a,b)=>b.date.localeCompare(a.date)).map(p=>`<div class="pa-record">
        <div><h4>${button('open:'+positions.get(p.number),p.customer.name||p.customer.company||p.number,'pa-link')}</h4>
          <p data-raw>${esc(p.number+' · '+dateText(p.date))}</p></div>
        <div class="pa-right"><h4>${E.money(p.amount,p.currency)}</h4><p>${esc(tr(p.method))}</p></div></div>`).join('')||
        small(q?'No matching payments.':'Payments and cash sales will appear here.'),
      Out:()=>(outs.sort((a,b)=>b.date.localeCompare(a.date)).map(({x,cost,i,n,currency,date})=>{
        const job=cost&&find(cost.source);
        return `<div class="pa-record pa-money-row">
        <div><h4 data-raw>${esc(x?x.description:cost.description)}</h4>
          <p>${esc(dateText(date))} · ${x?esc(tr(x.category)):`${esc(tr('Job cost'))} <span data-raw>${esc(cost.source)}</span>`}</p></div>
        <div class="pa-right"><h4>${E.money(n,currency)}</h4></div>
        <div class="pa-entry-links">${x?button('outEdit:'+i,'Edit','pa-link')+(x.photo?button('outView:'+i,'View receipt','pa-link'):'')+button('outRemove:'+i,'Remove','pa-link')
          :job?button('open:'+state.docs.indexOf(job),'Open '+job.type.toLowerCase(),'pa-link'):''}</div></div>`;
      }).join('')||small(q?'No matching expenses.':'Expenses you add appear here, with private job costs.'))
    };
    return `<section class="pa-ledger pa-fields pa-money">${toolButton()}
      <div class="pa-heading"><h3>Money in and out</h3><label>Show<select id="pa-period" data-period>${options(periods.map(([k,v])=>[k,tr(v)]),period)}</select></label></div>
      <div id="pa-money" tabindex="-1" class="pa-fields pa-sum">
        ${jobLine('Came in',sumBy(ins,p=>p.amount))}
        ${showOut()?jobLine('Money out',sumBy(outs,x=>x.n))+split(jobLine('What I made',made(ins,outs),true)):''}
        ${tax.length?split(jobLine('Tax collected',sumBy(tax,r=>r.n))):''}
      </div>
      <div class="pa-tiles">${tab('Income','Came in',ins.length,sumBy(ins,p=>p.amount))}
        ${showOut()?tab('Out','Money out',outs.length,sumBy(outs,x=>x.n)):''}</div>
      ${filter==='Out'&&enabled('spending')?outForm():''}
      <label>Search<input data-search data-search-kind="${filter}" type="search" placeholder="${esc(filter==='Out'?'What or category':'Customer, company or number')}" value="${esc(query)}"></label>
      ${lists[filter]()}
    </section>`;
  }
  function ledger(){
    if(inStatement())return statement();
    if(inMiles())return milesBook();
    const q=query.trim().toLowerCase();
    const rows=state.docs.slice().reverse().filter(d=>(!historyKey||personKey(d.customer)===historyKey)&&
      [d.number,d.customer.name,d.customer.company,d.jobSite||'',d.poNumber||''].some(v=>v.toLowerCase().includes(q)));
    const owed=rows.filter(d=>d.type==='Invoice'&&['Sent','Overdue'].includes(E.status(d)));
    const income=window.PaidExports.income(rows), now=E.today(), prev=new Date(now+'T12:00:00');
    prev.setDate(1);prev.setMonth(prev.getMonth()-1);
    const paid=prefix=>sumBy(income.filter(p=>p.date.startsWith(prefix)),p=>p.amount);
    const incomeLines=[['This month',paid(now.slice(0,7))],['Last month',paid(E.today(prev).slice(0,7))],
      ['This year',paid(now.slice(0,4))],['All time',paid('')]].map(([k,v])=>jobLine(k,v)).join('');
    if(inMoney()&&moneyTools())return moneyScreen(income,q);
    if(inMoney()){
      const positions=new Map(state.docs.map((d,i)=>[d.number,i]));
      return `<section class="pa-ledger pa-fields">${toolButton()}
        <h3>Money in</h3><div id="pa-money" tabindex="-1" class="pa-fields">${incomeLines}</div>
        <label>Search<input data-search type="search" placeholder="Customer, company or number" value="${esc(query)}"></label>
        ${income.sort((a,b)=>b.date.localeCompare(a.date)).map(p=>`<div class="pa-record">
          <div><h4>${button('open:'+positions.get(p.number),p.customer.name||p.customer.company||p.number,'pa-link')}</h4>
            <p data-raw>${esc(p.number+' · '+dateText(p.date))}</p></div>
          <div class="pa-right"><h4>${E.money(p.amount,p.currency)}</h4><p>${esc(tr(p.method))}</p></div></div>`).join('')||
          (q?small('No matching payments.'):small('Payments and cash sales will appear here.')+button('records','Who owes me'))}
      </section>`;
    }
    const linkedReceipts=new Set(rows.map(d=>d.receipt).filter(Boolean));
    const rank=d=>({Overdue:0,Sent:1})[E.status(d)]??2;
    // Late bills first (most late at the top), then bills waiting on payment, then the rest in their usual order.
    const shown=rows.filter(d=>!linkedReceipts.has(d.number)).filter(d=>filter==='All'||(filter==='Repeats'?d.repeatReady:E.status(d)===filter))
      .map((d,i)=>[d,i]).sort(([a,i],[b,j])=>rank(a)-rank(b)||(rank(a)<2?String(a.due).localeCompare(String(b.due)):0)||i-j).map(([d])=>d);
    const latest=state.docs.filter(d=>d.type==='Invoice'&&!d.void&&E.status(d)!=='Draft').map(d=>d.date.slice(0,4)).sort().at(-1);
    if(!year) year=latest||now.slice(0,4);
    const years=[...new Set([year,now.slice(0,4),...[...state.docs.flatMap(d=>[d.date,...d.payments.map(p=>p.date)]),
      ...state.spending.map(x=>x.date),...state.trips.map(t=>t.date)].filter(Boolean).map(date=>date.slice(0,4))])].sort().reverse();
    return `<section class="pa-ledger">
      ${toolButton()}
      ${allLine()}
      ${historyKey?`<div class="pa-heading"><h3>${esc(rows[0]?name(rows[0]):'Customer')}</h3>${button('all','All customers')}</div>`:''}
      <div class="pa-heading"><div><h3>Still owed</h3>${books.length>1&&!historyKey?`<p class="pa-small pa-owed-biz" data-raw>${esc(bizName(state))}</p>`:''}
      <p class="pa-large">${sumBy(owed,d=>E.totals(d).due)}</p></div>
      <label>Status<select data-filter>${options(['All','Draft','Sent','Overdue','Paid','Void','Repeats'],filter)}</select></label></div>
      ${small('Only sent or overdue invoices count toward the amount owed.')}
      <div class="pa-fields pa-stats">
      <label>Search<input data-search type="search" placeholder="Customer, company or number" value="${esc(query)}"></label>
      ${details('income','Money in',incomeLines,!!historyKey)}
      ${historyKey||!enabled('books')?'':details('export','QuickBooks and my accountant',`<label>Year<select data-year>${options(years,year)}</select></label>
        ${actions(button('accountant','Save for my accountant'),button('quickbooks','Save for QuickBooks'))}
        <div class="pa-qb-note">${small('Turn on Custom transaction numbers in QuickBooks first.')}
        ${small("Can't import if QuickBooks sales tax is on.")}</div>`)}
      </div>
      ${shown.length?'<h3 class="pa-docs-title">Your documents</h3>':''}
      ${shown.map(d=>{
        const status=E.status(d), t=E.totals(d), i=state.docs.indexOf(d);
        const free=status==='Sent'&&d.type==='Invoice'&&t.total===0n;
        const balance=d.type==='Invoice'&&status!=='Paid'&&!d.void&&!free;
        const removable=!d.void&&!d.receipt&&!d.paidDate&&!d.invoice&&!d.payments.length&&(!d.sent||d.type==='Invoice');
        return `<div class="pa-record"><div><h4>${button('customer:'+i,name(d)||tr('No customer yet'),'pa-link')}</h4>
          <p>${esc(title(d))}</p></div><div class="pa-right"><div class="pa-amount"><h4>${E.money(balance?t.due:t.total,d.currency)}</h4>${badge(free?'No charge':status==='Sent'&&t.paid?'Part paid':status,d)}</div>
          <p>${balance?tr('Due')+' '+dateText(d.due):status==='Paid'&&d.type==='Invoice'&&d.payments.length?tr('Paid')+' '+dateText(d.payments.at(-1).date):dateText(d.date)}</p></div>
          ${actions(button('open:'+i,'Open '+d.type.toLowerCase()),d.receipt?button('open:'+state.docs.indexOf(find(d.receipt)),'Open receipt'):'',status==='Overdue'?button('reminder:'+i,'Reminder'):'',balance&&status!=='Draft'?button('settle:'+i,'Record a payment'):'')}
          ${details('manage-'+i,'More',actions(button('copy:'+i,'Make a copy'),removable?button('archive:'+i,d.sent||jobCosts(d).length||approvalsFor(d).length?(d.type==='Estimate'?'Void estimate':'Void invoice'):'Delete draft'):'')+
            (d.repeat?button('stop:'+i,'Stop repeating'):'')+(d.payments.length?d.payments.map(p=>small(dateText(p.date)+' · '+tr(p.method)+' · '+E.money(E.units(p.amount),d.currency))).join(''):''))}
          </div>`;
      }).join('')||small(rows.length?'No documents match this status.':'No matching documents.')}</section>`;
  }
  function showList(status='All',key=''){
    step=-1;screen='list';filter=status;historyKey=key;query='';build();go('#pa-top');
  }
  let fileBatch=[];
  function saveBatch(files){
    if(!files.length) return tell('There are no matching documents for that year.');
    if(files.length===1) return download(files[0].blob,files[0].name);
    fileBatch=files;
    dialog('Save files',small('Save each file in the same folder.')+
      files.map((f,i)=>button('file:'+i,f.name)).join(''),'Done',()=>{fileBatch=[];});
  }
  function exportYear(kind){
    try{
      const files=window.PaidExports[kind](state.docs,year,state.quickbooksItem);
      if(kind==='accountant')files.push(...window.PaidExports.spending(state.spending,state.costs,year),
        ...window.PaidExports.trips(state.trips,year,tripValue));
      saveBatch(files.map(f=>({name:fileTag()+f.name,blob:new Blob([f.text],{type:'text/csv;charset=utf-8'})})));
      if(files.length===1) tell(kind==='quickbooks'?'QuickBooks file requested. Check Downloads.':'Check Downloads for your accountant’s file.');
    }catch(e){
      tell(e.number?e.number+' exceeds 1,000 rows. Import it separately by hand.':'Check the records for this year.','pa-bad');
    }
  }
  // Keep navigation within the standalone app, without putting customer details in history.
  let lastView='', fromHistory=false;
  const views=new Map();
  function rememberView(){
    if(location.protocol!=='file:'&&!matchMedia('(display-mode: standalone)').matches) return;
    if(!state.configured || screen==='backup' || screen==='setup') return;
    const id=screen+':'+state.active+':'+step+':'+(inStatement()?'statement':inMoney()?'money':'');
    if(lastView===id)return;
    const entry={paidView:views.size+1};
    views.set(entry.paidView,{screen,step,active:state.active,filter});
    try{
      if(!fromHistory) history[lastView?'pushState':'replaceState'](entry,'');
      lastView=id;
    }catch{}
  }
  addEventListener('popstate',event=>{
    pendingBackup=null;pendingStart=null;
    if(changingProtection||screen==='locked')return;
    const target=views.get(event.state?.paidView);
    if(!target || !state.configured)return;
    fromHistory=true;
    try{
      if(setting())doc=prior;
      screen='editor';step=-1;
      const current=find(target.active)||doc;
      if(target.screen==='list')showList(target.filter);
      else if(target.screen==='settings'||target.screen==='once')preferences(target.screen);
      else{
        doc=current;state.active=state.docs.includes(doc)?doc.number:'';
        if(!locked() && doc.type==='Invoice')step=target.step;
        page=0;save(false);build();go('#pa-top');
      }
    }finally{fromHistory=false;}
  });
  function setupTools(){
    return enabled('books')&&screen==='editor'&&step<0?button('books','QuickBooks and my accountant','pa-link'):'';
  }
  function build(){
    setTimeout(showNews,0);
    if(screen==='editor' && !state.docs.includes(doc) && blocked()){
      if(state.docs.length){doc=state.docs.at(-1);state.active=doc.number;step=-1;}
      else {screen='backup';pendingStart=null;replacingBook=false;}
    }
    rememberView();
    root.innerHTML=`<div id="pa-top" class="pa-brand"><img src="${esc(window.PaidLogo || 'paid-logo.svg')}" alt="Paid" width="108" height="40">
        <div class="pa-helpbar" ${screen==='welcome'?'hidden':''}>${protection&&!setting()?button('lock','Lock','pa-link'):''}<span class="pa-badge pa-good" id="pa-saved" role="status" hidden>Saved</span>
        ${guideButton(setting()||screen==='editor'&&!locked())}
        <button type="button" data-help aria-label="Help">?</button></div></div>
      ${businessChip()}
      <div class="pa-bar"><div id="pa-nav" ${setting()||screen==='backup'||screen==='welcome'?'hidden':''} class="pa-heading">
      ${setting()||screen==='backup'||screen==='welcome'?'':shortcuts()}</div>
        <div data-install-box hidden>
          ${actions('<button type="button" data-install aria-describedby="pa-install-note">Install Paid</button>')}
          <p id="pa-install-note" class="pa-small" data-install-note role="status"></p>
          <details data-computer-copy>
            <summary>Download for a computer</summary>
            <div class="pa-fields">
              ${small('Open Paid.html on your computer to use Paid offline. This copy starts empty.')}
              ${small('Already have invoices? Choose Save a backup file first. Then use Open a backup file in the new copy.')}
              ${actions('<a data-download href="Paid.html" download="Paid.html">Download Paid</a>')}
            </div>
          </details>
        </div>
      </div>
      ${screen==='list'?`<div class="pa-back-doc">${button('document','Back to document','pa-link')}</div>`:''}
      <div id="pa-today"></div>
      <div id="pa-storage" role="status"></div>
      <div id="pa-backup-tip" hidden>${small('Save a backup to keep a copy of your work.')}</div>
      <div id="pa-body"></div>
      <footer class="pa-tools" ${screen==='backup'||screen==='settings'||screen==='once'||screen==='welcome'?'hidden':''}>
        ${setupTools()}
        ${state.configured?`<div class="pa-privacy">${button('protect',protection?'Turn off password':'Protect Paid','pa-link')}</div>`:''}
        ${actions(button('backup','Save a backup file'),button('restore','Open a backup file'))}
        ${small('Your records stay in this app. Save a backup before changing devices or clearing this app.')}
      </footer>
      <div id="pa-note" role="status" hidden></div>
      <input hidden type="file" accept=".json,application/json" id="pa-file">
      <input hidden type="file" accept=".json,application/json" id="pa-verify">
      <input hidden type="file" id="pa-attachments" accept="image/*,application/pdf" multiple>
      <input hidden type="file" accept="image/jpeg,image/png,image/webp" id="pa-image">
      <dialog aria-labelledby="pa-question"></dialog>`;
    root.lang=language();window.PaidAppLanguage=language();
    storageNote(); redraw();
  }
  // Text boxes such as Address start one line tall, like the fields beside them, and grow with the text.
  function grow(area){
    if(!area.offsetParent)return;
    area.style.height='';
    const box=getComputedStyle(area),edge=parseFloat(box.borderTopWidth)+parseFloat(box.borderBottomWidth);
    area.style.height=Math.max(area.scrollHeight+edge,parseFloat(box.minHeight)||0)+'px';
  }
  function sizeAreas(){root.querySelectorAll('textarea[data-grow]').forEach(grow);}
  // Phone numbers tidy themselves when you leave the field: 8188257084 becomes 818 825 7084.
  // Anything that is not a plain US or Central American number stays as typed.
  function nicePhone(value){
    const v=String(value).trim();
    if(!/^[\d\s().+-]+$/.test(v))return value;
    const d=v.replace(/\D/g,'');
    if(d.length===10&&!v.startsWith('+'))return `${d.slice(0,3)} ${d.slice(3,6)} ${d.slice(6)}`;
    if(d.length===11&&d[0]==='1')return `+1 ${d.slice(1,4)} ${d.slice(4,7)} ${d.slice(7)}`;
    if(d.length===8&&!v.startsWith('+'))return `${d.slice(0,4)} ${d.slice(4)}`;
    return value;
  }
  function redraw(){
    const warning=$('#pa-field-error')?.dataset.path;
    if(screen!=='editor') $('#pa-today').replaceChildren();
    const expanded = [...root.querySelectorAll('details[open]')].map(x=>x.id).filter(Boolean);
    $('#pa-body').innerHTML=screen==='welcome'?welcomeScreen():screen==='backup'?backupScreen():setting()?settings():screen==='editor'?editor():ledger();
    for(const id of expanded) if($('#'+id)) $('#'+id).open=true;
    localize(root);showArrived();help();sizeAreas();
    if(warning){
      const problem=issues(doc,key=>key===warning);
      if(problem&&$('[data-field="'+warning+'"]'))showProblem(problem,false);
    }
    if(screen==='editor') refresh();
    else { clearTimeout(timer); renderId++; }
  }
  function* documentIssues(d){
    if(!d.business.name.trim()) yield ['business.name','Add your business or full name.'];
    // Business settings have no customer or items.
    if(d.items)yield* billingIssues(d);
    for(const [i,t] of d.taxes.entries()){
      if(E.decimal(t.rate,4)===null||E.units(t.rate,4)>1000000n) yield ['taxes.'+i+'.rate','Check the rate for tax '+(i+1)+'.'];
      if(E.units(t.rate,4)&&!t.label.trim()) yield ['taxes.'+i+'.label','Name the tax beside its rate.'];
    }
    for(const key of ['Venmo','PayPal','Cash App']){
      const k=key.toLowerCase().replace(' ','');
      if((d.pay.qr===key || d.pay[k].trim())&&!E.payLink(d.pay,key)) yield ['pay.'+k,'Enter your '+key+' name or remove that QR code.'];
    }
  }
  function* billingIssues(d){
    if(!name(d)) yield ['customer.name','Add a customer name or company.'];
    if(!d.date) yield ['date','Choose an issue date.'];
    if(!d.due || (d.type!=='Receipt'&&d.due<d.date)) yield ['due','Choose a date on or after the issue date.'];
    for(const [i,v] of d.items.entries()){
      const p='items.'+i+'.';
      if(!v.description.trim()) yield [p+'description','Describe item '+(i+1)+'.'];
      if(/^\s*[-\u2212\u2013]/.test(v.qty)) yield [p+'qty','For a credit, keep the quantity and put the minus in the price, like -50.'];
      else if(!E.units(v.qty,4)) yield [p+'qty','Enter a quantity greater than zero for item '+(i+1)+'.'];
      if(!d.sent && !d.receipt && !d.paidDate && !d.payments.length){
        if(unclearPrice(v.price,d))yield [p+'price','Check the price. Use 1000 for a thousand or 1.00 for one.'];
        if(unclearQuantity(v.qty,d))yield [p+'qty','Check the quantity. Enter 1000 for a thousand or 1.25 for one and a quarter.'];
      }
      if(!v.price.trim()) yield [p+'price','Enter a price. For free work, enter 0.'];
      else if(E.price(v.price)===null) yield [p+'price','Use numbers for the price, like 340 or 340.50. For a credit, -50.'];
    }
    for(const [i,v] of d.items.entries()){
      const gross=E.lineGross(v);
      if(E.decimal(v.discount)===null || (gross<0n?E.units(v.discount,4)>0n:v.discountType==='%'?E.units(v.discount)>10000n:E.units(v.discount)>gross))
        yield ['items.'+i+'.discount',gross<0n?'A credit takes no discount. Leave Item discount empty.':'Check the item discount.'];
    }
    for(const k of ['discount','shipping','deposit']){
      if(E.decimal(d[k],k==='discount'&&d.discountType==='%'?4:2)===null) yield [k,'Check the '+k+' amount.'];
    }
    const sub=E.totals(d).subtotal;
    if(d.discountType==='%'?E.units(d.discount,4)>1000000n:E.units(d.discount)>(sub>0n?sub:0n))
      yield ['discount','The discount cannot exceed the item total.'];
    if(d.creditFrom&&E.units(d.creditAmount)>E.totals({...d,creditFrom:''}).due)
      yield ['creditFrom','The credit is more than this bill now. Remove the credit, then use it again.'];
    else if(d.creditFrom&&d.type==='Invoice'&&!d.receipt&&!d.void){
      const src=find(d.creditFrom);
      if(!src||src.void||creditLeft(src)<0n)yield ['creditFrom','The credit on the earlier invoice changed. Remove the credit, then use it again.'];
    }
    // Credits can lower the bill, but never below zero.
    if(E.totals(d).total<0n){
      const last=d.items.reduce((n,v,i)=>E.lineGross(v)<0n?i:n,0);
      yield ['items.'+last+'.price',d.items.some(v=>E.lineGross(v)>0n)?'The credits are bigger than the charges. The total can’t go below zero.':'A minus makes the price a credit. To charge for it, remove the minus.'];
    }
    else if(E.totals(d).deposit>E.totals(d).total) yield ['deposit','The deposit is more than the total. Check the amount.'];
  }
  // A skipped field on another screen must never mask the error being checked.
  function issues(d,match){
    for(const problem of documentIssues(d)) if(!match || match(problem[0])) return problem;
  }
  function issueStep(path){
    if(path.startsWith('customer.'))return 0;
    if(path==='date'||path==='due')return 2;
    if(path.startsWith('pay.'))return 3;
    return 1;
  }
  function clearProblem(){
    const el=$('[aria-describedby="pa-field-error"]');
    el?.removeAttribute('aria-invalid');
    el?.removeAttribute('aria-describedby');
    $('#pa-field-error')?.remove();
  }
  function showProblem([path,message],focus=true){
    const el=$('[data-field="'+path+'"]');
    if(setting()&&$('#pa-settings-error'))$('#pa-settings-error').textContent='';
    if(!el || el.closest('[hidden]'))return tell(message,'pa-bad');
    const current=$('#pa-field-error');
    if(current?.dataset.path!==path)clearProblem();
    let note=$('#pa-field-error');
    if(!note){
      note=document.createElement('p');
      note.id='pa-field-error';note.className='pa-warning';note.dataset.path=path;
      note.setAttribute('role','alert');
      const row=el.closest('.pa-cost,.pa-pair')||el.closest('.ph-unit')||el.closest('label');
      row.after(note);
      el.setAttribute('aria-invalid','true');
      el.setAttribute('aria-describedby',note.id);
    }
    if(note.textContent!==tr(message))note.textContent=tr(message);
    if(!focus)return;
    for(let section=el.closest('details');section;section=section.parentElement.closest('details'))section.open=true;
    el.focus({preventScroll:true});
    el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
  }
  function refreshProblem(){
    const path=$('#pa-field-error')?.dataset.path;
    if(!path)return;
    const issue=issues(doc,key=>key===path);
    if(issue)showProblem(issue,false);
    else clearProblem();
  }
  function valid(error=issues(doc)){
    if(!error)return true;
    const path=error[0];
    if(!locked()){
      if(path==='business.name'||(step<0&&path.startsWith('pay.')))preferences('once');
      else if(step>=0 && step!==issueStep(path))stepTo(issueStep(path));
    }
    showProblem(error);
    return false;
  }

  function sample(){
    const d = E.fresh(E.initial(),doc.type);
    const art = doc.business.art, biz = d.business;
    Object.assign(d,{lang:doc.lang,currency:doc.currency,paper:doc.paper,number:doc.number,date:doc.date,due:doc.due});
    Object.assign(biz,{art,accent:doc.business.accent,name:art?'Alex Rowan Studio':'Maple Street Plumbing',
      address:art?'42 Orchard Lane\nPortland, OR 97205':'18 Maple Street\nLawrence, KS 66044',
      email:art?'studio@alexrowan.example':'hello@maplestreet.example',phone:'(785) 555-0142'});
    d.customer={name:'Jamie Ellis',company:'',email:'jamie@example.com',address:'260 Meadow Lane\nLawrence, KS 66044'};
    const row=(description,qty,price)=>({...E.item(),description,qty,price});
    if(art){
      d.items=[{...row('Saffron Weather','1','3400'),picture:window.PaidSample||'sample-1.jpg',medium:'Oil on linen',size:'64 × 48 in',edition:'Original'}];
    }else{
      d.items=[row('Kitchen faucet installation','2','85'),row('Single-handle faucet','1','145'),row('Water supply lines','2','12.50')];
      d.taxes[0].rate='7.5';
      d.deposit='100';
    }
    d.pay.zelle=biz.email; d.pay.check=biz.name;
    if(!art) d.items.forEach(row=>row.description=tr(row.description,d.lang));
    d.notes=tr('Thank you for your business.',d.lang);
    return d;
  }
  // 0.125 can only be a price with three decimals, never a thousands group.
  const ambiguous=value=>/^[1-9]\d{0,2}[.,]\d{3}$/.test(value.trim().replace(/^[-\u2212\u2013]\s*/,''));
  // A single separator followed by three digits can mean either a price
  // with too many decimals or a grouped amount. Leave existing records intact.
  const commaCurrency=d=>E.money(150n,d.currency).includes('1,50');
  const unclearPrice=(v,d)=>ambiguous(v) && v.includes(commaCurrency(d)?',':'.');
  const unclearQuantity=(v,d)=>ambiguous(v) && /^[1-9]/.test(v.trim()) && v.includes(commaCurrency(d)?'.':',');
  function refresh(){
    refreshProblem();
    const summary=$('#pa-cost-summary');if(summary)summary.innerHTML=costSummary();
    const t=E.totals(doc);
    root.querySelectorAll('[data-line]').forEach(el=>{
      const i=el.dataset.line, invalid=E.price(doc.items[i].price)===null;
      const row=doc.items[i],badQty=row.qty.trim()&&!E.units(row.qty,4);
      const note=$('[data-price-error="'+i+'"]');
      const timeLike=!doc.business.art && /^\d+[.,](15|30|45)$/.test(row.qty.trim());
      const checkPrice=ambiguous(row.price),checkQty=ambiguous(row.qty);
      const untaxed=row.taxable===false&&t.taxes.some(Boolean);
      note.hidden=!invalid&&!badQty&&!timeLike&&!checkPrice&&!checkQty&&!row.minutes&&!untaxed;
      note.className=invalid||badQty||unclearPrice(row.price,doc)||unclearQuantity(row.qty,doc)?'pa-warning':'pa-small';
      note.textContent=badQty?tr(doc.business.art||!enabled('hours')?'Check quantity':'Use a quantity above zero. For time, tap Hours and minutes.'):
        invalid?tr('Use numbers for the price, like 340 or 340.50. For a credit, -50.'):
        checkPrice?tr('Check price')+' · '+E.unitMoney(row.price,doc.currency)+'. '+tr('Use 1000 for a thousand or 1.00 for one.'):
        checkQty?tr('Check quantity')+' · '+String(Number(E.decimal(row.qty,4)))+'. '+tr('Enter 1000 for a thousand.'):
        row.minutes?E.timeLabel(row.minutes)+' · '+E.unitMoney(row.price,doc.currency)+' '+tr('per hour'):
        timeLike?tr(enabled('hours')?'Billing for time? Use Hours and minutes to enter part of an hour.':'Billing for time? Turn on Hours and minutes in More tools.'):
        untaxed?tr('No tax on this line.'):'';
      el.textContent=badQty?tr('Check quantity'):invalid?tr('Check price'):amount(t.lines[i]);
      const flip=$('[data-act="credit:'+i+'"]');
      if(flip)flip.textContent=tr(E.priceUnits(row.price)<0n?'Make it a charge':'Make it a credit');
      const taxLink=$('[data-act="tax:'+i+'"]');
      if(taxLink)taxLink.hidden=!taxChoice(row);
    });
    if($('#pa-sums')){
      const line=(label,n)=>`<p><span>${esc(label)}</span><span>${n}</span></p>`;
      const simple=!t.discount&&!t.taxes.some(Boolean)&&!t.shipping&&!t.fee&&!t.paid;
      $('#pa-sums').innerHTML=simple?line(doc.type==='Estimate'?'Total':'Amount due',amount(t.total)):line('Subtotal',amount(t.subtotal))+
        (t.discount?line('Discount','−'+amount(t.discount)):'')+
        t.taxes.map((n,i)=>n?line((doc.taxes[i].label==='Sales tax'?tr('Sales tax'):doc.taxes[i].label)+' '+doc.taxes[i].rate+'%'+(t.taxed?' '+tr('of')+' '+amount(t.taxBase):''),amount(n)):'').join('')+
        (t.shipping?line('Shipping',amount(t.shipping)):'')+(t.fee?line('Late fee',amount(t.fee)):'')+line('Total',amount(t.total))+
        (t.credited?line(tr('Credit from')+' '+doc.creditFrom,'−'+amount(t.credited)):'')+
        (t.paid-t.credited?line(doc.payments.length?'Paid so far':'Deposit paid','−'+amount(t.paid-t.credited)):'')+
        (t.credit?line('Credit',amount(t.credit)):'')+(doc.type==='Estimate'?'':line(doc.payments.length?'Balance due':'Amount due',amount(t.due)));
      $('#pa-remind').innerHTML=E.status(doc)==='Overdue'?button('reminder:'+state.docs.indexOf(doc),'Copy a payment reminder'):'';
      localize($('#pa-sums'));localize($('#pa-remind'));
      const sent=$('[data-act="sent"]');
      if(sent) sent.disabled=doc.sent;
    }
    if($('.pa-current'))$('.pa-current').textContent=tr('Balance due')+' '+amount(t.due);
    const offer=$('#pa-credit');
    if(offer){offer.innerHTML=creditOffer();localize(offer);}
    $('#pa-today').innerHTML=todayLine();
    const showSample=!state.docs.includes(doc);
    const issue=issues(doc);
    const paymentButton=$('[data-act="payment"]');
    if(paymentButton){
      paymentButton.hidden=!issue && t.total===0n;
      paymentButton.parentElement.classList.toggle('pa-no-charge',paymentButton.hidden);
    }
    $('#pa-validation').className=(!showSample && issue && read(doc,issue[0]))?'pa-warning':'';
    $('#pa-validation').textContent=tr(showSample?'Sample only. Enter your own details to make a PDF.':issue?.[1]||'');
    $('#pa-paper').style.aspectRatio=doc.paper==='Letter'?'612 / 792':'595.28 / 841.89';
    const id=++renderId;
    preview=null; clearTimeout(timer);
    timer=setTimeout(async()=>{
      try {
        const output=await E.render(showSample?sample():clone(doc));
        if(id!==renderId) return;
        preview=output;
        showPage();
      } catch {
        if(id===renderId){
          $('#pa-paper').replaceChildren();
          $('#pa-caption').textContent='';
          $('#pa-validation').className='pa-warning';
          $('#pa-validation').textContent=tr('Check your details and pictures to see a preview.');
        }
      }
    },110);
  }
  function showPage(){
    if(!preview) return;
    const count=preview.pages.length;
    page=Math.min(Math.max(0,page),count-1);
    const canvas=preview.pages[page];
    canvas.setAttribute('aria-label',title(doc)+' page '+(page+1));
    $('#pa-paper').replaceChildren(canvas);
    $('#pa-pages').hidden=count===1;
    $('[data-act="prev"]').disabled=!page;
    $('[data-act="next"]').disabled=page===count-1;
    $('#pa-caption').textContent=(!state.docs.includes(doc)?tr('Sample')+' · ':'')+(count>1?(page+1)+' '+tr('of')+' '+count:doc.paper==='Letter'?tr('US Letter'):'A4');
  }
  // Text size sits by the preview so the change shows as it happens. Smaller text fits more lines on a page.
  function sizeChoice(){
    return `<div class="pa-size" role="group" aria-label="${esc(tr('Text size'))}"><span>${esc(tr('Text size'))}</span>`+
      [['Small','Small'],['Medium','Medium size'],['Large','Large']].map(([v,t])=>
        `<button type="button" data-act="size:${v}" aria-pressed="${doc.textSize===v}">${esc(tr(t))}</button>`).join('')+'</div>';
  }
  function setSize(v){
    if(!['Small','Medium','Large'].includes(v)||doc.textSize===v)return;
    doc.textSize=v;state.defaults.textSize=v;
    root.querySelectorAll('.pa-size [data-act^="size:"]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.act==='size:'+v)));
    update('textSize');
  }
  // A large view of the preview, for reading the small print before sending.
  function fillZoom(){
    const box=document.getElementById('pa-zoom-box');
    if(!box||!preview)return;
    const count=preview.pages.length,src=preview.pages[page],copy=document.createElement('canvas');
    copy.width=src.width;copy.height=src.height;copy.getContext('2d').drawImage(src,0,0);
    copy.setAttribute('aria-label',title(doc)+' '+tr('page')+' '+(page+1));
    const nav=count>1?`<span class="pa-zoom-pages"><button type="button" data-zoom-page="-1" ${page?'':'disabled'}>${esc(tr('Previous page'))}</button>
      <span>${page+1} ${esc(tr('of'))} ${count}</span><button type="button" data-zoom-page="1" ${page<count-1?'':'disabled'}>${esc(tr('Next page'))}</button></span>`:'';
    box.innerHTML=`<div class="pa-zoom-bar"><strong>${esc(title(doc))}</strong>${nav}<button type="button" class="pa-zoom-close" data-zoom="close">${esc(tr('Close'))}</button></div>
      <div class="pa-zoom-paper"></div>`;
    box.querySelector('.pa-zoom-paper').append(copy);
  }
  function zoom(){
    if(!preview)return;
    let box=document.getElementById('pa-zoom-box');
    if(!box){
      box=document.createElement('dialog');box.id='pa-zoom-box';box.className='pa-zoom-box';
      box.setAttribute('aria-label',tr('See it bigger'));
      document.body.append(box);
      box.addEventListener('click',e=>{
        const turn=e.target.closest('[data-zoom-page]');
        if(turn){page+=Number(turn.dataset.zoomPage);showPage();fillZoom();return;}
        if(e.target===box||e.target.closest('[data-zoom="close"]')||e.target.closest('.pa-zoom-paper'))box.close();
      });
    }
    fillZoom();box.showModal();box.querySelector('.pa-zoom-close').focus({preventScroll:true});
  }
  // Confirm the total before subtracting payments. A paid bill can have a zero balance.
  // Approval lasts only in this session, for this invoice and these charges.
  const freeInvoices=new WeakSet();
  function checkTotal(resume){
    if(doc.type!=='Invoice'||locked()||freeInvoices.has(doc)||E.totals(doc).total!==0n)return true;
    const invoice=doc;
    dialog(tr('Invoice total')+' · '+amount(0n),
      '<p id="pa-zero" data-guide="zero">'+tr('Choose No charge if this is correct. Otherwise, check your prices and discounts.')+'</p>',
      'No charge',()=>{
        if(invoice!==doc||E.totals(invoice).total!==0n)return;
        freeInvoices.add(invoice);
        return resume();
      });
    const review=$('dialog [data-act="cancel"]');
    review.textContent=tr('Check prices');
    review.focus({preventScroll:true});
    return false;
  }
  function reviewPrices(){
    if(step>=0&&step!==1)stepTo(1);
    const index=doc.items.findIndex(row=>!E.priceUnits(row.price)||E.units(row.discount));
    const path=E.units(doc.discount)?'discount':'items.'+Math.max(index,0)+'.'+
      (index>=0&&E.units(doc.items[index].discount)?'discount':'price');
    const el=$('[data-field="'+path+'"]');
    if(!el)return;
    for(let section=el.closest('details');section;section=section.parentElement.closest('details'))section.open=true;
    el.focus({preventScroll:true});el.select();
    el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
  }
  // (22 Dec 2026, testers: "which button sends the bill?") On a device that can share a file, Share PDF puts the PDF itself
  // in an email or a text, so the line under the buttons says that, not "attach it yourself".
  function canShareFiles(){try{return !!(navigator.canShare&&navigator.canShare({files:[new File(['%PDF'],'bill.pdf',{type:'application/pdf'})]}));}catch{return false;}}
  async function send(mode){
    if(doc.type==='Receipt'&&!doc.paidDate) return paid();
    if(!valid()||!checkTotal(()=>send(mode))) return;
    const d=clone(doc);
    if(mode==='email'){
      const body=letter(d,d.type==='Invoice'?'invoice':'other');
      const email=/^[^@\s]+@[^@\s]+$/.test(d.customer.email)?d.customer.email:'';
      const warning=email?'':'<p class="pa-warning">'+(d.customer.email?'Check the customer email address.':'Customer email is missing.')+' Add it in your mail app.</p>';
      const instructions=d.attachments.some(a=>a.type==='pdf')?
        'Use Download all first. Attach the saved invoice and each separate PDF in your mail app. Photos are already in the invoice.':
        'Download the PDF first. In your mail app, attach the saved PDF before sending.';
      dialog('Attach the PDF yourself',warning+small(instructions),'Open email',()=>{
        location.href='mailto:'+encodeURIComponent(email)+'?subject='+encodeURIComponent(paperTitle(d))+'&body='+encodeURIComponent(body);
      });
      return;
    }
    const out=preview||await E.render(d);
    const fileName=(paperTitle(d)+' '+d.business.name).replace(/[\\/:*?"<>|\x00-\x1f]/g,' ').trim().replace(/[.\s]+$/,'')+'.pdf';
    const blob=out.pdf().output('blob');
    const extras=mode==='pdf'?[]:attachedFiles(d);
    const bytes=extras.reduce((sum,f)=>sum+f.blob.size,blob.size);
    // Leave room for mail encoding. Different mail services set different limits.
    if(bytes>8000000){
      const size=(bytes/1000000).toFixed(1)+' MB';
      const note=extras.length?'Try sending the separate PDFs in different emails.':
        'Keep the original. If your email won’t send, try sharing the PDF another way.';
      return dialog('This may be too big for email',
        '<strong data-raw>'+size+'</strong>'+small(note),
        mode==='share'?'Share anyway':'Download anyway',deliver);
    }
    return deliver();
    async function deliver(){
      if(mode==='share' && navigator.share && navigator.canShare){
        const files=[new File([blob],fileName,{type:'application/pdf'}),...extras.map(f=>new File([f.blob],f.name,{type:'application/pdf'}))];
        if(navigator.canShare({files})){
          try { await navigator.share({files,title:paperTitle(d)}); return; }
          catch(error){ if(error.name==='AbortError') return; }
        }
      }
      if(mode==='allFiles'||(mode==='share'&&d.attachments.some(a=>a.type==='pdf'))) return saveBatch([{blob,name:fileName},...extras]);
      download(blob,fileName);
      if(mode==='pdf' && doc.number===d.number && d.type==='Invoice'&&!d.sent&&!d.void&&!d.receipt&&!d.payments.length){
        dialog('Did you give the customer this bill?',small('Mark it as sent to count it in Who owes me. Paid does not send it for you.'),'Mark as sent',markSent);
        $('dialog [data-act="cancel"]').textContent=tr('Not yet');
      }
      if(mode==='share') tell('The PDF was downloaded. Attach it to a message to share it.');
    }
  }
  function markSent(){
    doc.sent=true;doc.repeatReady=false;save();redraw();tell('Marked as sent.','pa-good');
  }
  // Never move the page on its own: on boing.land the app sits below the page text, and a visitor
  // arriving from the home page must land at the top. Scroll only after a tap or key press in the app.
  let touched=false;
  ['pointerdown','keydown'].forEach(t=>addEventListener(t,()=>{touched=true;},{capture:true,once:true}));
  function go(selector){
    if(!touched)return;
    const el=$(selector);
    el?.scrollIntoView({block:'start'});
  }
  let toast;
  function tell(text,tone=''){
    clearTimeout(toast);
    const el=$('#pa-note');
    el.className=tone; el.textContent=tr(text); el.hidden=false;
    toast=setTimeout(()=>el.hidden=true,5200);
  }
  function dialog(question,body,ok,handler){
    const box=$('dialog');
    const assist=question==='Record a payment'||question==='Cash sale';
    box.innerHTML=`${assist?`<div class="pa-modal-guides">${guideButton(true)}<button type="button" data-help aria-label="Help">?</button></div>`:''}<h3 id="pa-question">${esc(question)}</h3><div class="pa-fields">${body}</div>${actions(button('cancel','Cancel'),button('confirm',ok,'pa-main'))}`;
    modalAction=handler;
    box.onclose=()=>{
      if(box.open)return;
      box.querySelectorAll('input[type=password]').forEach(el=>el.value='');
      if(modalAction===handler)modalAction=null;
    };
    box.onclick=e=>{const r=box.getBoundingClientRect();if(e.target===box&&!box.querySelector('input,select,textarea,canvas')&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom))box.close();};
    localize(box);
    if(!box.open) box.showModal();
    help();
  }
  function confirmRemove(label,done){
    dialog('Remove '+label+'?',small('Are you sure? This cannot be undone.'),'Remove',done);
  }
  function reminder(d){
    const message=firm=>letter(d,firm?'firm':'friendly');
    dialog('Payment reminder',`<label>Tone<select id="pa-tone"><option value="friendly">Friendly</option><option value="firm">Firm but polite</option></select></label>
      <label>Message<textarea id="pa-message" rows="8">${esc(message(false))}</textarea></label>
      ${navigator.share?button('shareReminder','Share reminder'):''}<p class="pa-small" id="pa-copy-note"></p>`,'Copy reminder',async()=>{
        const el=$('#pa-message');
        try { await navigator.clipboard.writeText(el.value); tell('Copied. Paste it into a text or email, then send it.','pa-good'); }
        catch { el.focus();el.select(); $('#pa-copy-note').className='pa-warning'; $('#pa-copy-note').textContent=tr('Choose Copy on the selected message.');return false; }
      });
    $('#pa-tone').onchange=()=>$('#pa-message').value=message($('#pa-tone').selectedIndex===1);
  }
    function correctionLink(d,key){
    return button('correct:'+state.docs.indexOf(d)+'.'+key,key==='deposit'?'Correct deposit':'Correct payment','pa-link');
  }
  function paymentText(d,p){
    return [dateText(p.date),tr(p.method),E.money(E.units(p.amount),d.currency)].filter(Boolean).join(' · ');
  }
  function correctionHistory(d){
    const records=state.corrections.filter(r=>r.number===d.number||r.replacement===d.number);
    if(!records.length)return '';
    return details('changes-'+state.docs.indexOf(d),'Payment corrections',records.reverse().map(r=>
      `<div><strong>${esc(dateText(r.changed))} · ${esc(r.number)}</strong>
        ${small(tr('Before')+' · '+paymentText(d,r.before))}
        ${small(r.after.amount?tr('After')+' · '+paymentText(d,r.after):r.replacement!==r.number&&find(r.replacement)?'Awaiting the new receipt':'Payment removed')}
        ${r.voided?small(tr('Void')+' · '+r.voided):''}${r.issued?small(tr(r.issued.includes(', ')?'New receipts':'New receipt')+' · '+r.issued):''}</div>`).join(''));
  }
  function receiptPayments(r){
    if(!r.paidDate || r.void)return '';
    if(!r.reference)return correctionLink(r,'sale');
    const d=find(r.reference);
    if(!d || d.void)return '';
    return d.payments.map((p,i)=>!r.partial||p.receipt===r.number?
      `<div class="pa-correction">${small(paymentText(d,p))}${correctionLink(d,i)}</div>`:'').join('');
  }
  function correctPayment(key){
    const [index,slot]=key.split('.'),d=state.docs[index];
    if(!d || d.void)return;
    const sale=slot==='sale',deposit=slot==='deposit',i=Number(slot);
    if(sale ? d.type!=='Receipt'||d.reference||!d.paidDate : d.type!=='Invoice')return;
    const t=E.totals(d),money=n=>E.money(n,d.currency);
    const entry=sale?{amount:fixed(t.total),date:d.paidDate,method:d.method}:
      deposit?{amount:fixed(t.deposit),date:d.date,method:'Deposit paid'}:d.payments[i];
    if(!entry || (deposit&&!t.deposit))return;
    const original=E.units(entry.amount);
    const max=t.total-(t.paid-original);
    const who=`<div id="pa-correct" data-guide="${sale?'cashFix':deposit?'depositFix':'correct'}"><strong data-raw>${esc(name(d))}</strong> · ${esc(d.number)}
      ${small(paymentText(d,entry))}</div>`;
    const originalReceipt=d.receipt || entry.receipt || sale;
    const warn=!originalReceipt?'':deposit?'The old receipt will be marked Void. Share the updated invoice with your customer.':
      'The old receipt will be marked Void. Send the replacement yourself.';
    dialog(deposit?'Correct deposit':'Correct payment',who+
      (sale?'':`<label>${deposit?'Deposit paid':'Amount received'}<input id="pa-amount" inputmode="decimal" value="${fixed(original)}"></label>`)+
      (deposit?'':`<label>Date paid<input id="pa-paid-date" type="date" max="${E.today()}" value="${esc(entry.date)}"></label>
        <label>How did they pay?<select id="pa-method">${options(E.methods,entry.method)}</select></label>`)+
      (sale?button('reopenSale:'+key,'Change the sale total','pa-link'):'<output id="pa-remainder" aria-live="polite"></output>')+
      (warn?small(warn):'')+
      `<p id="pa-payment-error" class="pa-warning" role="alert"></p>`+
      button('removePayment:'+key,deposit?'Remove deposit':'Remove payment','pa-link pa-remove-payment'),
      'Save correction',()=>{
        const value=readAmount(true);
        if(value===null)return false;
        const date=deposit?entry.date:$('#pa-paid-date').value,method=deposit?entry.method:$('#pa-method').value;
        if(!date||date>E.today()&&!deposit){$('#pa-payment-error').textContent=tr('Choose today or an earlier payment date.');return false;}
        if(!method){$('#pa-payment-error').textContent=tr('Choose how the customer paid.');return false;}
        if(value===original&&date===entry.date&&method===entry.method){
          $('#pa-payment-error').textContent=tr('Change a detail first, or choose Cancel.');return false;
        }
        revise(d,slot,{amount:fixed(value),date,method});
      });
    function readAmount(submit){
      if(sale)return original;
      const raw=$('#pa-amount').value.trim(), n=E.units(raw);
      const error=ambiguous(raw)?tr('Check the amount. Use 1000 for a thousand or 1.00 for one.'):
        !n?tr('Enter an amount above zero. To remove a mistake, use the link below.'):
        n>max&&deposit?tr('Maximum for this entry')+' · '+money(max>0n?max:0n):'';
      $('#pa-payment-error').textContent=submit||raw?error:'';
      $('#pa-remainder').textContent=error?'':n>max?overpaid(money(n-max)):tr('Balance after correction')+' · '+money(max-n);
      return error?null:n;
    }
    if(!sale){$('#pa-amount').oninput=()=>readAmount(false);readAmount(false);}
  }
  function confirmPaymentRemoval(key,reopen){
    const [index,slot]=key.split('.'),d=state.docs[index];
    if(!d || d.void)return;
    const sale=slot==='sale',deposit=slot==='deposit',t=E.totals(d);
    const p=sale?{amount:fixed(t.total),date:d.paidDate,method:d.method}:
      deposit?{amount:fixed(t.deposit),date:d.date,method:'Deposit paid'}:d.payments[Number(slot)];
    if(!p)return;
    const balance=t.total-t.paid+E.units(p.amount);
    const question=reopen?'Change the sale total?':deposit?'Remove this deposit?':'Remove this payment?';
    const detail=reopen?'Paid will mark the old receipt Void and open a new draft. Correct the items and create a new receipt.':
      sale?'Paid will mark this receipt Void and take the sale out of Money in.':
      d.receipt||p.receipt?'Paid will mark the affected receipts Void. The other payments stay on this bill.':'The other entries on this bill will stay the same.';
    dialog(question,`<div id="pa-remove-confirm" data-guide="${reopen?'cashFix':deposit?'depositFix':'undo'}"><strong data-raw>${esc(name(d))}</strong> · ${esc(d.number)}${small(paymentText(d,p))}</div>`+
      (sale?'':small(tr('Balance after correction')+' · '+E.money(balance>0n?balance:0n,d.currency)))+
      small(detail)+small('This changes your records only. No money moves. This cannot be undone.'),
      reopen?'Open new draft':deposit?'Remove deposit':'Remove payment',()=>revise(d,slot,null,reopen));
    $('dialog [data-act="cancel"]').focus();
  }

  // Keep each superseded receipt under its original number. Update links, money and history together.
  function revise(d,slot,change,reopen=false){
    const sale=slot==='sale',deposit=slot==='deposit',i=Number(slot);
    const t=E.totals(d),p=sale?{amount:fixed(t.total),method:d.method,date:d.paidDate}:
      deposit?{amount:fixed(t.deposit),method:'Deposit paid',date:d.date}:d.payments[i];
    if(!p||d.void)return;
    const before={amount:p.amount,date:p.date,method:p.method};
    const prevFull=find(d.receipt),prevPart=p.receipt?find(p.receipt):null;
    const retired=[...new Set([sale?d:null,prevFull,prevPart].filter(Boolean))];
    const paid=t.paid-E.units(before.amount)+E.units(change?.amount);
    const settled=!sale&&paid>=t.total&&paid>0n;
    if(!sale&&creditUsers(d).length&&(paid>t.total?paid-t.total:0n)<creditUsed(d))return creditInUse(d);
    const makePart=!sale&&!deposit&&change&&(!settled||d.payments.length>1)&&(prevPart?.partial||(!settled&&prevFull));
    const apply=()=>{
      if(!state.docs.includes(d)||d.void)return;
      const issued=[];
      let target=d;
      for(const r of retired)r.void=true;
      if(sale){
        if(change||reopen){
          target=clone(d);
          Object.assign(target,{void:false,paidDate:change?.date||'',method:change?.method||'',
            date:change?.date||d.date,due:change?.date||d.date});
          append(target);
          if(change)issued.push(target.number);
        }
      }else{
        d.receipt='';
        for(const row of d.payments)if(retired.some(r=>r.number===row.receipt))row.receipt='';
        if(deposit)d.deposit=change?.amount||'';
        else if(change)Object.assign(p,change);
        else d.payments.splice(i,1);
        if(makePart)issued.push(issueReceipt(d,p,true).number);
        if(settled){
          const last=latestPayment(d) || {method:'',date:d.date};
          issued.push(issueReceipt(d,last,false).number);
        }
      }
      state.corrections.push({number:d.number,replacement:target.number,changed:E.today(),before,
        after:change||{date:'',amount:'',method:''},voided:retired.map(r=>r.number).join(', '),issued:issued.join(', ')});
      state.changed=true;
      if(inStatement()&&!sale&&E.status(d)!=='Draft'){
        filter='Bills';query='';save();build();
        const bill=$('#pa-bill-'+state.docs.indexOf(d));
        if(bill){bill.open=true;bill.scrollIntoView({block:'center'});}
      }else select(target);
      tell(tr(reopen?'Correct the items, then choose Create receipt.':change?'Payment corrected.':'Payment removed.')+
        (issued.length?' '+tr(issued.length>1?'New receipts':'New receipt')+' · '+issued.join(', '):
          !sale?' '+tr('Balance due')+' · '+E.money(E.totals(d).due,d.currency):''),'pa-good');
    };
    if(settled||makePart||reopen||(sale&&change))start(apply,settled&&makePart?2:1);else apply();
  }
  function latestPayment(d){
    return d.payments.reduce((last,p)=>!last||p.date>=last.date?p:last,null);
  }
  function issueReceipt(invoice,p,partial){
    const r={...clone(invoice),type:'Receipt',date:p.date,due:p.date,paidDate:p.date,method:p.method,reference:invoice.number,
      receipt:'',invoice:'',repeat:'',nextRepeat:'',repeatReady:false,sent:false,partial};
    if(partial){
      Object.assign(r,{items:[{...E.item(),description:'Partial payment',price:p.amount}],payments:[],discount:'',deposit:'',appliedFee:'',shipping:'',taxes:E.initial().defaults.taxes,attachments:[],creditFrom:'',creditAmount:''});
    }
    append(r);
    if(!partial) invoice.receipt=r.number;
    if(partial || (!p.receipt&&invoice.payments.length===1&&!E.units(invoice.deposit)))p.receipt=r.number;
    return r;
  }
  function receiptFor(invoice,p,partial){
    const r=issueReceipt(invoice,partial?p:latestPayment(invoice)||p,partial);
    state.changed=true;select(r);
  }
  const overpaid=text=>tr('{amount} more than the balance. Paid keeps it as credit for their next invoice.').replace('{amount}',text);
  function paymentProblem(el,due){
    const value=el.value.trim();
    if(el.id==='pa-paid-date'&&(!value||value>E.today()))return 'Choose today or an earlier payment date.';
    if(el.id==='pa-method'&&!value)return 'Choose how the customer paid.';
    if(el.id==='pa-amount'){
      if(ambiguous(value))return 'Check the amount. Use 1000 for a thousand or 1.00 for one.';
      const amount=E.units(value);
      if(!value||E.decimal(value)===null||!amount!==!due)return 'Enter the amount you received.';
    }
    return '';
  }
  function checkPaymentField(el){
    const note=$('#pa-payment-error');
    const message=paymentProblem(el,E.totals(doc).due);
    if(!message)return true;
    el.closest('.ph-unit').append(note);
    note.textContent=tr(message);
    el.setAttribute('aria-invalid','true');
    el.setAttribute('aria-describedby',note.id);
    el.focus();
    return false;
  }
  function paid(){
    if(!valid()) return;
    const sale=doc.type==='Receipt', t=E.totals(doc), due=t.due;
    if(!sale&&t.total===0n)return reviewPrices();
    const reopened=sale&&state.corrections.find(r=>r.replacement===doc.number&&r.number!==doc.number&&!r.after.amount);
    dialog(sale?'Cash sale':'Record a payment',
      small(name(doc)+' · '+amount(sale?t.total:due))+
      (sale?'':`<label>Amount received<input id="pa-amount" inputmode="decimal" value="${fixed(due)}"></label>`)+
      `<label>Date paid<input type="date" id="pa-paid-date" value="${esc(reopened?reopened.before.date:E.today())}" max="${E.today()}"></label>
      <label>How did they pay?<select id="pa-method">${options([['','Choose a method'],...E.methods],reopened?reopened.before.method:sale?'Cash':'')}</select></label>
      ${sale?'':'<output id="pa-remainder" aria-live="polite"></output>'}
      ${small(sale?'Check the sale before saving.':'To fix a payment later, open the invoice and choose Correct payment.')}
      <p class="pa-warning" role="alert" id="pa-payment-error"></p>`,sale?'Create receipt':'Record payment',()=>{
        const date=$('#pa-paid-date').value,method=$('#pa-method').value;
        const fail=text=>{ $('#pa-payment-error').textContent=tr(text);return false; };
        const missing=paymentProblem($('#pa-paid-date'),due)||paymentProblem($('#pa-method'),due);
        if(missing)return fail(missing);
        if(sale){
          register();Object.assign(doc,{paidDate:date,date,due:date,method});
          if(reopened){
            reopened.after={amount:fixed(t.total),date,method};
            reopened.issued=doc.number;
          }
          save();select(doc);return;
        }
        const field=$('#pa-amount'),problem=paymentProblem(field,due);
        if(problem)return fail(problem);
        const value=E.units(field.value);
        const p={amount:fixed(value),method,date,receipt:''};
        const invoice=doc;
        const record=()=>{
          if(value)invoice.payments.push(p);
          invoice.repeatReady=false;
          if(value>=due)receiptFor(invoice,p,false);
          else {save();redraw();tell(tr('Payment recorded.')+' '+tr('Balance due')+' '+amount(E.totals(doc).due),'pa-good');}
        };
        if(value>=due)start(record);else record();
      });
    if(!sale){
      const field=$('#pa-amount'), preview=$('#pa-remainder');
      function showBalance(){
        const value=E.units(field.value);
        const problem=paymentProblem(field,due);
        preview.textContent=problem?'':value>due?overpaid(amount(value-due)):tr('Balance after this payment')+' · '+amount(due-value);
        $('#pa-payment-error').textContent=field.value.trim()?tr(problem):'';
      }
      field.oninput=showBalance;
      showBalance();
    }
  }
  function feeAmount(d){
    if(E.status(d)!=='Overdue'||!d.feeValue) return 0n;
    const a=new Date(d.due+'T12:00:00'),b=new Date();
    const months=Math.max(1,(b.getFullYear()-a.getFullYear())*12+b.getMonth()-a.getMonth()+(b.getDate()>a.getDate()?1:0));
    const balance=E.totals({...d,appliedFee:''}).due;
    const monthly=d.feeType==='%'?(balance*E.units(d.feeValue)+5000n)/10000n:E.units(d.feeValue);
    return monthly*BigInt(months);
  }
  function paymentHistory(){
    const fee=feeAmount(doc);
    return `<div class="pa-fields">${E.units(doc.deposit)&&locked()?correctionLink(doc,'deposit'):''}
      ${doc.payments.map((p,i)=>`<div class="pa-correction">${small(paymentText(doc,p))}${correctionLink(doc,i)}
       ${button(p.receipt?'open:'+state.docs.indexOf(find(p.receipt)):'part:'+i,p.receipt?'Open receipt':'Make a payment receipt','pa-link')}</div>`).join('')}
       ${!locked()&&(fee||doc.appliedFee)?button('fee',doc.appliedFee?'Remove late fee':'Add late fee · '+amount(fee)):''}</div>`;
  }
  function archive(d){
    const keepJob=jobCosts(d).length>0||approvalsFor(d).length>0;
    const cancel=d.sent||d.payments.length||d.receipt||keepJob;
    if(d.void||d.invoice||d.paidDate||d.payments.length||d.receipt) return;
    if(creditUsers(d).length)return creditInUse(d);
    dialog((cancel?'Void ':'Delete ')+d.number+'?',small(keepJob?'Are you sure? The job records will stay here. This cannot be undone.':cancel?'Are you sure? This keeps the number and removes the balance. This cannot be undone.':'Are you sure you want to delete this draft? This cannot be undone.'),cancel?(d.type==='Estimate'?'Void estimate':'Void invoice'):'Delete draft',()=>{
      if(cancel){d.void=true;d.repeat='';}
      else{
        for(const a of state.approvals)if(a.billed===d.number)a.billed='';
        state.docs.splice(state.docs.indexOf(d),1);state.deleted.push(d.number);
        if(d.reference && find(d.reference)) find(d.reference).invoice='';
        if(doc===d){state.active='';doc=E.fresh(state);}
      }
      save();build();
    });
  }
  function calendar(){
    const summary=doc.number+' '+tr('is due today')+' · '+name(doc)+' · '+amount(E.totals(doc).due);
    const date=doc.due.replaceAll('-','');
    const stamp=new Date().toISOString().replace(/[-:]/g,'').slice(0,15)+'Z';
    const escape=s=>s.replace(/[\\,;]/g,'\\$&').replace(/\r?\n/g,'\\n');
    const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//boing.land//Paid//EN','BEGIN:VEVENT',
      'UID:'+encodeURIComponent(doc.number)+'-'+doc.date+'@paid.boing.land','DTSTAMP:'+stamp,'DTSTART;VALUE=DATE:'+date,
      'SUMMARY:'+escape(summary),'BEGIN:VALARM','ACTION:DISPLAY','DESCRIPTION:'+escape(summary),'TRIGGER:PT9H','END:VALARM','END:VEVENT','END:VCALENDAR',''];
    const folded=lines.map(line=>{
      let out='',count=0;
      for(const ch of line){
        const len=new TextEncoder().encode(ch).length;
        if(count+len>74){out+='\r\n ';count=1;}
        out+=ch;count+=len;
      }
      return out;
    });
    download(new Blob([folded.join('\r\n')],{type:'text/calendar'}),doc.number+'.ics');
  }
  function sign(){
    dialog('Sign here',`<canvas id="pa-pad" width="900" height="320" aria-label="Draw your signature"></canvas>${button('clear','Clear signature')}`,'Save signature',()=>{
      if(!changed) return false;
      doc.signature=$('#pa-pad').toDataURL('image/png'); update('signature'); redraw();
    });
    wirePad();
  }
  function wirePad(){
    const c=$('#pa-pad'),ctx=c.getContext('2d');
    ctx.lineWidth=5;ctx.strokeStyle='#0B0B0F';ctx.lineCap='round';
    drawing=false; changed=false;
    function point(e){
      const r=c.getBoundingClientRect();
      return [(e.clientX-r.left)*c.width/r.width,(e.clientY-r.top)*c.height/r.height];
    }
    let startPoint;
    c.onpointerdown=e=>{drawing=true;c.setPointerCapture(e.pointerId);ctx.beginPath();startPoint=point(e);ctx.moveTo(...startPoint);};
    c.onpointermove=e=>{
      if(!drawing||!c.hasPointerCapture(e.pointerId))return;
      const pos=point(e);
      if(Math.hypot(pos[0]-startPoint[0],pos[1]-startPoint[1])<3)return;
      ctx.lineTo(...pos);ctx.stroke();changed=true;
    };
    c.onpointerup=c.onpointercancel=()=>{
      drawing=false;
      // Removing the error recenters the window. Wait until the stroke has ended.
      const error=$('dialog .pa-job-error');
      if(changed&&error?.textContent&&$('#pa-signer')?.value.trim())error.textContent='';
    };
  }
  async function image(file,path){
    if(!/^image\/(jpeg|png|webp|heic|heif|avif)$/.test(file.type)) throw Error();
    const img=new Image(),url=URL.createObjectURL(file);
    try{
      img.src=url;await img.decode();
      const ratio=Math.min(1,(path==='attachment'?2000:640)/Math.max(img.width,img.height));
      const c=document.createElement('canvas');
      c.width=Math.max(1,Math.round(img.width*ratio)); c.height=Math.max(1,Math.round(img.height*ratio));
      c.getContext('2d').drawImage(img,0,0,c.width,c.height);
      return c.toDataURL(path==='business.logo'?'image/png':'image/jpeg',0.86);
    } finally { URL.revokeObjectURL(url); }
  }

  root.addEventListener('input',e=>{
    const el=e.target, path=el.dataset.field;
    if(el.matches('textarea[data-grow]'))grow(el);
    if(el.getAttribute('aria-describedby')==='pa-payment-error'){
      const note=$('#pa-payment-error');
      note.textContent=tr(paymentProblem(el,E.totals(doc).due));
      if(!note.textContent){
        el.removeAttribute('aria-invalid');
        el.removeAttribute('aria-describedby');
      }
    }
    if(setting() && $('#pa-settings-error')?.textContent) $('#pa-settings-error').textContent='';
    if($('#pa-note')?.classList.contains('pa-bad')) $('#pa-note').hidden=true;
    if(el.hasAttribute('data-lang')){prefs.language=el.value;if(screen==='setup')doc.lang=el.value;build();return;}
    if(el.hasAttribute('data-search')){
      const cursor=el.selectionStart;query=el.value;redraw();
      const search=$('[data-search]');search.focus({preventScroll:true});search.setSelectionRange(cursor,cursor);return;
    }
    if(el.dataset.draft){
      const [kind,key]=el.dataset.draft.split('.'),draft=kind==='out'?outDraft:tripDraft;
      if(el.type==='date'&&el.value.length>10)el.value='';
      if(draft)draft[key]=el.type==='checkbox'?el.checked:el.value;
      const note=$('#pa-'+kind+'-error');if(note)note.textContent='';
      return;
    }
    if(el.hasAttribute('data-year')){year=el.value;return;}
    if(el.hasAttribute('data-qb-item')){prefs.quickbooksItem=el.value.trim()||'Services';return;}
    if(el.dataset.prefix){prefs.prefix[el.dataset.prefix]=el.value.trim();return;}
    if(el.dataset.next){prefs.next[el.dataset.next]=el.value;return;}
    if(!path) return;
    if(/^items\.\d+\.qty$/.test(path))doc.items[Number(path.split('.')[1])].minutes=0;
    if(path==='currency'&&!setting()&&approvalsFor(doc).length&&el.value!==doc.currency){
      el.value=doc.currency;return tell('Keep the currency on the signed approval.','pa-bad');
    }
    if(path==='currency'&&!setting()&&jobCosts(doc).length&&el.value!==doc.currency){
      el.value=doc.currency;return tell('Keep the same currency as your private job costs.','pa-bad');
    }
    if(el.type==='date' && el.value.length>10)el.value='';
    write(doc,path,el.type==='checkbox'?el.checked:el.value);
    if(!setting()&&(path==='date'||path==='term')){
      $('#pa-custom').hidden=doc.term!=='date';
      if(doc.term!=='date') doc.due=E.later(doc.date,doc.term);
      $('[data-field="due"]').value=doc.due;
    }
    // The text size chosen on a document becomes the size for new documents too.
    if(path==='textSize'&&!setting())state.defaults.textSize=doc.textSize;
    if(path==='currency'){
      doc.paper=doc.currency==='USD'?'Letter':'A4';
      $('[data-field="paper"]').value=doc.paper;
    }
    if(setting())refreshProblem();
    update(path);
    if(path==='business.art'||path==='currency'){
      redraw();$('[data-field="'+path+'"]').focus({preventScroll:true});
    }
  });
  root.addEventListener('toggle',e=>{if(e.target.open)e.target.querySelectorAll('textarea[data-grow]').forEach(grow);},true);
  root.addEventListener('change',async e=>{
    const el=e.target;
    if(el.type==='tel'&&el.dataset.field){
      const nice=nicePhone(el.value);
      if(nice!==el.value){el.value=nice;el.dispatchEvent(new Event('input',{bubbles:true}));}
    }
    if(el.hasAttribute('data-filter')){ filter=el.value;redraw();return; }
    if(el.dataset.trip){
      const [i,key]=el.dataset.trip.split('.'),t=state.trips[Number(i)];
      if(!t)return;
      const value=el.type==='checkbox'?el.checked:el.value.trim();
      if(value===t[key])return;
      const next={...t,[key]:value},problem=tripProblem(next);
      if(problem){if(el.type==='checkbox')el.checked=t.round;else el.value=t[key];return tell(problem,'pa-bad');}
      if(key==='miles')next.miles=E.decimal(next.miles,1);
      Object.assign(t,next);save();
      if(key==='date'&&!within(t.date,span(period)))redraw();else refreshBook();
      return;
    }
    if(el.hasAttribute('data-period')){ period=el.value;redraw();$('[data-period]')?.focus({preventScroll:true});return; }
    if(el.id==='pa-mile-rate'){
      const raw=el.value.trim();
      if(raw&&(E.decimal(raw,3)===null||E.units(raw,3)<=0n||E.units(raw,3)>99999n)){el.value=state.mileRate;return tell('Enter a rate like 0.76, or leave it empty.','pa-bad');}
      const next=raw?E.decimal(raw,3):'';
      if(next===state.mileRate)return;
      state.mileRate=next;save();redraw();return;
    }
    if(el.id==='pa-trip-to'&&tripDraft)return fillTrip(tripDraft,'#pa-trip-');
    if(el.id==='pa-x-to')return fillTrip(null,'#pa-x-');
    if(el.id==='pa-out-what'&&outDraft){
      const past=state.spending.findLast(x=>x.description.trim().toLowerCase()===outDraft.description.trim().toLowerCase());
      if(past){outDraft.category=past.category;$('#pa-out-cat').value=past.category;}
      return;
    }
    if(el.id==='pa-out-file'){
      const file=el.files?.[0];el.value='';
      if(!file||!outDraft)return;
      try{outDraft.photo=await image(file,'attachment');redraw();}
      catch{$('#pa-out-error').textContent=tr('Choose a JPG, PNG or WebP picture.');}
      return;
    }
    if(el.dataset.pick && el.value!==''){
      const items=el.dataset.pick==='item';
      const v=clone(library(items)[Number(el.value)][1]);
      if(items){
        // Reuse the rate without billing the previous job's quantity.
        const empty=E.item();
        const slot=doc.items.findIndex(row=>Object.keys(empty).every(k=>row[k]===empty[k]));
        const index=slot<0?doc.items.length:slot;
        v.qty='1';v.minutes=0;
        doc.items[index]=v;
        update('items');
        const qty=$('[data-field="items.'+index+'.qty"]');
        qty.scrollIntoView({block:'center'});qty.focus();qty.select();
      }else {doc.customer=v;update('customer');redraw();}
      return;
    }
    if(el.id==='pa-attachments'){
      const files=Array.from(el.files);el.value='';if(files.length) await attach(files);return;
    }
    const file=el.files?.[0];
    if(!file) return;
    el.value='';
    if(el.id==='pa-verify'){
      if(pendingBackup)await finishBackup(file,pendingBackup);
      return;
    }
    if(el.id==='pa-file'){
      try{
        const data=JSON.parse(await file.text());
        if(data?.paidLink===1&&/^[0-9a-f]{32}$/.test(data.key))return askLink(data.key);
        if(data?.paidLock){
          if(!cryptoReady())return tell('This device cannot unlock protected records here. Use an up-to-date copy of Paid.','pa-bad');
          dialog('Unlock this backup',small('Enter the password you used when you saved this file.')+
            passwordField('Backup password')+'<p id="pa-backup-error" class="pa-warning" role="alert"></p>',
            'Unlock',async()=>{
              const field=$('#pa-password'),box=$('dialog'),submit=$('dialog [data-act="confirm"]');
              if(submit.disabled)return false;
              submit.disabled=true;
              try{
                const {book,lock}=await unseal(data,field.value,'backup');
                if(!box.open||!field.isConnected)return false;
                field.value='';prepareRestore(book,lock);
              }catch{
                if(field.isConnected&&$('#pa-backup-error'))$('#pa-backup-error').textContent=tr('Check the password or choose another copy. Your records are unchanged.');
              }finally{submit.disabled=false;}
              return false;
            });
          return;
        }
        readRecords(data);
        prepareRestore(data,null);
      }catch{ tell('Choose a backup file saved by Paid. Your records are unchanged.','pa-bad'); }
    }else{
      const current=doc, target=photoTarget;
      try{
        const url=await image(file,target);
        if(doc!==current || (!setting()&&locked())) return;
        write(doc,target,url);update(target);redraw();
      }catch { tell('Choose a JPG, PNG or WebP picture.','pa-bad'); }
    }
  });
  // One open section per group. A tap can blur the field before "toggle" fires.
  const foldGroups='.ph-topics,.pa-form,.pa-stats,.pa-ledger';
  const writing=()=>document.activeElement?.matches('input,textarea,select')?document.activeElement:null;
  const editingBeforeTap=new WeakMap();
  // A tap on a miles box marks the number in it, so typing replaces it: a filled-in 10 and then 12 is 12, not 1012. A second tap puts the cursor where it lands.
  let marked=null;
  const markNumber=el=>{marked=el.value?el:null;if(marked)el.setSelectionRange(0,el.value.length);};
  root.addEventListener('focusin',e=>{if(e.target.matches('#pa-trip-miles,[data-trip$=".miles"]'))markNumber(e.target);});
  root.addEventListener('focusout',e=>{if(e.target===marked)marked=null;});
  root.addEventListener('pointerdown',e=>{if(e.target===marked)marked=null;},true);
  root.addEventListener('click',e=>{if(marked&&e.target===marked)markNumber(marked);},true);   // lifting the finger or the mouse would unmark it
  root.addEventListener('keydown',e=>{if(e.target===marked&&/^(Arrow|Home|End)/.test(e.key))marked=null;},true);
  root.addEventListener('beforeinput',e=>{
    if(e.target!==marked)return;
    // A phone that dropped the mark by itself: the first digit still replaces the number.
    if(e.inputType==='insertText'&&/^\d/.test(e.data||'')&&marked.selectionStart===marked.selectionEnd)marked.value='';
    marked=null;
  },true);
  // Enter adds the row, so a week of trips can be typed one after another.
  root.addEventListener('keydown',e=>{
    if(e.key==='Enter'&&!e.isComposing&&e.target.dataset?.trip&&e.target.type!=='checkbox'){
      e.preventDefault();
      const key=e.target.dataset.trip.split('.')[1],row=e.target.closest('.pa-trip').nextElementSibling;
      (row?.querySelector('[data-trip$=".'+key+'"],[data-draft="trip.'+key+'"]')||e.target).focus();
      return;
    }
    if(e.key!=='Enter'||e.isComposing||!e.target.dataset?.draft)return;
    e.preventDefault();
    e.target.dispatchEvent(new Event('change',{bubbles:true}));
    if(e.target.dataset.draft.startsWith('trip.'))addTrip();else addSpend();
  });
  // A place you have driven before brings back its miles and reason. A customer brings back the job.
  function fillTrip(draft,prefix){
    const get=k=>$(prefix+k)?.value??'', set=(k,v)=>{const el=$(prefix+k);if(el&&!el.value.trim()){el.value=v;if(draft)draft[k==='why'?'purpose':k]=v;}};
    const from=get('from').trim().toLowerCase(),to=get('to').trim().toLowerCase();
    if(!to)return;
    const same=t=>t.to.trim().toLowerCase()===to&&t.from.trim().toLowerCase()===from||t.from.trim().toLowerCase()===to&&t.to.trim().toLowerCase()===from&&from;
    const past=state.trips.findLast(same)||state.trips.findLast(t=>t.to.trim().toLowerCase()===to);
    if(past){set('miles',past.miles);set('why',past.purpose);return;}
    const customer=state.docs.findLast(d=>[d.customer.company,d.customer.name].some(v=>v.trim().toLowerCase()===to));
    if(customer)set('why',tr('Job')+' · '+get('to').trim());
  }
  function spendProblem(x){
    if(!x.description.trim())return 'Enter what you paid for.';
    if(!x.date)return 'Choose a date.';
    if(E.decimal(x.amount)===null||E.units(x.amount)<=0n||ambiguous(x.amount))return 'Enter an amount above zero, like 65.00.';
    return '';
  }
  function tripProblem(t){
    if(!t.to.trim())return 'Enter where you drove to.';
    if(!t.date)return 'Choose a date.';
    if(E.decimal(t.miles,1)===null||E.units(t.miles,1)<=0n)return 'Enter the miles, like 14 or 14.5.';
    return '';
  }
  function addSpend(){
    const x=outDraft,note=$('#pa-out-error');
    if(!x)return;
    const problem=spendProblem(x);
    if(problem){note.textContent=tr(problem);return;}
    state.spending.push({date:x.date,description:x.description.trim(),category:x.category,amount:fixed(E.units(x.amount)),
      currency:state.defaults.currency,photo:x.photo});
    outDraft={...blankOut(),date:x.date,category:x.category};
    save();redraw();
    $('#pa-out-what')?.focus({preventScroll:true});
    tell('Expense added.','pa-good');
  }
  function addTrip(){
    const t=tripDraft,note=$('#pa-trip-error');
    if(!t)return;
    const problem=tripProblem(t);
    if(problem){note.textContent=tr(problem);return;}
    const trip={date:t.date,from:t.from.trim(),to:t.to.trim(),purpose:t.purpose.trim(),miles:E.decimal(t.miles,1),round:!!t.round};
    state.trips.push(trip);
    // The next trip starts where this one ended, on the same day.
    tripDraft={...blankTrip(),date:t.date,from:trip.round?trip.from:trip.to};
    save();redraw();
    $('#pa-trip-to')?.focus({preventScroll:true});
  }
  function editSpend(i){
    const x=state.spending[i];
    let photo=x.photo,busy=false;
    dialog('Edit expense',`<label>What did you pay for?<input id="pa-x-what" maxlength="180" value="${esc(x.description)}"></label>
      ${pair(`<label>Amount<input id="pa-x-amount" inputmode="decimal" maxlength="19" value="${esc(x.amount)}"></label>`,
        `<label>Date<input id="pa-x-date" type="date" value="${esc(x.date)}"></label>`)}
      <label>Category<select id="pa-x-cat">${options(spendCategories,x.category)}</select></label>
      <img class="pa-photo" id="pa-x-scan" alt="" ${photo?`src="${esc(photo)}"`:'hidden'}>
      <input id="pa-x-file" type="file" accept="image/*" hidden>
      ${actions(button('xPhoto',photo?'Replace receipt photo':'Add receipt photo'),photo?button('xNoPhoto','Remove receipt photo'):'')}
      <p class="pa-warning pa-job-error" role="alert"></p>`,'Save',()=>{
        if(busy)return false;
        const next={date:$('#pa-x-date').value,description:$('#pa-x-what').value.trim(),category:$('#pa-x-cat').value,amount:$('#pa-x-amount').value.trim(),photo};
        const problem=spendProblem(next);
        if(problem){error.textContent=tr(problem);return false;}
        Object.assign(x,{...next,amount:fixed(E.units(next.amount))});
        save();redraw();tell('Expense saved.','pa-good');
      });
    const file=$('#pa-x-file'),scan=$('#pa-x-scan'),error=$('dialog .pa-job-error'),submit=$('dialog [data-act="confirm"]');
    $('dialog [data-act="xPhoto"]').onclick=e=>{e.stopPropagation();file.click();};
    const none=$('dialog [data-act="xNoPhoto"]');
    if(none)none.onclick=e=>{e.stopPropagation();photo='';scan.hidden=true;none.remove();};
    file.onchange=async()=>{
      const selected=file.files?.[0];file.value='';
      if(!selected||busy)return;
      busy=submit.disabled=true;error.textContent='';
      try{photo=await image(selected,'attachment');scan.src=photo;scan.hidden=false;}
      catch{error.textContent=tr('Choose a JPG, PNG or WebP picture.');}
      finally{busy=submit.disabled=false;}
    };
  }
  root.addEventListener('pointerdown',event=>{
    const fold=event.target.closest('summary')?.parentElement;
    if(fold&&!fold.open)editingBeforeTap.set(fold,writing());
  },true);
  root.addEventListener('toggle',event=>{
    const fold=event.target;
    if(!fold.matches('details')||!fold.open)return;
    const group=fold.closest(foldGroups);
    if(!group)return;
    const before=editingBeforeTap.get(fold)||null,active=writing();
    editingBeforeTap.delete(fold);
    for(const other of group.querySelectorAll('details[open]')){
      if(other.closest(foldGroups)!==group || other.contains(fold)||fold.contains(other))continue;
      if(other.contains(before)||other.contains(active))continue;
      other.open=false;
    }
    const summary=fold.querySelector('summary');
    if(summary?.getBoundingClientRect().bottom<0 && fold.contains(document.activeElement))
      summary.scrollIntoView({block:'nearest'});
  },true);
  let lastConfirmed;
  root.addEventListener('click',async e=>{
    const btn=e.target.closest('[data-act]');
    if(!btn) return;
    const [act,key]=btn.dataset.act.split(':');
    // A second tap may land on a different control after a dialog closes.
    if(e.detail && lastConfirmed && e.timeStamp-lastConfirmed.timeStamp<450 &&
      Math.hypot(e.clientX-lastConfirmed.clientX,e.clientY-lastConfirmed.clientY)<16)return;
    if(act==='confirm' && e.detail && $('dialog #pa-method, dialog #pa-kind, dialog #pa-correct, dialog #pa-remove-confirm'))lastConfirmed={timeStamp:e.timeStamp,clientX:e.clientX,clientY:e.clientY};
    if(e.detail>1 && ['nextStep','confirm','add','back','pdf','saveSettings'].includes(act)) return;
    try{
      switch(act){
        case 'walk':walkthrough();break;
        case 'steps':dialog('Go straight to',small('Nothing is lost.')+steps.map(([s],i)=>button('step:'+i,s)).join(''),'Close',()=>{});break;
        case 'step':
          if(key==='4'){$('dialog').close();reviewInvoice();}
          else stepTo(Number(key));
          break;
        case 'back':stepTo(step-1);break;
        case 'skip':stepTo(-1);break;
        case 'nextStep':guideNext();break;
        case 'settings':preferences('settings');break;
        case 'once':preferences('once');break;
        case 'cancelSettings':select(prior);break;
        case 'saveSettings':finishSettings();break;
        case 'businesses':businessMenu();break;
        case 'switch':{
          const i=Number(key);$('dialog').close();
          if(i!==current)switchTo(i);break;
        }
        case 'addBusiness':addBusiness();break;
        case 'cancelAdd':cancelAdd();break;
        case 'removeBusiness':removeBusiness();break;
        case 'unlink':dialog('Disconnect Paid from Claude?',small('Invoices already here stay. New ones from Claude no longer arrive.'),'Disconnect',async()=>{
          await linkRecord('readwrite',store=>store.delete('link'));
          link=null;linkFrame?.remove();linkFrame=null;linkReady=false;linkBusy=false;linkSending=null;linkTold='';
          redraw();tell('Disconnected.');
        });break;
        case 'arrivedOpen':{
          const r=arrived.splice(Number(key),1)[0];if(!r)break;
          const i=books.indexOf(r.book),open=()=>{if(state.docs.includes(r.doc))select(r.doc);else showArrived();};
          if(i>=0&&i!==current)switchTo(i,open);else open();break;
        }
        case 'allBusinesses':allBusinesses();break;
        case 'bill':{
          const [bi,i]=key.split('.').map(Number);$('dialog').close();
          if(bi===current)select(state.docs[i]);
          else if(books[bi]?.docs[i])switchTo(bi,()=>select(state.docs[i]));
          break;
        }
        case 'return':pendingStart=null;select(doc);break;
        case 'new':
          start(()=>dialog('New document',small('Your work stays in Who owes me.')+
            `<label>Start with<select id="pa-kind">${options(['Invoice','Estimate',['Receipt','Cash sale receipt']],'Invoice')}</select></label>`,'Create',()=>select(E.fresh(state,$('#pa-kind').value))));
          break;
        case 'create':
          if(E.types.includes(key))start(()=>select(E.fresh(state,key)));break;
        case 'list':showList();break;
        case 'money':showList('Income');break;
        case 'mtab':filter=key;redraw();$('[data-act="mtab:'+key+'"]')?.focus({preventScroll:true});break;
        case 'outAdd':addSpend();break;
        case 'outPhoto':$('#pa-out-file').click();break;
        case 'outEdit':editSpend(Number(key));break;
        case 'outView':{
          const x=state.spending[key];
          dialog('Receipt',`<strong data-raw>${esc(x.description)}</strong><img class="pa-private-photo" src="${esc(x.photo)}" alt="">`,'Close',()=>{});
          break;
        }
        case 'outRemove':confirmRemove('this expense',()=>{state.spending.splice(Number(key),1);save();redraw();});break;
        case 'tripAdd':addTrip();break;
        case 'mileage':showList('Miles');break;
        case 'bookDone':{
          // A started line counts too. Save it first, then go back.
          const t=tripDraft;
          if(t&&(t.to.trim()||String(t.miles).trim())){const n=state.trips.length;addTrip();if(state.trips.length===n)break;}
          select(doc);tell('Your mileage book is saved on this device.','pa-good');break;
        }
        case 'newsShow':newsShow(key);break;
        case 'tripRemove':confirmRemove('this trip',()=>{state.trips.splice(Number(key),1);save();redraw();});break;
        case 'document':select(doc);break;
        case 'tools':chooseTools();break;
        case 'statement':showList('Bills');break;
        case 'records':showList();break;
        case 'group':{
          const next=filter===key?'Bills':key;
          filter=next;redraw();$('[data-act="group:'+key+'"]')?.focus({preventScroll:true});break;
        }
        case 'books':showList();$('#pa-export').open=true;go('#pa-export');break;
        case 'late':showList('Overdue');break;
        case 'repeats':showList('Repeats');break;
        case 'customerPDF':await customerPDF(state.docs[key]);break;
        case 'customer':showList('All',personKey(state.docs[key].customer));break;
        case 'all':showList();break;
        case 'stop':
          dialog('Stop repeating?',small('Are you sure? Existing invoices stay in your records.'),'Stop repeating',()=>{
            state.docs[key].repeat='';state.docs[key].nextRepeat='';save();redraw();
          });break;
        case 'file':download(fileBatch[key].blob,fileBatch[key].name);break;
        case 'accountant':case 'quickbooks':exportYear(act);break;
        case 'open': select(state.docs[key]); break;
        case 'linked': select(find(doc.receipt||doc.invoice||doc.reference));break;
        case 'shareReminder':await navigator.share({text:$('#pa-message').value}).catch(()=>{});break;
        case 'reminder': reminder(state.docs[key]);break;
        case 'settle': select(state.docs[key]);paid();break;
        case 'payment':case 'finishSale': paid();break;
        case 'correct':correctPayment(key);break;
        case 'removePayment':case 'reopenSale':confirmPaymentRemoval(key,act==='reopenSale');break;
        case 'calendar':calendar();break;
        case 'part':start(()=>receiptFor(doc,doc.payments[key],true));break;
        case 'fee':{
          const fee=feeAmount(doc);
          dialog(doc.appliedFee?'Remove late fee?':'Add late fee?',small(doc.appliedFee?'Are you sure? You can apply the fee again.':'This adds '+amount(fee)+' to the invoice and reminder.'),'Confirm',()=>{
            doc.appliedFee=doc.appliedFee?'':fixed(fee);update('appliedFee');redraw();
          });break;
        }
        case 'copy':start(()=>{const copy=duplicate(state.docs[key]);append(copy);save();select(copy);});break;
        case 'archive':archive(state.docs[key]);break;
        case 'invoice': if(valid()) start(()=>convert(false));break;
        case 'sent': if(valid()&&checkTotal(markSent)) markSent();break;
        case 'jump': go('#pa-preview');break;
        case 'zoom': zoom();break;
        case 'wlang': case 'wnext': case 'wprev': case 'wdone': welcomeAct(act,key);break;
        case 'welcome': welcome(1,true);break;
        case 'size': setSize(key);break;
        case 'top': go('#pa-top');break;
        case 'prev':case 'next':page+=act==='prev'?-1:1;showPage();break;
        case 'time':enterTime(Number(key));break;
        case 'tax':{
          const row=doc.items[key];
          row.taxable=row.taxable===false;
          update('items.'+key+'.taxable');redraw();break;
        }
        case 'useCredit':{
          const src=find(key),due=E.totals({...doc,creditFrom:''}).due,left=src?creditLeft(src):0n;
          if(due<=0n){tell('Add the work first, then use the credit.');break;}
          const use=left<due?left:due;
          if(use<=0n)break;
          doc.creditFrom=src.number;doc.creditAmount=fixed(use);
          update('creditFrom');redraw();tell(tr('Credit used')+' · '+amount(use),'pa-good');break;
        }
        case 'uncredit':
          doc.creditFrom='';doc.creditAmount='';update('creditFrom');redraw();break;
        case 'credit':{
          // Phones' number pads have no minus key. This turns a line into a credit and back.
          const row=doc.items[key],raw=row.price.trim(),field=$('[data-field="items.'+key+'.price"]');
          row.price=/^[-\u2212\u2013]/.test(raw)?raw.replace(/^[-\u2212\u2013]\s*/,''):raw&&E.priceUnits(raw)?'-'+raw:raw;
          if(!raw||!E.priceUnits(raw)){field?.focus();tell('Enter the amount first, then tap Make it a credit.');break;}
          if(field)field.value=row.price;
          update('items.'+key+'.price');redraw();break;
        }
        case 'add':
          doc.items.push(E.item());update('items');
          $('[data-field="items.'+(doc.items.length-1)+'.description"]').focus();break;
        case 'drop':
          confirmRemove(doc.items[key].description||'this item',()=>{doc.items.splice(Number(key),1);update('items');});break;
        case 'photo': photoTarget=key;$('#pa-image').click();break;
        case 'remove':
          confirmRemove(key==='business.logo'?'your logo':key==='signature'?'your signature':'this picture',()=>{write(doc,key,'');update(key);redraw();});break;
        case 'sign':sign();break;
        case 'clear':{
          const c=$('#pa-pad'); c.getContext('2d').clearRect(0,0,c.width,c.height);changed=false;break;
        }
        case 'backup':await backup();break;
        case 'protect':protect();break;
        case 'lock':await lockNow();break;
        case 'downloadBackup':if(pendingBackup)download(pendingBackup.blob,pendingBackup.filename);break;
        case 'restore':$('#pa-file').click();break;
        case 'cancel':{
          const prices=$('dialog[open] #pa-zero');
          $('dialog').close();
          if(prices)reviewPrices();
          break;
        }
        case 'confirm':{
          const box=$('dialog');
          const handler=modalAction;
          if(await handler()!==false && box.open && handler===modalAction) box.close();break;
        }
        case 'approvalAdd':approvalAdd();break;
        case 'approvalPDF':{
          const a=state.approvals[key];
          download(await E.approvalPDF(a.snapshot,a),a.id+'.pdf');break;
        }
        case 'extraBill':billExtra(state.approvals[key]);break;
        case 'costAdd':costEditor();break;
        case 'costEdit':costEditor(state.costs[key]);break;
        case 'costPhoto':$('#pa-cost-photo').click();break;
        case 'viewCost':{
          const c=state.costs[key];
          dialog('Private receipt',`<strong data-raw>${esc(c.description)}</strong><img class="pa-private-photo" src="${esc(c.photo)}" alt="">`,'Close',()=>{});
          $('dialog [data-act="cancel"]').hidden=true;
          break;
        }
        case 'deleteCost':{
          const c=state.costs[key];
          confirmRemove(c.description+' · '+E.money(E.units(c.amount),c.currency),()=>{
            state.costs=state.costs.filter(item=>item!==c);save();redraw();
          });break;
        }
        case 'attach':$('#pa-attachments').click();break;
        case 'up':case 'down':{
          const i=Number(key),to=i+(act==='up'?-1:1);
          doc.attachments.splice(to,0,doc.attachments.splice(i,1)[0]);
          update('attachments');redraw();break;
        }
        case 'removeFile':confirmRemove(doc.attachments[key].name,()=>{doc.attachments.splice(Number(key),1);update('attachments');redraw();});break;
        case 'allFiles':case 'pdf':case 'share':case 'email':await send(act);break;
      }
    }catch{tell('Try again after saving a backup and reopening Paid.','pa-bad');}
  });
  open();
})();


/* Installation works on the site. The downloaded copy already runs on its own. */
(() => {
  'use strict';
  const root = document.querySelector('[data-pa]');
  if (!root) return;
  const base = new URL('.', document.currentScript?.src || location.href);
  const originalSite = location.hostname === 'unfunded.ai';
  const offlineFile = location.protocol === 'file:';
  const standalone = matchMedia('(display-mode: standalone)');
  const alreadyOpen = () => offlineFile || navigator.standalone || standalone.matches;
  const path = name => new URL(name, base).href;
  const ua = navigator.userAgent;
  const appleMobile = /iPhone|iPod|iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  if(appleMobile)root.dataset.appleMobile='';
  const phone = appleMobile || /Android/.test(ua);
  let promptEvent, installed = false, advice = '', offlineFailed = false;

  // The install controls can appear after saved documents load.
  function updateControls() {
    const hide = Boolean(installed || alreadyOpen());
    root.querySelectorAll('[data-install-box], [data-install], [data-download]').forEach(el => {
      el.hidden = hide;
    });
    const copy = root.querySelector('[data-computer-copy]');
    if (copy) copy.hidden = hide || phone;
    const link = root.querySelector('[data-download]');
    if (link && !hide) {
      link.href = path('Paid.html');
      link.download = 'Paid.html';
    }
    const note = root.querySelector('[data-install-note]');
    if (note) {
      const translate = s => window.PaidWords?.[window.PaidAppLanguage]?.ui?.[s] || s;
      const warning = phone ? 'Offline setup couldn’t finish. Connect to the internet and reopen Paid.' :
        'Offline setup couldn’t finish. Try again online or choose Download for a computer.';
      const message = [advice, offlineFailed && warning].filter(Boolean).map(translate).join(' ');
      note.hidden = hide || !message;
      if (note.textContent !== message) note.textContent = message;
    }
  }

  const observe = new MutationObserver(changes => {
    if (changes.some(change => Array.from(change.addedNodes).some(node =>
      node.nodeType === 1 && (node.matches('[data-install], [data-download]') ||
        node.querySelector('[data-install], [data-download]'))))) updateControls();
  });
  observe.observe(root, { childList: true, subtree: true });
  updateControls();
  if (offlineFile) return;

  function guide() {
    if (appleMobile)
      return 'Tap Share. In Safari, look at the bottom or under More. In Chrome, look at the top next to the address. In other browsers, open the menu. Tap Add to Home Screen, turn on Open as Web App if shown, then tap Add. Open the new Paid icon while online.';
    if (/Android/.test(ua))
      return 'In Chrome, tap the three dots, then Install and create shortcut, then Install. If you see Install app, tap that instead.';
    if (/Edg\//.test(ua))
      return 'In Edge, open Settings and more, then More tools, Apps and Install this site as an app.';
    if (/Firefox\//.test(ua))
      return /Windows/.test(ua) ? 'In Firefox, click the web apps button in the address bar. If it’s missing, choose Download for a computer below.'
        : 'Choose Download for a computer below, then Download Paid. Open Paid.html to get started.';
    if (/Chrome\//.test(ua))
      return 'In Chrome, open the menu, choose Cast, save, and share, then Install page as app.';
    if (/Safari\//.test(ua) && /Macintosh/.test(ua))
      return 'In Safari, choose File, then Add to Dock. Click Add. Open Paid from the Dock while online.';
    return 'Open this page in Chrome, Edge or Safari, or choose Download for a computer below.';
  }

  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    promptEvent = event;
    advice = '';
    updateControls();
  });
  window.addEventListener('appinstalled', () => {
    installed = true;
    promptEvent = null;
    updateControls();
  });
  standalone.addEventListener?.('change', updateControls);

  root.addEventListener('click', async event => {
    if (!event.target.closest('[data-install]')) return;
    event.preventDefault();
    if (originalSite) {
      location.assign('https://paid.unfunded.ai/paid/' + (window.PaidAppLanguage==='es'?'?lang=es':''));
      return;
    }
    if (promptEvent) {
      const prompt = promptEvent;
      promptEvent = null;
      try {
        await prompt.prompt();
        const choice = await prompt.userChoice;
        advice = choice.outcome === 'accepted' ? '' : 'Choose Install Paid whenever you’re ready.';
      } catch {
        advice = guide();
      }
    } else {
      advice = guide();
    }
    updateControls();
  });

  function link(rel, name) {
    const existing = document.head.querySelector('link[rel="' + rel + '"]');
    const tag = existing || document.createElement('link');
    tag.rel = rel;
    tag.href = path(name);
    if (!existing) document.head.append(tag);
  }
  // unfunded.ai counts openings: Paid asks for one empty address, and nothing you typed is in it. A copy anywhere else counts nothing.
  if (/(^|\.)unfunded\.ai$/.test(location.hostname) && /\/Paid(\.html)?$/.test(location.pathname) && self === top) new Image().src = 'https://unfunded.ai/opened/paid';
  if(!originalSite || /\/Paid(\.html)?$/.test(location.pathname) || alreadyOpen())link('manifest', 'manifest.webmanifest');
  link('apple-touch-icon', 'icon-180.png');
  if ('serviceWorker' in navigator && window.isSecureContext) {
    navigator.serviceWorker.register(path('sw.js'), { scope: base.href, updateViaCache: 'none' })
      .catch(() => {
        offlineFailed = true;
        updateControls();
      });
  } else {
    offlineFailed = true;
    updateControls();
  }
})();
