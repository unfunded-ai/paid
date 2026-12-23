/* Paid help · local hints, searchable topics and tours on the actual controls. */
(function () {
  'use strict';
  const views = new WeakMap(), tours = new WeakMap();
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const norm = text => String(text).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
  const action = key => '[data-act="'+key+'"]';
  const field = key => '[data-field="'+key+'"]';
  const optional={
    hours:['hours'],charges:['discounts','charges'],repeat:['repeat'],attach:['attachments'],sign:['notes'],
    costs:['costs'],approval:['approval'],quickbooks:['books'],accountant:['books'],
    moneyOut:['spending'],miles:['trips'],made:['spending'],poSite:['poSite'],lineTax:['charges']
  };
  const selector = {
    here:'[data-ph-now]',tools:action('tools'),switchBusiness:action('businesses'),addBusiness:action('addBusiness'),
    removeBusiness:action('removeBusiness'),allBusinesses:action('allBusinesses'),choice:'.pa-options input',choices:action('confirm'),
    costAdd:action('costAdd'),costWhat:'#pa-cost-what',costAmount:'#pa-cost-amount',costPhoto:action('costPhoto'),costSave:action('confirm'),
    statementBill:'.pa-bill:has([data-act^="customerPDF:"]) > summary',statementPDF:'[data-act^="customerPDF:"]',
    approvalAdd:action('approvalAdd'),approvalWhat:'#pa-approval-what',approvalAmount:'#pa-approval-amount',approvalReview:action('confirm'),
    signer:'#pa-signer',approvalPad:'#pa-pad',approve:action('confirm'),
    customer:field('customer.name'), customerEmail:field('customer.email'), description:'[data-field$=".description"]', quantity:'[data-field$=".qty"]',
    price:'[data-field$=".price"]', time:'[data-act^="time:"]',hours:'#pa-hours',minutes:'#pa-minutes',applyTime:action('confirm'),
    once:action('once'),artwork:field('business.art'),picture:'[data-act^="photo:items."]',drop:'[data-act^="drop:"]',
    addItem:action('add'),savedItem:'[data-pick="item"]',nextStep:action('nextStep'),back:action('back'),skip:action('skip'),
    archive:'[data-act^="archive:"]',safeCancel:action('cancel'),copy:'[data-act^="copy:"]',stopRepeat:'[data-act^="stop:"]',
    discount:field('discount'),taxRate:field('taxes.0.rate'),shipping:field('shipping'),deposit:field('deposit'),attach:action('attach'),
    term:field('term'), download:action('pdf'), business:field('business.name'),
    logo:action('photo:business.logo'), saveSettings:action('saveSettings'), pay:field('pay.zelle'), qr:field('pay.qr'),
    prefix:'[data-prefix="Invoice"]', number:'[data-next="Invoice"]', lang:'[data-lang]', docLang:'[data-doc-lang]',
    share:action('share'), sent:action('sent'), email:action('email'), confirm:action('confirm'),
    invoice:action('invoice'), payment:action('payment'), amount:'#pa-amount', paidDate:'#pa-paid-date', method:'#pa-method',
    filter:'[data-filter]', reminder:'[data-act^="reminder:"]', tone:'#pa-tone', message:'#pa-message',
    search:'[data-search]', open:'[data-act^="open:"]', year:'[data-year]', quickbooks:action('quickbooks'),
    accountant:action('accountant'), backup:action('backup'), protect:action('protect'), password:'#pa-password',repeatPassword:'#pa-repeat-password',turnOn:action('confirm'),unlockFile:'#pa-password',restore:action('restore'), install:'[data-install]',
    sign:action('sign'), finishSale:action('finishSale'), saleConfirm:action('confirm'),
    repeat:field('repeat'), fee:field('feeValue'), feeType:field('feeType'), calendar:action('calendar'), pad:'#pa-pad', new:action('new'), kind:'#pa-kind',
    paymentSearch:'.pa-statement [data-search]',
    paymentBill:'.pa-bill:has([data-act^="correct:"]:not([data-act$=".deposit"])) > summary',
    saleBill:'.pa-bill:has([data-act$=".sale"]) > summary',depositBill:'.pa-bill:has([data-act$=".deposit"]) > summary',
    fixPayment:'[data-act^="correct:"]:not([data-act$=".deposit"])',fixDeposit:'[data-act^="correct:"][data-act$=".deposit"]',
    fixSale:'[data-act^="correct:"][data-act$=".sale"]',takeBack:'[data-act^="removePayment:"]',
    reopenSale:'[data-act^="reopenSale:"]',saveFix:action('confirm'),
    statement:action('statement'),outstanding:action('group:Outstanding'),lateBills:action('group:Late'),settled:action('group:Settled'),
    settings:action('settings'),ledger:action('list'),editor:action('document'),
    newInvoice:action('create:Invoice'),newEstimate:action('create:Estimate'),newSale:action('create:Receipt'),
    income:action('money'),incomeTotals:'#pa-money',
    outTab:action('mtab:Out'),milesTab:action('mileage'),miles:action('mileage'),period:'[data-period]',
    outWhat:'#pa-out-what',outAmount:'#pa-out-amount',outCat:'#pa-out-cat',outPhoto:action('outPhoto'),outAdd:action('outAdd'),
    tripFrom:'#pa-trip-from',tripTo:'#pa-trip-to',tripMiles:'#pa-trip-miles',tripWhy:'#pa-trip-why',tripRound:'#pa-trip-round',tripAdd:action('tripAdd'),
    creditLink:'[data-act^="credit:"]',useCredit:'[data-act^="useCredit:"]',lineTax:'[data-act^="tax:"]',
    jobSite:field('jobSite'),poNumber:field('poNumber')
  };
  const keyFor = el => {
    const jobField={'pa-cost-what':'costWhat','pa-cost-amount':'costAmount','pa-approval-what':'approvalWhat','pa-approval-amount':'approvalAmount','pa-signer':'signer'}[el.id];
    if(jobField)return jobField;
    if(el.id==='pa-repeat-password')return 'repeatPassword';
    if(el.id==='pa-password')return el.autocomplete==='new-password'?'newPassword':
      el.closest('dialog')?.querySelector('#pa-backup-error')?'backupPassword':'currentPassword';
    if(el.dataset.searchKind==='Out'||el.dataset.searchKind==='Miles')return 'search'+el.dataset.searchKind;
    for(const [attr,key] of Object.entries({
      prefix:'prefix',next:'next',lang:'lang',docLang:'docLang',filter:'filter',search:'search',year:'year'
    })) if(attr in el.dataset) return key;
    if(el.hasAttribute('data-qb-item')) return 'qbItem';
    if(el.dataset.pick) return el.dataset.pick==='item'?'pickItem':'pickCustomer';
    const key=el.dataset.field || el.id;
    if(/^attachments\.\d+\.caption$/.test(key)) return 'caption';
    return ({'pa-rec-prefix':'prefix',paidDate:'pa-paid-date',method:'pa-method',lang:'docLang'})[key] || key.replace(/\.\d+\./,'.');
  };
  function control(label,attr,value=''){
    const b=document.createElement('button');
    b.type='button'; b.setAttribute(attr,value); b.textContent=label;
    return b;
  }
  function decorate(root,w){
    for(const btn of root.querySelectorAll('[data-help]')) btn.setAttribute('aria-label',w.heading);
    for(const dlg of root.querySelectorAll('dialog:not(.ph-dialog)')){
      const header=dlg.querySelector('#pa-question,h3');
      if(!header || dlg.querySelector('[data-help]')) continue;
      const btn=control('?','data-help','popup');
      btn.className='ph-popup-help';btn.setAttribute('aria-label',w.heading);
      header.before(btn);
    }
    for(const el of root.querySelectorAll('label input:not([type=hidden]):not([type=file]),label textarea,label select')){
      if(el.closest('.ph-dialog,.ph-card,[data-ph-skip]') || el.hidden) continue;
      const label=el.closest('label');
      const key=keyFor(el), copy=w.fields[key];
      if(!copy && (el.type==='checkbox'||el.type==='radio')) continue;
      let box=label.parentElement;
      if(!box.classList.contains('ph-unit')){
        box=document.createElement('div');box.className='ph-unit';
        label.before(box); box.append(label);
        if(el.type==='checkbox') box.classList.add('ph-toggle');
        const head=document.createElement('span');
        head.className='ph-label';
        if(el.type!=='checkbox'){
          while(label.firstChild && label.firstChild!==el && !label.firstChild.contains(el)) head.append(label.firstChild);
          if(head.childNodes.length) label.prepend(head);
        }
        const b=control('?','data-ph-tip',key);
        b.className='ph-tip';
        const hint=document.createElement('small');hint.className='ph-hint';
        box.append(b,hint);
      }
      const b=box.querySelector('.ph-tip'), hint=box.querySelector('.ph-hint');
      b.dataset.phTip=key;
      b.setAttribute('aria-label',w.tip+' '+(box.querySelector('.ph-label')?.textContent || label.textContent).trim());
      const example=copy ? copy[0] : el.placeholder || w.hint;
      hint.textContent=example ? w.exampleLead+' '+example : '';
      hint.hidden=!example || el.tagName==='SELECT' || ['date','checkbox'].includes(el.type);
      if(hint.hidden) hint.textContent='';
    }
  }
  function place(node,target){
    const anchor=target.matches('input,select,textarea')?target.closest('.ph-unit')||target:target;
    const r=anchor.getBoundingClientRect(), v=window.visualViewport;
    const warning=target.getAttribute('aria-describedby')==='pa-field-error' && document.getElementById('pa-field-error');
    const bottom=warning?Math.max(r.bottom,warning.getBoundingClientRect().bottom):r.bottom;
    const top=v?.offsetTop||0, left=v?.offsetLeft||0, width=v?.width||window.innerWidth, height=v?.height||window.innerHeight;
    const h=node.offsetHeight, wid=node.offsetWidth, limit=top+height-10;
    const x=Math.max(left+10,Math.min(r.left+(r.width-wid)/2,left+width-wid-10));
    // Leave Company and address and the next controls reachable below a flagged field.
    const above=(warning||target.dataset.field==='customer.name') && r.top-top>=h+24;
    const below=bottom+14+h<=limit || (r.top-top < h+20 && r.top-top<limit-bottom);
    const y=!above&&below?bottom+14:r.top-h-14;
    node.style.left=Math.round(x)+'px';
    node.style.top=Math.round(Math.max(top+10,Math.min(y,limit-h)))+'px';
  }
  function bind(root){
    let state, w, tip, owner, pinned, panel, tour, turn, lastAction, lastItem=0;
    const modal=()=>root.querySelector('dialog[open]:not(.ph-dialog)');
    tours.set(root,id=>startTour(id));
    function hideTip(){
      owner?.removeAttribute('aria-describedby');
      tip?.remove(); tip=null;owner=null;pinned=false;
    }
    function showTip(b,keep){
      if(b===owner && pinned && keep){ hideTip();return; }
      if(pinned && !keep) return;
      hideTip();
      owner=b;pinned=keep;
      const text=w.fields[b.dataset.phTip]?.[1] || w.pick;
      tip=document.createElement('div');tip.className='ph-bubble';tip.id='pa-help-tip';
      tip.setAttribute('role','tooltip');tip.textContent=text;
      b.setAttribute('aria-describedby',tip.id);
      (b.closest('dialog')||root).append(tip);place(tip,b);
    }
    function topicHtml(t,expand){
      return `<details class="ph-topic"${expand?' open':''}><summary>${esc(t.title)}</summary>
        <p class="ph-path">${esc(t.path)}</p>
        <ol>${t.steps.map(step=>'<li>'+esc(step.text)+'</li>').join('')}</ol>
        <p class="ph-advice">${esc(t.tip)}</p>
        <button type="button" data-ph-tour="${esc(t.id)}">${esc(w.show)}</button></details>`;
    }
    function search(input,related){
      const list=panel.querySelector('.ph-topics');
      const q=norm(input);
      // Ignore common filler words, preserving short names like QR and numbers.
      const skip=new Set('a an and am are at be can do does for from get how i in is it just me my of on only or she he someone some the them they to was what when where with you your ve as etc has all that el la los las un una para de del como mi mis se en al por que es con donde y o lo a su'.split(' '));
      const words=[...new Set(q.split(' ').filter(word=>word && !skip.has(word)))];
      const group=(name,items)=>items.length?'<h4>'+esc(name)+'</h4>'+items.map(t=>topicHtml(t,false)).join(''):'';
      if(!q){
        const local=w.topics.filter(t=>t.screen===state.screen);
        const rest=w.topics.filter(t=>!local.includes(t));
        list.innerHTML=group(w.context,local)+w.groups.map((g,n)=>group(g,rest.filter(t=>t.group===n))).join('');
        return;
      }
      const scores=w.topics.map(t=>{
        const title=norm(t.title), keys=norm(t.keywords+' '+t.tags.join(' ')+' '+t.path.split(/(?:Save choices|Guardar selección)\. /).at(-1));
        const body=norm(t.tip+' '+t.steps.map(s=>s.text).join(' '));
        const phrase=text=>(' '+text+' ').includes(' '+q+' ');
        const match=(text,word)=>(' '+text+' ').includes(' '+word+' ') ||
          (word.length>=4 && (' '+text).includes(' '+word));
        const intent=words.includes('duplicate') && words.includes('invoice') && !words.some(x=>['number','payment','payments'].includes(x))?'copy':({'more tools':'tools','mas herramientas':'tools',signature:'sign',firma:'sign',photo:'attach',foto:'attach',paid:'paid',pagado:'paid',unpaid:'statement',receipt:'paid',recibo:'paid',quote:'quote',parts:'materials',cancel:'cancel',cancelar:'cancel'})[q];
        let score=related===t.id?1000:intent===t.id?100:0, matched=0;
        for(const word of words){
          const points=match(title,word)?9:match(keys,word)?7:word.length>=4&&match(body,word)?2:0;
          if(points)matched++;
          score+=points;
        }
        if(words.length && phrase(title))score+=50;
        if(words.length && phrase(keys))score+=35;
        if(words.length && matched===words.length)score+=12;
        return {t,score,matched};
      }).filter(x=>x.t.id===related || (x.score>=7 && (x.matched>=Math.ceil(words.length/2) || x.score>=100)))
        .sort((a,b)=>b.score-a.score);
      if(scores.length && !related){
        const best=scores[0].matched;
        if(best>1)for(let i=scores.length-1;i>0;i--)if(scores[i].matched<best)scores.splice(i,1);
      }
      list.innerHTML=scores.length?scores.map(({t},i)=>topicHtml(t,i===0)).join(''):'<p>'+esc(w.empty)+'</p>';
    }
    function dismiss(){
      if(!panel) return;
      const el=panel; panel=null;
      if(el.open) el.close();
      el.remove();
    }
    function openHelp(btn){
      hideTip();endTour();dismiss();
      const box=btn.closest('dialog');
      const q=box?.querySelector('#pa-question,h3')?.textContent?.trim()||'';
      const matches=[['#pa-protection-error','protect'],['#pa-backup-error','restore'],['#pa-verify-note','backup'],['#pa-hours','hours'],['#pa-kind','direct'],['#pa-tone','reminder'],['#pa-amount','part'],['#pa-method','direct'],['#pa-pad','sign']];
      const related=box?(box.querySelector('[data-guide]')?.dataset.guide || matches.find(([sel])=>box.querySelector(sel))?.[1] ||
        ({drop:'removeItem',archive:'cancel',stop:'stop',email:'computer',restore:'restore',backup:'backup',fee:'fees'})[lastAction]):null;
      const el=panel=document.createElement('dialog');el.className='ph-dialog';
      el.setAttribute('aria-labelledby','pa-help-title');
      el.innerHTML=`<div class="ph-header"><h3 id="pa-help-title">${esc(w.heading)}</h3>
          <button type="button" data-ph-close>${esc(w.close)}</button></div>
        <p class="ph-about">${esc((box?w.screen.dialog:w.screen[state.screen])||w.screen.editor)}</p>
        <button type="button" class="pa-link" data-ph-walk>${esc(w.walk)}</button>
        <label>${esc(w.search)}<input type="search" autocomplete="off" placeholder="${esc(w.example)}"></label>
        <p class="pa-credit">${state.lang==='es'?'Hecho por':'Made by'} <a href="https://unfunded.ai/${state.lang==='es'?'es/':''}" target="_blank" rel="noopener">unfunded.ai</a></p>
        <div class="ph-topics"></div>`;
      root.append(el);
      const input=el.querySelector('input');
      input.value=q;
      input.oninput=()=>search(input.value);
      search(q,related);
      el.addEventListener('close',()=>{if(panel===el) dismiss();},{once:true});
      el.showModal();
    }

    function endTour(){
      clearTimeout(turn);
      if(tour){
        tour.target?.classList.remove('ph-focus');
        tour.card?.remove();
        tour=null;
      }
    }
    function targetFor(step){
      const dialog=modal();
      let scope=dialog||root;
      if(!dialog && !step.locator && ['time','description','quantity','price','drop','picture'].includes(step.target)){
        const lines=root.querySelectorAll('.pa-item');
        scope=lines[lastItem]||lines[lines.length-1]||root;
      }
      if(dialog){
        if(dialog.querySelector('#pa-zero')&&step.target==='price')return dialog.querySelector(action('cancel'));
        const kind=dialog.querySelector('#pa-repeat-password')?'protect':dialog.querySelector('#pa-protection-error')?'disable':
          dialog.querySelector('#pa-backup-error')?'unlockFile':dialog.querySelector('[data-guide="restore"]')?'restore':
          dialog.querySelector('#pa-verify-note')?'backup':dialog.querySelector('[data-guide="backup"]')?'download':dialog.querySelector('#pa-correct')?'correct':dialog.querySelector('#pa-remove-confirm')?'removal':
          dialog.querySelector('#pa-hours')?'time':dialog.querySelector('#pa-kind')?'new':
          dialog.querySelector('#pa-amount')?'payment':
          dialog.querySelector('#pa-paid-date')?'finishSale':
          dialog.querySelector('#pa-tone')?'reminder':
          dialog.querySelector('.pa-options')?'tools':dialog.querySelector('#pa-cost-what')?'costs':
          dialog.querySelector('#pa-approval-what')?'approval':dialog.querySelector('#pa-signer')?'approvalSign':
          dialog.querySelector('#pa-pad')?'sign':lastAction;
        const allowed={
          tools:['choice','choices'],costs:['costWhat','costAmount','costPhoto','costSave'],
          approval:['approvalWhat','approvalAmount','approvalReview'],approvalSign:['signer','approvalPad','approve'],
          protect:['password','repeatPassword','turnOn'],unlockFile:['unlockFile'],
          correct:['amount','paidDate','method','saveFix','takeBack','reopenSale'],removal:['safeCancel'],
          time:['hours','minutes','applyTime'],archive:['safeCancel'],drop:['safeCancel'],new:['kind','confirm'],payment:['amount','paidDate','method','confirm'],finishSale:['paidDate','method','saleConfirm'],
          reminder:['tone','message'],sign:['pad','confirm'],backup:['confirm'],restore:['confirm'],email:['confirm']
        };
        if(step.target!=='here'&&!allowed[kind]?.includes(step.target))return null;
        if(step.target==='confirm' && !({new:'direct quote',payment:'paid part',backup:'backup',restore:'restore',email:'computer',sign:'sign'})[kind]?.split(' ').includes(tour?.id)) return null;
      } else if(['choices','approvalReview','approve','costSave','turnOn','password','repeatPassword','unlockFile','confirm','saleConfirm','safeCancel','applyTime','saveFix'].includes(step.target))return null;
      if(step.target==='protect' && state.protected)return null;
      if(!dialog && ['statementPDF','fixPayment','fixSale','fixDeposit'].includes(step.target)){
        scope=tour?.bill?root.querySelector('#'+tour.bill):root.querySelector('.pa-bill[open]');
        if(!scope)return null;
      }
      const selectorText=step.locator?step.locator:step.tool?'[data-tool="'+step.tool+'"]':step.target==='download' && tour?.id==='computer' && root.querySelector(action('allFiles'))?action('allFiles'):
        step.target==='ledger'&&state.screen==='statement'?action('records'):selector[step.target];
      if(!selectorText)return null;
      if(['archive','copy','stopRepeat'].includes(step.target) && scope.querySelectorAll('.pa-record').length>1)return null;
      for(const node of scope.querySelectorAll(selectorText)){
        if(node.disabled || node.closest('[hidden],.ph-card,.ph-dialog'))continue;
        // A statement row is a choice. Wait for the user to open it.
        if(node.matches('.pa-bill > summary'))return node;
        // Expand optional fields without activating any app buttons.
        for(let details=node.closest('details');details;details=details.parentElement.closest('details')) details.open=true;
        if(node.getClientRects().length) return node;
      }
      return null;
    }
    function drawTour(){
      if(!tour) return;
      const t=tour, topic=t.topic;
      if(!topic || t.i>=topic.steps.length){endTour();return;}
      const step=topic.steps[t.i];
      const popup=modal();
      if(popup?.querySelector('#pa-zero') && !t.fromZero){
        if(t.card)t.card.hidden=true;
        return;
      }
      const blocked=state.screen==='setup' || state.screen==='backup';
      let text=step.text, target=targetFor(step);
      // targetFor has already opened Edit. Point to the visible option.
      if(step.target==='once' && target)text=state.editChoice?w.tapChoice.replace('{choice}',state.editChoice):step.text;
      if(popup?.querySelector('#pa-zero')&&t.fromZero)t.nav=true;
      if(target?.matches('.pa-bill[open] > summary')){
        t.bill=target.parentElement.id;
        t.i++;drawTour();return;
      }
      if(popup && popup.querySelector('#pa-correct') && step.target==='amount' && !target && t.id==='correct'){
        t.i++;drawTour();return;
      }
      if(!popup && ['statement','income'].includes(state.screen) && topic.screen==='ledger' && t.i===t.start){
        target=targetFor({target:'ledger'});text=w.records;t.nav=true;
      }
      if(t.id==='restore' && step.target==='unlockFile' && popup?.querySelector('[data-guide="restore"]')){
        t.i++;drawTour();return;
      }
      if(t.id==='backup' && step.target==='confirm' && (!popup||popup.querySelector('[data-guide="backup"]'))){
        endTour();return;
      }
      if(!target && !popup && state.walkStep>=0){
        const needed=({customer:0,customerEmail:0,description:1,quantity:1,price:1,drop:1,time:1,savedItem:1,addItem:1,discount:1,taxRate:1,shipping:1,deposit:1,term:2,pay:3,download:4,share:4,email:4})[step.target];
        if(needed!==undefined && needed!==state.walkStep){
          const forward=needed>state.walkStep;
          target=targetFor({target:forward?'nextStep':'back'});
          text=forward?w.forward:w.previous;t.nav=true;
        }else if(['costAdd','approvalAdd','attach','sign','payment','repeat','finishSale','once'].includes(step.target)){
          target=targetFor({target:'skip'});text=w.skip;t.nav=true;
        }
      }
      if((!target||topic.screen==='income') && !popup && topic.screen!=='current' && topic.screen!==state.screen && t.i===t.start){
        // Only navigate to neutral screens. Never auto-submit, pay, download or discard settings.
        if(!blocked && !['settings','once','walk'].includes(state.screen)){
          const nav=topic.screen==='editor' && state.screen!=='ledger'?null:targetFor({target:topic.screen});
          if(nav){ target=nav; text=w.nav[topic.screen]; t.nav=true; }
          else if(!t.switched && typeof state.go==='function'){
            t.switched=true;
            state.go(topic.screen);
            schedule();return;
          }
        }
      }
      // Stay with the field if a date, related input or walk-through step needs a correction.
      const repair=!popup && (t.repair?.isConnected?t.repair:t.nav&&root.querySelector('[aria-describedby="pa-field-error"]'));
      if(repair){
        t.repair=target=repair;
        text=w.fields[keyFor(repair)]?.[1]||text;
      }
      if(t.target!==target){
        t.target?.classList.remove('ph-focus'); t.target=target;
        if(target){
          target.classList.add('ph-focus');
          target.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
        }
      }
      const scope=popup||root;
      if(!t.card || t.card.parentNode!==scope){
        t.card?.remove();
        t.card=document.createElement('aside');
        t.card.className='ph-card';t.card.setAttribute('role','status');
        scope.append(t.card);
      }
      const multiple=['archive','copy','stopRepeat'].includes(step.target)&&root.querySelectorAll('.pa-record').length>1;
      const installHint=root.hasAttribute('data-apple-mobile')&&root.querySelector('[data-install]:not([hidden])')
        ?w.appleInstall:w.missingByKey.install;
      const message=step.target==='install'&&!target?installHint:t.id==='protect'&&state.protected?w.alreadyProtected:multiple?w.single:state.screen==='setup'?w.finish:state.screen==='backup'?w.wait:popup?w.stop:w.missingByKey[step.target]||w.missing;
      const label=w.step.replace('{n}',String(t.i+1)).replace('{total}',String(topic.steps.length));
      const next=target?.matches('input,select,textarea,canvas,#pa-money')||step.target==='costPhoto';
      // Inside the walk-through its own Step x of 5 is on screen, so the card shows no second count.
      const content=`${state.walkStep>=0?'':`<small>${esc(label)}</small>`}<p>${esc(target?text:message)}</p>
        <div class="pa-actions"><button type="button" data-ph-end>${esc(w.close)}</button>
        ${next?'<button type="button" data-ph-next>'+esc(t.i===topic.steps.length-1?w.done:w.next)+'</button>':''}</div>`;
      if(t.content!==content || !t.card.firstChild){ t.card.innerHTML=content;t.content=content; }
      t.card.hidden=false;
      if(target)place(t.card,target);
      else{
        t.card.style.left=Math.max(10,(window.innerWidth-t.card.offsetWidth)/2)+'px';
        t.card.style.top=Math.max(10,window.innerHeight-t.card.offsetHeight-30)+'px';
      }
    }
    function schedule(){
      clearTimeout(turn);
      if(tour) turn=setTimeout(drawTour,40);
    }
    // Start from the current form. This shortcut never resets the document or opens another screen.
    function startHere(){
      dismiss();endTour();hideTip();
      const dialog=modal(), here=w.here;
      const topic=id=>w.topics.find(t=>t.id===id);
      const step=(target,key=target,extra={})=>({target,text:here[key],...extra});
      const filled=sel=>!!root.querySelector(sel)?.value?.trim();
      const from=(id,target)=>topic(id).steps.find(s=>s.target===target);
      const begin=(id,steps)=>{
        tour={id,i:0,start:0,topic:{screen:'current',steps},direct:true};
        drawTour();
      };
      if(dialog){
        if(!dialog.querySelector('#pa-method'))return;
        const sale=!dialog.querySelector('#pa-amount');
        const steps=sale?[from('direct','paidDate'),from('direct','method'),from('direct','saleConfirm')]:
          [step('amount'),from('paid','paidDate'),step('method'),step('confirm','payment')];
        const i=steps.findIndex(s=>s.target!=='confirm'&&s.target!=='saleConfirm'&&!filled(selector[s.target]));
        return begin(sale?'direct':'paid',steps.slice(Math.max(i,0)));
      }
      if(state.screen==='setup'||state.screen==='settings'){
        const setup=state.screen==='setup', steps=[];
        if(!filled(selector.business))steps.push(step('business'));
        if(!setup){
          const contact=[...root.querySelectorAll('#pa-business [data-field]')].find(el=>
            ['INPUT','TEXTAREA'].includes(el.tagName)&&!el.value.trim()&&w.fields[el.dataset.field]);
          if(contact)steps.push({target:'contact',text:w.fields[contact.dataset.field][1],locator:field(contact.dataset.field)});
        }
        const inputs=root.querySelectorAll('[data-field^="pay."]');
        const nextMethod=[...inputs].find(el=>el.type!=='checkbox'&&el.tagName!=='SELECT'&&!el.value.trim());
        if(nextMethod)steps.push(step('pay','pay',{locator:field(nextMethod.dataset.field)}));
        if(setup)steps.push(step('number'));
        else if(!state.once&&!steps.length)steps.push(step('lang'),step('docLang'));
        steps.push(step('saveSettings',setup?'finishSetup':'saveSettings'));
        return begin('form',steps);
      }
      if(state.screen==='backup')return startTour('backup');
      if(state.screen==='statement')return startTour('statement');
      if(state.screen==='income')return startTour('income');
      if(state.screen==='miles')return startTour('miles');
      if(state.screen==='ledger'){
        if(!root.querySelector('.pa-record')&&!filled(selector.search)&&root.querySelector(selector.filter)?.value==='All')
          return begin('ledger',[step('newInvoice')]);
        return startTour('ledger');
      }
      if(state.closed)return startTour('download');
      const receipt=state.documentType==='Receipt',estimate=state.documentType==='Estimate';
      const walk=state.walkStep,steps=[];
      if(walk<=0){
        if(!filled(selector.customer)&&!filled(field('customer.company')))steps.push(from('first','customer'));
        if(!filled(selector.customerEmail))steps.push(from('first','customerEmail'));
      }
      if(walk<=1){
        const lines=[...root.querySelectorAll('.pa-item')];
        if(!lines.length)steps.push(step('description'),from('first','quantity'),from('first','price'));
        const invalid=state.invalidFields();
        lines.forEach((row,i)=>{
          const input=(part,target)=>step(target,target,{locator:field('items.'+i+'.'+part)});
          const missing=part=>invalid.has('items.'+i+'.'+part);
          if(missing('description'))steps.push(input('description','description'));
          if(missing('qty')||missing('description'))steps.push(input('qty','quantity'));
          if(missing('price'))steps.push(input('price','price'));
        });
      }
      if(walk<=2&&!receipt)steps.push(step('term',estimate?'estimateTerm':'term'));
      if(walk>=0&&walk<=3)steps.push(step('pay','pay'));
      if(receipt)steps.push(...topic('direct').steps.slice(-4));
      else steps.push(step('download'));
      return begin(receipt?'direct':'first',steps);
    }
    function startTour(id){
      const topic=w.topics.find(x=>x.id===id);
      if(!topic) return;
      dismiss();endTour();
      let i=0;
      // Offer the real switches. Guided help never changes a preference on its own.
      const keys=topic.screen==='statement'?['statement']:optional[id]||[];
      const pending=keys.filter(k=>!state.tools[k]);
      const prefix=pending.length&&(!modal()||modal().querySelector('.pa-options'))&&
        (root.querySelector(action('tools'))||modal())?[
          {target:'tools',text:w.chooseTools},
          ...pending.map(k=>({target:'choice',tool:k,text:w.enableTool.replace('{tool}',state.toolNames[k])})),
          {target:'choices',text:w.saveChoices}
        ]:[];
      tour={id,i,start:prefix.length,fromZero:id==='zero'&&!!modal()?.querySelector('#pa-zero'),topic:{...topic,steps:[...prefix,...topic.steps]}};
      if(modal()){
        const found=tour.topic.steps.findIndex(s=>targetFor(s));
        if(found>=0)i=found;
      }
      tour.i=i;
      drawTour();
    }
    function nextStep(){
      if(!tour)return;
      const target=tour.target;
      if(target?.matches('[data-field],[data-next],#pa-amount,#pa-method,#pa-paid-date') && !state.checkField(target)){
        const problem=root.querySelector('[aria-describedby="pa-field-error"]');
        if(problem && problem!==target)tour.repair=problem;
        drawTour();
        return;
      }
      const current=tour;
      if(target?.dataset.field?.endsWith('.price')&&!state.checkPrice(()=>{if(tour===current)nextStep();}))return;
      if(!tour.nav&&!tour.repair)tour.i++;
      tour.repair=null;
      tour.nav=false;
      tour.target?.classList.remove('ph-focus');
      tour.target=null;
      schedule();
    }
    function reposition(){
      if(owner){
        if(owner.isConnected) place(tip,owner);
        else hideTip();
      }
      if(tour?.target?.isConnected && tour.card?.isConnected){
        const r=tour.target.getBoundingClientRect();
        tour.card.hidden=r.top>innerHeight || r.bottom<0;
        if(!tour.card.hidden)place(tour.card,tour.target);
      }
    }
    function tourClick(e){
      const btn=e.target.closest('button');
      if(btn?.hasAttribute('data-ph-now')){
        e.preventDefault();e.stopPropagation();startHere();return;
      }
      if(btn?.matches('[data-help],[data-ph-tip],[data-ph-close],[data-ph-walk],[data-ph-tour],[data-ph-next],[data-ph-end]')){
        e.preventDefault();e.stopPropagation();
        if(btn.matches('[data-ph-tip]')) {showTip(btn,true);return;}
        hideTip();
        if(btn.matches('[data-help]'))openHelp(btn);
        else if(btn.matches('[data-ph-close]'))dismiss();
        else if(btn.matches('[data-ph-walk]')){
          dismiss();
          if(modal() || state.screen==='setup' || state.screen==='backup') startTour('first');
          else state.walk();
        }else if(btn.matches('[data-ph-tour]'))startTour(btn.dataset.phTour);
        else if(btn.matches('[data-ph-next]'))nextStep();
        else endTour();
        return;
      }
      if(btn?.dataset.act==='confirm'&&modal()?.querySelector('#pa-zero')){
        if(tour?.fromZero)endTour();
        return;
      }
      if(btn?.dataset.act) lastAction=btn.dataset.act.split(':')[0];
      const bill=e.target.closest('.pa-bill > summary');
      if(bill && tour?.target?.matches('.pa-bill > summary')){
        tour.bill=bill.parentElement.id;
        nextStep();return;
      }
      if(btn?.dataset.act?.startsWith('correct:') && tour?.target?.matches('[data-act^="correct:"]')){
        nextStep();return;
      }
      if(tour?.target?.contains(e.target) && tour.target.matches('button,a,summary')) nextStep();
      else if(tour?.target && btn && !btn.closest('.ph-card')) endTour();
    }
    root.addEventListener('click',tourClick,true);
    root.addEventListener('change',e=>{
      if(tour?.target===e.target && e.target.matches('select,[data-tool]:checked')) nextStep();
    },true);
    root.addEventListener('input',()=>{if(tour)requestAnimationFrame(reposition);});
    root.addEventListener('close',()=>{ hideTip();schedule(); },true);
    root.addEventListener('mouseover',e=>{
      const btn=e.target.closest('.ph-tip');
      if(btn&&!pinned)showTip(btn,false);
    });
    root.addEventListener('mouseout',e=>{
      if(owner===e.target&&!pinned && document.activeElement!==owner)hideTip();
    });
    root.addEventListener('focusin',e=>{
      const row=e.target.closest('.pa-item');
      if(row){
        lastItem=Array.from(root.querySelectorAll('.pa-item')).indexOf(row);
        if(tour && tour.target?.closest('.pa-item') && tour.target.closest('.pa-item')!==row) schedule();
      }
      if(e.target.matches('.ph-tip'))showTip(e.target,false);
    });
    root.addEventListener('focusout',e=>{
      if(owner===e.target)hideTip();
    });
    document.addEventListener('pointerdown',e=>{
      if(owner && !owner.contains(e.target))hideTip();
    },true);
    document.addEventListener('keydown',e=>{
      if(e.key!=='Escape' || (!tour && !owner))return;
      e.preventDefault();e.stopPropagation();
      if(owner) hideTip();else endTour();
    },true);
    window.addEventListener('resize',reposition);
    window.addEventListener('scroll',reposition,true);
    window.visualViewport?.addEventListener('resize',reposition);
    return opts=>{
      state=opts.screen==='list'?{...opts,screen:'ledger'}:opts;
      w=window.PaidWords[opts.lang]?.help || window.PaidWords.en.help;
      if(!w)return;
      if(state.editChoice){
        // The phone folds both actions under Edit. Keep the desktop directions intact.
        const topics=[...w.topics,w.mobileEdit].map(topic=>{
          if(!topic.steps.some(s=>s.target==='once'))return topic;
          return {...topic,path:topic.mobilePath||topic.path,steps:topic.steps.map(s=>
            s.target==='once'?{...s,text:w.mobileEdit.steps[0].text.replace('{choice}',state.editChoice)}:s)};
        });
        w={...w,topics};
      }
      if(panel && !panel.isConnected)panel=null;
      if(owner && !owner.isConnected)hideTip();
      decorate(root,w);
      schedule();
    };
  }
  window.PaidHelp={
    // Start a Show me tour from the app, for example from What's new.
    tour(root,id){tours.get(root)?.(id);},
    mount(options){
      if(!views.has(options.root))views.set(options.root,bind(options.root));
      views.get(options.root)(options);
    }
  };
})();
