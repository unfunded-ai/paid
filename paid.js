/* Paid · exact decimal arithmetic, document numbering and printable pages. */
(function () {
  'use strict';
  const currencies = ['USD','EUR','GBP','CAD','AUD','DKK','SEK','NOK','CHF','NZD','MXN','INR','BRL','ZAR','SGD','HKD','PLN','PHP'];
  const accents = {'Black':'#0B0B0F','Ink blue':'#204266','Forest green':'#235344','Deep red':'#8A2932','Plum':'#693C60','Warm grey':'#665E57'};
  const types = ['Estimate','Invoice','Receipt'];
  const methods = ['Cash','Zelle','Check','Venmo','PayPal','Cash App','Bank transfer','Other'];
  const locales = {EUR:'de-DE',DKK:'da-DK',NOK:'nb-NO',SEK:'sv-SE',BRL:'pt-BR',PLN:'pl-PL',INR:'en-IN'};
  const formatters = new Map();
  function money(cents, currency) {
    if (!formatters.has(currency)) formatters.set(currency, new Intl.NumberFormat(locales[currency] || 'en-US',
      {style:'currency', currency, minimumFractionDigits:2, maximumFractionDigits:2}));
    cents = BigInt(cents);
    // A credit line can be below zero. Format the amount, then put the minus in front.
    if (cents < 0n) return '\u2212' + money(-cents, currency);
    const fraction = String(cents % 100n).padStart(2,'0');
    return formatters.get(currency).formatToParts(cents / 100n)
      .map(p => p.type === 'fraction' ? fraction : p.value).join('');
  }

  // (22 Dec 2026) REAL WORDS IN THE PDF. Each page is still the same picture as before, so a PDF looks exactly the same
  // on every device. Over the picture every line is written once more in invisible ink, in the same place and exactly as
  // wide as the drawn line, so a customer can copy the amount, the invoice number or the Zelle address, search for a
  // word, and have the page read aloud. The invisible words use the font in textfont.js (made by make-textfont.py):
  // it has no shapes, only the letters' codes, so it is tiny. A line with a letter that font does not have (Chinese,
  // Korean, Hebrew, Arabic, emoji) stays picture only, as before, so nothing ever copies out wrong.
  // The words on a page are part of its picture, so each page also gets the same words, invisible, on top:
  // then a PDF reader can search them, copy them and read them aloud. Letters that Helvetica has (English,
  // Spanish and the rest of Western Europe) use it: every reader knows its letter shapes, so a search
  // highlights the word the eye sees. Other letters use PaidText (textfont.js), a font of empty shapes,
  // one per letter, made by make-textfont.py. Letters neither has (Chinese, Hebrew...) stay picture only.
  const textFont = window.PaidTextFont;
  const winExtra = new Set([...'\u20ac\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\u017d\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\u017e\u0178'].map(ch => ch.codePointAt(0)));
  function helveticaHas(s) {
    for (const ch of s) {
      const c = ch.codePointAt(0);
      if (!((c >= 0x20 && c <= 0x7e) || (c >= 0xa0 && c <= 0xff) || winExtra.has(c))) return false;
    }
    return true;
  }
  function knownLetters(s) {
    if (!textFont) return false;
    for (const ch of s) {
      const c = ch.codePointAt(0);
      if (!textFont.ranges.some(([a, b]) => c >= a && c <= b)) return false;
    }
    return true;
  }
  // words: [text, x, baseline, size, weight, align, max] in the order a person reads them.
  // measure and fontOf measure the line exactly as the page's canvas drew it.
  function hiddenText(file, words, measure, fontOf) {
    if (!words?.length) return;
    for (const [str, x, base, size, weight, align, max] of words) {
      if (!str || !str.trim()) continue;
      const latin = helveticaHas(str);
      if (!latin && !knownLetters(str)) continue;
      measure.font = fontOf(size, weight);
      const natural = measure.measureText(str).width;
      if (!(natural > 0)) continue;
      // A line too long for its room is drawn squeezed (canvas maxWidth): squeeze the invisible words the same way.
      const drawn = Math.min(natural, max), squeeze = drawn / natural;
      const left = align === 'right' ? x - drawn : align === 'center' ? x - drawn / 2 : x;
      if (latin) file.setFont('helvetica', 'normal');
      else {
        if (!file.paidText) {
          file.addFileToVFS('PaidText.ttf', textFont.data);
          file.addFont('PaidText.ttf', 'PaidText', 'normal');
          file.paidText = true;
        }
        file.setFont('PaidText', 'normal');
      }
      file.setFontSize(size);
      // Each word, with the space after it, is placed where the canvas drew it and exactly as wide, so a
      // search or a double-click lands on the word the eye sees, and copied words never run together.
      let before = str.match(/^\s*/)[0];
      for (const word of str.match(/\S+\s*/g) || []) {
        const start = measure.measureText(before).width, end = measure.measureText(before + word).width;
        before += word;
        // Chrome's reader skips a lone letter in PaidText (its shape is empty, so it is 0 wide): give it a space.
        const piece = !latin && [...word].length === 1 ? word + ' ' : word;
        const plain = file.getTextWidth(piece);
        if (end > start && plain > 0) file.text(piece, left + start * squeeze, base, {renderingMode: 'invisible', horizontalScale: (end - start) * squeeze / plain});
      }
    }
  }

  // Accept either decimal mark and grouped prices. Never pass through binary fractions.
  // signed: a line price may start with a minus, for a credit.
  function decimal(value, precision = 2, signed = false) {
    let s = String(value ?? '').trim();
    if (!s) return '0';
    if (signed && /^[-\u2212\u2013]/.test(s)) {
      const rest = s.slice(1).trim();
      const n = rest ? decimal(rest, precision) : null;
      return n === null ? null : /[1-9]/.test(n) ? '-' + n : '0';
    }
    if (s.length > 24 || !/^[\d., '\u00a0\u202f]+$/.test(s)) return null;
    const sep = Math.max(s.lastIndexOf('.'), s.lastIndexOf(','));
    const grouped = /^\d{1,3}([.,])\d{3}(?:\1\d{3})*$/.test(s);
    let whole = s, fraction = '';
    if (sep >= 0 && !(grouped && (precision === 2 || sep > 3))) {
      whole = s.slice(0,sep);
      fraction = s.slice(sep+1);
      if (whole.includes(s[sep]) || !/^\d*$/.test(fraction) || fraction.length > precision) return null;
    }
    if (!/^\d*$/.test(whole) && !/^\d{1,3}([., '\u00a0\u202f])\d{3}(?:\1\d{3})*$/.test(whole)) return null;
    whole = whole.replace(/\D/g,'');
    if ((!whole && !fraction) || whole.length > 12) return null;
    return (whole || '0') + (fraction ? '.' + fraction : '');
  }
  function units(value, precision = 2, signed = false) {
    const s = decimal(value,precision,signed) || '0', minus = s.startsWith('-');
    const [whole, frac=''] = (minus ? s.slice(1) : s).split('.');
    const n = BigInt(whole + frac.padEnd(precision,'0'));
    return minus ? -n : n;
  }
  // A line price may carry up to four decimals, like 0.1909 per square foot, and a minus
  // for a credit. Everything a price meant before keeps its meaning: 1,500 is still
  // fifteen hundred. Only a price that two decimals cannot hold is read with four.
  function price(value) {
    const s = String(value ?? '').trim();
    const two = /^[-\u2212\u2013]?\s*0[.,]\d{3}$/.test(s) ? null : decimal(s, 2, true);
    return two !== null ? two : decimal(s, 4, true);
  }
  // The price in ten-thousandths of the currency.
  function priceUnits(value) {
    const s = price(value) || '0', minus = s.startsWith('-');
    const [whole, frac=''] = (minus ? s.slice(1) : s).split('.');
    const n = BigInt(whole + frac.padEnd(4,'0'));
    return minus ? -n : n;
  }
  // Show a price with two decimals, or all four when it needs them: $0.1909.
  function unitMoney(value, currency) {
    const n = priceUnits(value);
    if (n % 100n === 0n) return money(n / 100n, currency);
    if (n < 0n) return '\u2212' + unitMoney(String(price(value)).slice(1), currency);
    money(0n, currency);
    const digits = String(n % 10000n).padStart(4, '0').replace(/0+$/, '');
    return formatters.get(currency).formatToParts(n / 10000n)
      .map(p => p.type === 'fraction' ? digits.padEnd(2, '0') : p.value).join('');
  }
  // Round half away from zero, the same way for charges and credits.
  const rounded = (a,b) => a < 0n ? -((-a + b/2n) / b) : (a + b/2n) / b;
  const percent = (amount,rate) => rounded(amount * units(rate,4),1000000n);
  // Keep exact minutes for timed work. Only the quantity shown in the form is rounded.
  const hourQuantity = minutes => String(Math.round(minutes*10000/60)/10000);
  const timeLabel = minutes => [Math.floor(minutes/60)+'h',minutes%60+'m'].join(' ');
  function lineGross(item) {
    const each=priceUnits(item.price);
    return item.minutes ? rounded(each*BigInt(item.minutes),6000n) : rounded(each*units(item.qty,4),1000000n);
  }
  function totals(doc) {
    const gross = doc.items.map(lineGross);
    const lineDiscounts = doc.items.map((item,i)=>{
      // A credit line takes no discount of its own.
      if(gross[i]<=0n)return 0n;
      const n=item.discountType==='%' ? percent(gross[i],item.discount) : units(item.discount);
      return n>gross[i]?gross[i]:n;
    });
    const lines=gross.map((n,i)=>n-lineDiscounts[i]);
    const subtotal = lines.reduce((a,b) => a+b, 0n);
    const reduction = doc.discountType === '%' ? percent(subtotal,doc.discount) : units(doc.discount);
    const discount = subtotal <= 0n ? 0n : reduction > subtotal ? subtotal : reduction;
    const base = subtotal - discount, shipping = units(doc.shipping);
    // Lines can be left out of tax. With every line taxed, tax is on the whole bill as always.
    // Otherwise the taxed lines carry their share of the bill discount.
    const taxed = doc.items.map(item => item.taxable !== false);
    let taxBase = base;
    if (taxed.some(t => !t)) {
      const part = lines.reduce((n, v, i) => taxed[i] ? n + v : n, 0n);
      const share = subtotal > 0n && part > 0n ? rounded(discount * part, subtotal) : 0n;
      taxBase = part - share;
      if (taxBase < 0n) taxBase = 0n;
      if (taxBase > base) taxBase = base > 0n ? base : 0n;
    }
    const taxes = doc.taxes.map(t => percent(taxBase,t.rate));
    const fee = units(doc.appliedFee);
    const total = base + shipping + fee + taxes.reduce((a,b) => a+b, 0n);
    const deposit = units(doc.deposit);
    // Credit carried over from an overpaid invoice counts as paid, but it is not new money.
    const credited = doc.creditFrom ? units(doc.creditAmount) : 0n;
    const paid = (doc.payments||[]).reduce((n,p)=>n+units(p.amount),deposit+credited);
    return {lines,lineDiscounts,subtotal,discount,shipping,taxes,taxBase,taxed:taxed.some(t=>!t),credited,total,deposit,paid,fee,
      due:total>paid?total-paid:0n,credit:paid>total?paid-total:0n};
  }
  function today(date = new Date()) {
    if(!Number.isFinite(date.getTime()) || date.getFullYear()<1 || date.getFullYear()>9999)return '';
    return [String(date.getFullYear()).padStart(4,'0'),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
  }
  function later(iso,days) {
    if (!iso) return '';
    const date = new Date(iso+'T12:00:00');
    date.setDate(date.getDate()+Number(days));
    return today(date);
  }
  const shortDate = new Intl.DateTimeFormat('en-US',{year:'numeric',month:'short',day:'numeric'});
  const esMonths = ['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
  // Spanish dates are written out (3 ene 2027): 01/03/2027 reads as 3 March to some and 1 January to others.
  function esDate(iso) {
    return /^\d{4}-\d{2}-\d{2}/.test(iso||'') ? Number(iso.slice(8,10)) + ' ' + esMonths[Number(iso.slice(5,7))-1] + ' ' + iso.slice(0,4) : '';
  }
  function dateLabel(iso) {
    return iso && !isNaN(Date.parse(iso)) ? shortDate.format(new Date(iso+'T12:00:00')) : '';
  }
  function status(doc, now=today()) {
    if (doc.void) return 'Void';
    if (doc.type === 'Receipt' && !doc.paidDate) return 'Draft';
    if (doc.type === 'Receipt' || doc.receipt || (doc.type==='Invoice' && totals(doc).paid>0n && !totals(doc).due)) return 'Paid';
    if (doc.type === 'Invoice' && (doc.sent||doc.payments?.length) && doc.due && doc.due < now && totals(doc).due) return 'Overdue';
    return doc.sent || doc.payments?.length ? 'Sent' : 'Draft';
  }
  function number(state,type) {
    let n = state.next[type];
    const used = new Set([...state.docs.map(x=>x.number),...state.deleted]);
    let id;
    do { id = state.prefix[type] + String(n++).padStart(4,'0'); } while (used.has(id));
    return {id,next:n};
  }
  function fresh(state,type='Invoice') {
    const date = today(), term = type === 'Estimate' ? '30' : state.defaults.term;
    return {...structuredClone(state.defaults),type,number:number(state,type).id,date,term,due:later(date,term),
      paidDate:'',method:'',reference:'',receipt:'',invoice:'',sent:false,customer:{name:'',company:'',address:'',email:''},jobSite:'',poNumber:'',creditFrom:'',creditAmount:'',
      items:[item()],payments:[],attachments:[],void:false,partial:false,repeat:'',nextRepeat:'',repeatReady:false,appliedFee:'',discount:'',discountType:'%',shipping:'',deposit:''};
  }
  function item() {
    return {description:'',price:'',qty:'1',minutes:0,medium:'',size:'',edition:'',picture:'',discount:'',discountType:'%',taxable:true};
  }
  function initial() {
    return {version:3,tools:{hours:false,discounts:false,charges:false,repeat:false,notes:false,attachments:false,costs:false,approval:false,statement:false,books:false,spending:false,trips:false,poSite:false},
      approvals:[],costs:[],spending:[],trips:[],mileRate:'',corrections:[],guideStep:-1,quickbooksItem:'Services',deleted:[],created:0,changed:false,lastBackup:'',since:today(),configured:false,language:'en',guided:false,docs:[],active:'',next:{Invoice:1001,Estimate:1001,Receipt:1001},prefix:{Invoice:'INV-',Estimate:'EST-',Receipt:'REC-'},
      defaults:{business:{name:'',address:'',email:'',phone:'',website:'',tax:'',logo:'',art:false,accent:accents.Black},
        pay:{cashapp:'',zelle:'',venmo:'',paypal:'',bank:'',check:'',cash:false,qr:''},
        feeValue:'',feeType:'amount',term:'14',lang:'en',taxes:[{label:'Sales tax',rate:''},{label:'',rate:''}],notes:'',signature:'',currency:'USD',paper:'Letter',textSize:'Large'},backedUp:0};
  }
  // Use the same layout in print and in the preview. The browser draws its
  // own fonts, including non-Latin names, without shipping any font files.
  function payLink(pay, kind, doc) {
    const venmo = kind === 'Venmo', cash = kind === 'Cash App';
    if (!venmo && !cash && kind !== 'PayPal') return '';
    const prefix = venmo ? /^(?:https?:\/\/)?(?:www\.)?venmo\.com\/(?:u\/)?/i
      : cash ? /^(?:https?:\/\/)?(?:www\.)?cash\.app\//i
      : /^(?:https?:\/\/)?(?:www\.)?paypal\.me\//i;
    const handle = String((venmo ? pay.venmo : cash ? pay.cashapp : pay.paypal) || '').trim()
      .replace(prefix, '').replace(cash ? /^\$/ : /^@/, '').replace(/\/$/, '');
    if (!/^[a-z0-9_-]{1,80}$/i.test(handle)) return '';
    const url = 'https://' + (venmo ? 'venmo.com/' : cash ? 'cash.app/$' : 'paypal.me/') + handle;
    // Without a document, check the profile only. Never bill from a receipt or a void.
    if (!doc) return url;
    if (doc.type === 'Receipt' || doc.void || doc.receipt) return '';
    const due = totals(doc).due;
    if (due <= 0n) return '';
    const amount = (due / 100n) + '.' + String(due % 100n).padStart(2,'0');
    const note = encodeURIComponent(String(doc.number || '').replace(/[\uD800-\uDFFF]/gu,''));
    return venmo ? url + '?txn=pay&amount=' + amount + '&note=' + note : url + '/' + amount;
  }

  async function render(doc) {
    const b = doc.business, customer = doc.customer, pay = doc.pay;
    const receipt = doc.type === 'Receipt', estimate = doc.type === 'Estimate';
    const sums = totals(doc), amount = value => money(value, doc.currency);
    // The customer can read a different language from the one in the owner's app.
    const words = window.PaidWords?.[doc.lang || 'en'] || {};
    const tr = key => Object.hasOwn(words, key) ? words[key] : key;
    const typeName = tr(doc.type);
    const date = iso => doc.lang === 'es' && /^\d{4}-\d{2}-\d{2}$/.test(iso)
      ? esDate(iso) : dateLabel(iso);
    const paid = (receipt && doc.paidDate) || doc.receipt || (!estimate && !sums.due && sums.paid);
    const payments = doc.payments || [], attachments = doc.attachments || [];
    const photos = attachments.filter(a => a.type === 'photo');
    const files = attachments.filter(a => a.type === 'pdf');
    const [W, H] = doc.paper === 'A4' ? [595.28, 841.89] : [612, 792];
    const L = 43, R = W - L, width = R - L, bottom = H - 46;
    const ink = '#0B0B0F', grey = '#515154', muted = '#69696E', hair = '#D2D2D7';
    const accent = /^#[0-9a-f]{6}$/i.test(b.accent) ? b.accent : ink;
    const clean = value => String(value ?? '').trim();
    const font = (size, weight) => weight + ' ' + size + 'px SF,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif';
    const measure = document.createElement('canvas').getContext('2d');
    const sheets = [];
    let sheet, y;

    const images = new Map();
    const sources = [b.logo, doc.signature, ...photos.map(a => a.data), ...(b.art ? doc.items.map(item => item.picture) : [])];
    for (const src of new Set(sources)) {
      if (!src || (src !== 'sample-1.jpg' && !/^data:image\/(?:png|jpeg|webp);base64,/i.test(src))) continue;
      const img = new Image();
      await new Promise(resolve => {
        img.onload = () => { images.set(src, img); resolve(); };
        img.onerror = resolve;
        img.src = src;
      });
    }

    if (photos.some(a => !images.has(a.data))) throw new Error('attachment');

    function wrap(value, limit, size, weight = 400) {
      measure.font = font(size, weight);
      const fits = s => measure.measureText(s).width <= limit;
      const lines = [];
      for (const paragraph of clean(value).split(/\r?\n/)) {
        let line = '';
        for (const word of paragraph.trim().split(/\s+/)) {
          const next = line ? line + ' ' + word : word;
          if (fits(next)) { line = next; continue; }
          if (line) lines.push(line);
          line = '';
          if (fits(word)) { line = word; continue; }
          for (const ch of word) {
            if (line && !fits(line + ch)) { lines.push(line); line = ''; }
            line += ch;
          }
        }
        lines.push(line);
      }
      return lines;
    }
    // An item's numbers are drawn before its description; for the invisible words they wait until the description
    // is written (held), so a copied or read-aloud row says what it is first. The drawing order stays as it was.
    let holding = false, held = [];
    function text(value, x, top, size, weight = 400, color = ink, align = 'left', max = width) {
      const str = clean(value);
      if (!str) return;
      sheet.draw.push(ctx => {
        ctx.font = font(size, weight);
        ctx.textAlign = align;
        ctx.fillStyle = color;
        ctx.fillText(str, x, top + size * .82, max);
      });
      (holding ? held : sheet.words).push([str, x, top + size * .82, size, weight, align, max]);
    }
    function rule(top, x = L, end = R, color = hair, h = .7) {
      sheet.draw.push(ctx => { ctx.fillStyle = color; ctx.fillRect(x, top, end - x, h); });
    }
    function photo(src, x, top, w, h, align = 'left', attachment = false) {
      const im = images.get(src);
      if (!im) return;
      const s = Math.min(w / im.width, h / im.height);
      const dx = (w - im.width * s) * (align === 'right' ? 1 : align === 'center' ? .5 : 0);
      const box = [x + dx, top + (h - im.height * s) / 2, im.width * s, im.height * s];
      const draw = ctx => ctx.drawImage(im, ...box);
      sheet.draw.push(draw);
      if (attachment) sheet.attachment = {src, im, box, draw};
    }
    function page() {
      sheet = {draw: [], links: [], words: []};
      sheets.push(sheet);
      y = 42;
      if (sheets.length > 1) {
        text(b.name, L, y, 12, 600, ink, 'left', width * .55);
        text(typeName + '  ' + doc.number, R, y, 12, 600, ink, 'right', width * .4);
        rule(y + 25);
        y += 43;
      }
    }
    function reserve(height) {
      if (y + height > bottom) page();
    }

    // Identity, recipient and dates.
    page();
    const hasLogo = images.has(b.logo), nameX = L + (hasLogo ? 64 : 0);
    if (hasLogo) photo(b.logo, L, y, 53, 45);
    const partReceipt = receipt && doc.partial && !doc.void;
    const stamp = doc.void ? tr('VOID') : partReceipt ? tr('PARTIAL') : paid ? tr('PAID') : '';
    const titleWidth = stamp ? 111 : 190;
    text(typeName, R, y - 2, 28, 700, ink, 'right', titleWidth);
    text(doc.number, R, y + 34, 13, 600, accent, 'right', 190);
    if (stamp) {
      measure.font = font(28, 700);
      const span = Math.min(titleWidth, measure.measureText(typeName).width);
      const w = stamp.length > 5 ? 76 : 57;
      const x = Math.max(R - 190, R - span - 16 - w), top = y + 1;
      sheet.draw.push(ctx => {
        ctx.fillStyle = doc.void || partReceipt ? '#E8E8ED' : '#C8F031';
        ctx.beginPath();
        ctx.arc(x + 12, top + 12, 12, Math.PI / 2, Math.PI * 1.5);
        ctx.arc(x + w - 12, top + 12, 12, -Math.PI / 2, Math.PI / 2);
        ctx.closePath();
        ctx.fill();
      });
      text(stamp, x + w / 2, top + 5, 14, 700, ink, 'center', w - 11);
    }
    const infoTop = y;
    for (const line of wrap(b.name || tr('Your business'), R - 203 - nameX, 20, 700)) {
      reserve(26);
      text(line, nameX, y + 2, 20, 700);
      y += 25;
    }
    y += 5;
    for (const field of [b.address, b.email, b.phone, b.website, b.tax && tr('Tax number') + ' ' + b.tax]) {
      if (!clean(field)) continue;
      for (const line of wrap(field, R - 202 - nameX, 11)) {
        reserve(15);
        text(line, nameX, y, 11, 400, grey);
        y += 15;
      }
    }
    y = Math.max(y, infoTop + 50) + 20;
    reserve(104);
    rule(y, L, R, accent, 1.2);
    y += 20;
    const to = receipt ? 'Received from' : estimate ? 'Prepared for' : 'Bill to';
    const meta = [['Issued', doc.date ? date(doc.date) : '']];
    if (receipt) meta.push(['Paid on', doc.paidDate ? date(doc.paidDate) : ''], ['Paid by', [...new Set([...payments.map(p=>p.method),doc.method])].filter(Boolean).map(tr).join(' + ')]);
    else if (!doc.void) meta.push([estimate ? 'Valid until' : 'Due', doc.due ? date(doc.due) : (estimate ? '' : tr('On receipt'))]);
    if (doc.reference) meta.push([receipt ? 'Invoice' : 'Reference', doc.reference]);
    if (clean(doc.poNumber)) meta.push(['PO number', clean(doc.poNumber)]);
    let rowY = y;
    for (const [label, value] of meta) {
      text(tr(label), R - 203, rowY, 11, 500, muted, 'left', 80);
      text(value, R, rowY, 11, 600, ink, 'right', 117);
      rowY += 19;
    }
    const recipientSheet = sheet;
    text(tr(to), L, y, 11, 600, muted);
    y += 17;
    const contact = [customer.name || customer.company || tr('Customer'), customer.name && customer.company, customer.address, customer.email];
    contact.forEach((field, j) => {
      if (!clean(field)) return;
      const [size, weight] = j ? [11, 400] : [14, 600];
      for (const line of wrap(field, width - 222, size, weight)) {
        reserve(size + 5);
        text(line, L, y, size, weight, j ? grey : ink);
        y += size + 4;
      }
    });
    // The building or address the work was for, under the customer.
    if (clean(doc.jobSite)) {
      y += 8;
      reserve(17);
      text(tr('Job site'), L, y, 11, 600, muted);
      y += 17;
      for (const line of wrap(doc.jobSite, width - 222, 11)) {
        reserve(15);
        text(line, L, y, 11, 400, grey);
        y += 15;
      }
    }
    if (sheet === recipientSheet) y = Math.max(y, rowY);
    y += 25;

    // Keep short rows intact, repeat column labels and break long descriptions
    // only between lines. Charge a split row once.
    const qtyX = R - 196, unitX = R - 101;
    function itemHead() {
      text(tr('Description'), L, y, 11, 600, grey);
      text(tr('Qty'), qtyX, y, 11, 600, grey, 'right');
      text(tr('Price'), unitX, y, 11, 600, grey, 'right');
      text(tr('Amount'), R, y, 11, 600, grey, 'right');
      rule(y + 20, L, R, ink, 1);
      y += 21;
    }
    // Smaller text fits more lines on a page. Large is the original layout.
    const k = {Small: .8, Medium: .9}[doc.textSize] || 1, lh = 16 * k, pad = 21 * k;
    for (const [i, item] of doc.items.entries()) {
      const art = b.art && images.has(item.picture);
      const x = L + (art ? 60 : 0);
      const limit = qtyX - 55 - x;
      const description = receipt && doc.partial && i === 0 ? tr('Partial payment') : item.description;
      const lines = wrap(description || tr('Item'), limit, 12 * k, 500).map(s => ({s, detail: false}));
      if (b.art) {
        const detail = [item.medium, item.size, item.edition].filter(Boolean).join(' · ');
        if (detail) lines.push(...wrap(detail, limit, 10.5 * k).map(s => ({s, detail: true})));
      }
      if (sums.taxed && item.taxable === false && sums.taxes.some(Boolean))
        lines.push(...wrap(tr('No tax'), limit, 10.5 * k).map(s => ({s, detail: true})));
      const reduction = sums.lineDiscounts?.[i];
      if (reduction) {
        const rate = item.discountType === '%' ? ' (' + item.discount + '%)' : '';
        const label = tr('Discount') + rate + ' · −' + amount(reduction);
        lines.push(...wrap(label, limit, 10.5 * k).map(s => ({s, detail: true})));
      }
      let n = 0;
      while (n < lines.length) {
        const first = !n, min = first && art ? 52 : lh;
        const height = Math.max(min, (lines.length - n) * lh) + pad;
        const need = Math.min(height, bottom - 106);
        const heading = !i && first;
        const fresh = y + need + (heading ? 21 : 0) > bottom;
        if (fresh) page();
        if (fresh || heading) itemHead();
        const count = Math.min(lines.length - n, Math.max(1, Math.floor((bottom - y - pad) / lh)));
        const top = y + 10 * k;
        if (first) {
          if (art) photo(item.picture, L, top, 49, 52);
          holding = true;
          text(item.minutes?timeLabel(item.minutes):item.qty, qtyX, top + 1, 11.5 * k, 400, ink, 'right', 45);
          text(amount(sums.lines[i]), R, top + 1, 11.5 * k, 600, ink, 'right', 92);
          // An hours line says its price is per hour, so the customer sees the rate basis.
          text(unitMoney(item.price, doc.currency) + (item.minutes ? (doc.lang === 'es' ? '/h' : '/hr') : ''), unitX, top + 1, 11.5 * k, 400, ink, 'right', 84);
          holding = false;
        }
        for (let j = 0; j < count; j++) {
          const line = lines[n++];
          text(line.s, x, top + j * lh, line.detail ? 10.5 * k : 12 * k, line.detail ? 400 : 500, line.detail ? grey : ink);
        }
        if (held.length) { sheet.words.push(...held.sort((p, q) => p[1] - q[1])); held = []; }   // quantity, price, amount: left to right
        y += Math.max(min, count * lh) + pad;
        rule(y);
      }
    }

    const totalsX = R - 215;
    const amounts = [[tr('Subtotal'), amount(sums.subtotal)]];
    if (sums.discount) {
      const percent = doc.discountType === '%' ? ' (' + doc.discount + '%)' : '';
      amounts.push([tr('Discount') + percent, '−' + amount(sums.discount)]);
    }
    doc.taxes.forEach((t, i) => {
      if (clean(t.rate) && (Number(String(t.rate).replace(',', '.')) || sums.taxes[i])) {
        const label = clean(t.label) || 'Tax';
        const tax = label === 'Sales tax' || label === 'Tax' ? tr(label) : label;
        // When some lines are not taxed, say what the tax was worked out on.
        amounts.push([tax + ' (' + t.rate + '%' + (sums.taxed ? ' ' + tr('of') + ' ' + amount(sums.taxBase) : '') + ')', amount(sums.taxes[i])]);
      }
    });
    // Tax is worked out before shipping, so shipping comes after the tax lines, as on screen.
    if (sums.shipping) amounts.push([tr('Shipping'), amount(sums.shipping)]);
    if (sums.fee) amounts.push([tr('Late fee'), amount(sums.fee)]);
    const received = doc.void ? 0n : receipt ? (sums.credit ? sums.paid : sums.total) : (sums.paid || sums.deposit);
    if (!partReceipt && (received || receipt || doc.void)) amounts.push([tr('Total'), amount(sums.total)]);
    // A credit from an earlier invoice gets its own line, so the customer sees where it came from.
    const credit = !partReceipt && !doc.void && sums.credited;
    if (credit) amounts.push([tr('Credit from') + ' ' + doc.creditFrom, '−' + amount(sums.credited)]);
    const cash = received - (credit ? sums.credited : 0n);
    if (cash && !partReceipt) {
      const key = receipt ? 'Payment received' : payments.length ? 'Paid so far' : 'Deposit paid';
      amounts.push([tr(key), '−' + amount(cash)]);
    }
    if (sums.credit && !doc.void) amounts.push([tr('Amount due'), amount(0n)]);
    const finalLabel = doc.void ? 'Void' : partReceipt ? 'Payment received' : sums.credit ? 'Credit' : receipt ? 'Balance due' :
      estimate ? (received ? 'Balance' : 'Total') : received ? 'Balance due' : 'Amount due';
    const finalValue = amount(doc.void ? 0n : partReceipt ? received : sums.credit || (receipt ? 0n : sums.due));
    const valueRows = amounts.map(([k, v]) => ({label: wrap(k, 112, 11), value: v}));
    const sumHeight = valueRows.reduce((h, row) => h + 19 + 14 * (row.label.length - 1), 41);

    const methods = [];
    const payable = !doc.void && !paid && sums.due > 0n;
    const qrURL = payable && pay.qr && payLink(pay, pay.qr, doc);
    if (payable) {
      if (clean(pay.zelle)) methods.push(['Zelle', pay.zelle]);
      for (const kind of ['Venmo', 'PayPal', 'Cash App']) {
        const url = payLink(pay, kind, doc);
        const display = url && payLink(pay, kind).slice(8);
        if (url) methods.push([kind, display, url]);
      }
      if (clean(pay.bank)) methods.push([tr('Bank transfer'), pay.bank]);
      if (clean(pay.check)) methods.push([tr('Checks payable to'), pay.check]);
      if (pay.cash) methods.push([tr('Cash'), tr('Accepted')]);
      if (methods.length) methods.unshift([tr('Reference'), doc.number]);
    }

    // Short instructions sit alongside totals. Longer instructions use the
    // full width so that account details never run into a number or a QR.
    const side = width - 239;
    function payText(boxWidth) {
      const space = boxWidth - 30 - (qrURL ? 101 : 0);
      const separateLinks = methods.some(([label, value, link]) =>
        link && wrap(label + ' · ' + value, space, 11).length > 1);
      return methods.flatMap(([label, value, link]) => {
        const lines = wrap(label + ' · ' + clean(value), space, 11);
        if (link && separateLinks) {
          return [{line: label, heading: true}, {line: value, link}];
        }
        if (lines.length === 1) return [{line: lines[0], link}];
        return [{line: label, heading: true}, ...wrap(value, space, 11).map(line => ({line, link}))];
      });
    }
    const compact = payText(side);
    const stack = compact.length > 14 || methods.some(([, value, link]) => link && value.length > 32) ||
      (compact.length > 8 && y + sumHeight + 320 < bottom);
    const payWidth = stack ? width : side;
    const instructions = stack ? payText(width) : compact;
    const boxHeight = (count, qr) => Math.max(49 + count * 16, qr ? 122 : 0);
    const payHeight = instructions.length ? boxHeight(instructions.length, qrURL) : 0;
    y += 20;
    reserve(Math.min(Math.max(sumHeight, stack ? 0 : payHeight), bottom - 85));
    const sumSheet = sheet, startY = y;
    for (const row of valueRows) {
      reserve(Math.min(14 * row.label.length + 5, bottom - 85));
      text(row.value, R, y, 11.5, 500, ink, 'right', 96);
      for (const line of row.label) {
        reserve(14);
        text(line, totalsX, y, 11, 400, grey);
        y += 14;
      }
      y += 5;
    }
    reserve(41);
    rule(y + 3, totalsX, R, accent, 1.2);
    text(tr(finalLabel), totalsX, y + 15, 15, 700, ink, 'left', 100);
    text(finalValue, R, y + 15, 16, 700, ink, 'right', 109);
    y += 36;
    const sumEnd = y;
    if (instructions.length) {
      const inline = !stack && sheet === sumSheet;
      y = inline ? startY : y + 18;
      let pos = 0;
      while (pos < instructions.length) {
        const qr = !pos && qrURL;
        const remaining = boxHeight(instructions.length - pos, qr);
        if (remaining <= bottom - 85 || y + 180 > bottom) reserve(remaining);
        const count = Math.min(instructions.length - pos, Math.floor((bottom - y - 49) / 16));
        const h = boxHeight(count, qr);
        const top = y;
        sheet.draw.push(ctx => {
          ctx.fillStyle = '#F5F5F7';
          ctx.beginPath();
          if (ctx.roundRect) ctx.roundRect(L, top, payWidth, h, 8);
          else ctx.rect(L, top, payWidth, h);
          ctx.fill();
        });
        text(tr('How to pay'), L + 15, top + 14, 12.5, 600);
        for (let k = 0; k < count; k++) {
          const {line, link, heading} = instructions[pos++];
          const lineTop = top + 36 + k * 16;
          text(line, L + 15, lineTop, 11, heading ? 600 : 400, grey, 'left', payWidth - 30 - (qr ? 101 : 0));
          if (link) {
            measure.font = font(11, 400);
            const span = Math.min(measure.measureText(line).width, payWidth - 30 - (qr ? 101 : 0));
            rule(lineTop + 12.5, L + 15, L + 15 + span, muted, .5);
            sheet.links.push([L + 15, lineTop - 1, payWidth - 30 - (qr ? 101 : 0), 15, link]);
          }
        }
        if (qr) {
          const code = window.qrcode(0, qr.length <= 32 ? 'Q' : 'M');
          code.addData(qr, 'Byte');
          code.make();
          const x = L + payWidth - 97, t = top + (h - 98) / 2, size = 82;
          const modules = code.getModuleCount();
          sheet.draw.push(ctx => {
            ctx.fillStyle = '#fff';
            ctx.fillRect(x, t, size, size);
            ctx.fillStyle = '#000';
            const step = size / (modules + 8);
            for (let r = 0; r < modules; r++) {
              for (let c = 0; c < modules; c++) {
                if (code.isDark(r, c)) ctx.fillRect(x + (c + 4) * step, t + (r + 4) * step, step + .15, step + .15);
              }
            }
          });
          text(tr('Scan for') + ' ' + pay.qr, x + size / 2, t + size + 6, 9.5, 500, grey, 'center', size + 10);
          sheet.links.push([x, t, size, size + 15, qr]);
        }
        y += h + 10;
      }
      y -= 10;
      if (inline && sheet === sumSheet) y = Math.max(y, sumEnd);
    }

    // A payment appears once in the balance. List its details separately, even
    // on a long invoice where the payment log continues on the next sheet.
    if (payments.length && !doc.partial) {
      const entries = payments.map(p => [date(p.date), tr(p.method), p.receipt, units(p.amount)]);
      if (sums.deposit) entries.unshift([date(doc.date), tr('Deposit paid'), '', sums.deposit]);
      if (sums.credited) entries.unshift(['', tr('Credit from') + ' ' + doc.creditFrom, '', sums.credited]);
      y += 20;
      for (const [i, entry] of entries.entries()) {
        if (!i || y + 18 > bottom) {
          reserve(48);
          if (y > 85) rule(y);
          y += 8;
          text(tr('Payments'), L, y, 11.5, 600);
          y += 20;
        }
        const [when, method, number, cents] = entry;
        text(when, L, y, 11, 400, grey, 'left', 93);
        text(method, L + 104, y, 11, 400, grey, 'left', 135);
        text(number || '', L + 253, y, 11, 400, grey, 'left', width - 362);
        text(amount(cents), R, y, 11, 600, ink, 'right', 100);
        y += 18;
      }
    }

    const signed = images.has(doc.signature);
    const note = clean(doc.notes) ? wrap(doc.notes, width - (signed ? 170 : 0), 11) : [];
    if (signed || note.length) {
      y += 24;
      let pos = 0;
      do {
        const showSignature = signed && pos === 0;
        reserve(Math.min(Math.max(showSignature ? 88 : 0, 45 + (note.length - pos) * 15), bottom - 85));
        if (y > 85) rule(y);
        y += 17;
        const top = y;
        if (showSignature) {
          photo(doc.signature, R - 145, top, 145, 42, 'right');
          text(tr('Signature'), R, top + 51, 10, 500, muted, 'right');
        }
        if (note.length) {
          text(tr(pos ? 'Notes and terms, continued' : 'Notes and terms'), L, y, 12, 600);
          y += 20;
          while (pos < note.length && y + 15 <= bottom) {
            text(note[pos++], L, y, 11, 400, grey);
            y += 15;
          }
        }
        if (showSignature) y = Math.max(y, top + 65);
      } while (pos < note.length);
    }

    // Each picture gets its own page. External PDFs travel separately.
    const fileLines = files.map(file => wrap(tr('Attached') + ': ' + file.name, width, 11));
    const fileHeight = fileLines.reduce((h, list) => h + list.length * 15 + 5, 20);
    for (const [i, a] of photos.entries()) {
      page();
      const caption = clean(a.caption) || tr('Photo') + ' ' + (i + 1);
      const lines = wrap(caption, width, 13, 600);
      const space = (i === photos.length - 1 && files.length && fileHeight <= 120) ? fileHeight : 0;
      const height = Math.max(120, bottom - y - 18 - lines.length * 17 - space);
      photo(a.data, L, y, width, height, 'center', true);
      y += height + 14;
      for (const line of lines) {
        reserve(17);
        text(line, L, y, 13, 600);
        y += 17;
      }
    }
    if (files.length) {
      y += 18;
      reserve(Math.min(fileHeight - 18, bottom - 85));
      for (const lines of fileLines) {
        reserve(Math.min(lines.length * 15, bottom - 85));
        for (const line of lines) {
          reserve(15);
          text(line, L, y, 11, 500, grey);
          y += 15;
        }
        y += 5;
      }
    }

    if (sheets.length > 1) sheets.forEach((entry, i) => {
      sheet = entry;
      text(doc.number, L, H - 30, 9.5, 500, muted, 'left', width / 2);
      text((i + 1) + ' ' + tr('of') + ' ' + sheets.length, R, H - 30, 9.5, 500, muted, 'right');
    });

    function paint(entry, scale, omit) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(W * scale);
      canvas.height = Math.round(H * scale);
      const ctx = canvas.getContext('2d', {alpha: false});
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.scale(canvas.width / W, canvas.height / H);
      for (const draw of entry.draw) if (draw !== omit) draw(ctx);
      return canvas;
    }
    const previewScale = Math.min(2, Math.sqrt(14000000 / (sheets.length * W * H)));
    const pages = sheets.map(entry => paint(entry, previewScale));
    // Keep ordinary receipt photos at their full saved resolution. Flattening
    // them into a second page-sized JPEG both blurs and inflates small type.
    function receiptImage({src, im}, budget) {
      if (src.startsWith('data:image/jpeg;base64,') && src.length * .75 <= budget) return src;
      const canvas = document.createElement('canvas');
      const scale = Math.min(1, 2000 / Math.max(im.width, im.height));
      canvas.width = Math.max(1, Math.round(im.width * scale));
      canvas.height = Math.max(1, Math.round(im.height * scale));
      const ctx = canvas.getContext('2d', {alpha:false});
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(im, 0, 0, canvas.width, canvas.height);
      let result = canvas.toDataURL('image/jpeg', .82);
      if (result.length * .75 > budget) result = canvas.toDataURL('image/jpeg', .76);
      canvas.width = canvas.height = 0;
      return src.startsWith('data:image/jpeg;base64,') && src.length < result.length ? src : result;
    }
    function pdf() {
      const imageBudget = Math.min(550000, 6500000 / Math.max(1, photos.length));
      const file = new window.jspdf.jsPDF({unit: 'pt', format: [W, H], compress: true, putOnlyUsedFonts: true});
      file.setProperties({title: typeName + ' ' + doc.number});
      sheets.forEach((entry, i) => {
        if (i) file.addPage([W, H]);
        const photo = entry.attachment;
        const canvas = paint(entry, 3, photo?.draw);
        file.addImage(canvas.toDataURL('image/jpeg', .96), 'JPEG', 0, 0, W, H, 'page' + i);
        canvas.width = canvas.height = 0;
        if (photo) file.addImage(receiptImage(photo, imageBudget), 'JPEG', ...photo.box, 'attachment' + i);
        for (const [x, top, w, h, url] of entry.links) file.link(x, top, w, h, {url});
        hiddenText(file, entry.words, measure, font);
      });
      return file;
    }
    return {pages, pdf};
  }

  // Statements and change orders use a single reusable canvas, even for
  // multi-page records. Only the business logo and the approval signature
  // are read here. Job costs, private notes and attachment images stay out.
  async function customerPaper(d, title, id, when, signature) {
    const b = d.business, c = d.customer, es = d.lang === 'es';
    const t = (en, spanish) => es ? spanish : en;
    const words = window.PaidWords?.[d.lang] || {};
    const tr = s => Object.hasOwn(words, s) ? words[s] : s;
    const clean = s => String(s ?? '').trim();
    const date = s => es && /^\d{4}-\d{2}-\d{2}$/.test(s)
      ? esDate(s) : dateLabel(s);
    const [w,h] = d.paper === 'A4' ? [595.28,841.89] : [612,792];
    const left = 43, right = w - left, width = right - left, bottom = h - 46;
    const ink = '#0B0B0F', gray = '#515154', muted = '#69696E';
    const accent = /^#[0-9a-f]{6}$/i.test(b.accent) ? b.accent : ink;
    const file = new window.jspdf.jsPDF({unit:'pt',format:[w,h],compress:true,putOnlyUsedFonts:true});
    file.setProperties({title:[title,id].filter(Boolean).join(' ')});
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(w*3);
    canvas.height = Math.round(h*3);
    const ctx = canvas.getContext('2d',{alpha:false});
    ctx.scale(canvas.width/w,canvas.height/h);
    let y = 42, n = 0;
    function font(size, weight) {
      ctx.font = weight + ' ' + size + 'px SF,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif';
    }
    let layer = [];   // this page's lines, for the invisible words (hiddenText)
    function text(value, x, top, size = 11, weight = 400, color = ink, limit = width, end = false) {
      font(size,weight);
      ctx.fillStyle = color;
      ctx.textAlign = end ? 'right' : 'left';
      ctx.fillText(clean(value),x,top + size*.82,limit);
      if (clean(value)) layer.push([clean(value), x, top + size*.82, size, weight, end ? 'right' : 'left', limit]);
    }
    function wrap(value, max = width, size = 11, weight = 400) {
      font(size,weight);
      const fits = s => ctx.measureText(s).width <= max;
      const lines = [];
      for (const para of clean(value).split(/\r\n?|\n/)) {
        let line = '';
        for (const word of para.trim().split(/\s+/)) {
          const next = line ? line + ' ' + word : word;
          if (fits(next)) { line = next; continue; }
          if (line) lines.push(line);
          if (fits(word)) { line = word; continue; }
          line = '';
          for (const ch of word) {
            if (line && !fits(line + ch)) { lines.push(line); line = ''; }
            line += ch;
          }
        }
        lines.push(line);
      }
      return lines;
    }
    function rule(top, color = '#D2D2D7', thickness = .7) {
      ctx.fillStyle = color;
      ctx.fillRect(left,top,width,thickness);
    }
    async function image(src) {
      if (!/^data:image\/(?:png|jpeg|webp);base64,[\da-z+/]+=*$/i.test(src)) throw Error('image');
      const img = new Image();
      img.src = src;
      await img.decode();
      return img;
    }
    function photo(img, x, top, W, H) {
      const scale = Math.min(W/img.width,H/img.height);
      ctx.drawImage(img,x,top + (H-img.height*scale)/2,img.width*scale,img.height*scale);
    }
    function flush() {
      text([title,id].filter(Boolean).join('  '),left,h-30,9.5,500,muted,width-85);
      text(t('Page ','Página ') + n,right,h-30,9.5,500,muted,75,true);
      file.addImage(canvas.toDataURL('image/jpeg',.91),'JPEG',0,0,w,h,'sheet'+n);
      hiddenText(file, layer, ctx, (size, weight) => weight + ' ' + size + 'px SF,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif');
      layer = [];
    }
    function page() {
      if (n) { flush(); file.addPage([w,h]); }
      n++;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0,0,w,h);
      if (n>1) {
        text(b.name,left,42,12,600,ink,width*.51);
        text([title,id || date(when)].join('  '),right,42,12,600,ink,width*.46,true);
        rule(67);
        y = 85;
      }
    }
    function reserve(height) {
      if (y + height > bottom) page();
    }
    function done() {
      flush();
      canvas.width = canvas.height = 0;
      return file.output('blob');
    }
    function lines(value,x,limit,size,weight,color,leading) {
      for (const s of wrap(value,limit,size,weight)) {
        reserve(leading);
        text(s,x,y,size,weight,color,limit);
        y += leading;
      }
    }
    const sign = signature ? await image(signature) : null;
    page();
    const nameX = left + (b.logo ? 64 : 0), span = right - 222 - nameX;
    if (b.logo) photo(await image(b.logo),left,y,53,45);
    text(title,right,y-2,es ? 24 : 27,700,ink,210,true);
    text(id || date(when),right,y+34,13,600,accent,210,true);
    lines(b.name || tr('Your business'),nameX,span,20,700,ink,25);
    y += 5;
    for (const s of [b.address,b.email,b.phone,b.website,b.tax && tr('Tax number') + ' ' + b.tax]) {
      if (clean(s)) lines(s,nameX,span,11,400,gray,15);
    }
    y = Math.max(y,92) + 20;
    reserve(108);
    rule(y,accent,1.2);
    y += 20;
    const top = y, pageNo = n;
    text(tr('Customer'),left,y,11,600,muted);
    const meta = id ? [[tr(d.type),d.number],[t('Signed','Firmado'),date(when)]] : [];
    meta.push([t('Currency','Moneda'),d.currency]);
    meta.forEach(([label,value],i) => {
      text(label,right-196,y+i*19,11,500,muted,85);
      text(value,right,y+i*19,11,600,ink,107,true);
    });
    y += 17;
    lines(c.name || c.company,left,width-215,14,600,ink,18);
    for (const s of [c.name && c.company,c.address,c.email]) {
      if (clean(s)) lines(s,left,width-215,11,400,gray,15);
    }
    if (n===pageNo) y = Math.max(y,top + meta.length*19);
    y += 25;
    return {left,right,width,bottom,ink,gray,muted,accent,t,tr,date,text,wrap,rule,lines,photo,sign,reserve,page,done,
      get y(){return y;},set y(v){y=v;}};
  }

  async function statementPDF(docs, date = today()) {
    const rows = docs.filter(d => !d.void && status(d)!=='Draft' && (d.type === 'Invoice' ||
      (d.type === 'Receipt' && !d.reference && d.paidDate)));
    const d = rows[0];
    if (!d || rows.some(row => row.currency !== d.currency)) throw Error('statement');
    const paper = await customerPaper(d,d.lang==='es'?'Estado de cuenta':'Statement','',date);
    const {left:L,right:R,width,bottom,ink,gray,muted,accent,t,tr,text,wrap,rule} = paper;
    const fmt = n => money(n,d.currency);
    const cols = [L,L+92,L+168,R-170,R-85,R];
    function row(values,header = false) {
      values.forEach((v,i) => text(v,cols[i],paper.y,header?10.5:11,header||i===0||i===5?600:400,
        header?gray:ink,[85,70,70,79,79,79][i],i>2));
    }
    function heading() {
      row([t('Document','Documento'),tr('Issued'),tr('Due'),t('Charged','Cargos'),t('Paid','Pagado'),tr('Balance')],true);
      paper.y += 20;
      rule(paper.y,ink,1);
      paper.y += 11;
    }
    let charged = 0n, paid = 0n, due = 0n, credits = 0n;
    const seen = new Set();
    // Credit moved to a later invoice counts there, not on the invoice it came from.
    const moved = bill => rows.filter(r => r.type==='Invoice' && r.creditFrom===bill.number);
    for (const bill of rows) {
      if (seen.has(bill.number)) continue;
      seen.add(bill.number);
      const sale = bill.type==='Receipt', s = totals(bill);
      const gone = sale ? [] : moved(bill), used = gone.reduce((n,r) => n + units(r.creditAmount), 0n);
      const received = sale ? s.total : s.paid - used;
      const debt = sale ? 0n : s.due, credit = sale || s.credit < used ? 0n : s.credit - used;
      charged += s.total;
      paid += received;
      due += debt;
      credits += credit;
      const detail = [];
      function payment(when,method,value) {
        const summary = [paper.date(when),tr(method),fmt(value)].filter(Boolean).join('  ·  ');
        detail.push(...wrap(summary,width-20,10.5));
      }
      if (sale) payment(bill.paidDate,bill.method,s.total);
      else {
        // A deposit has no separate payment date. Never substitute the issue date.
        if (s.deposit) payment('','Deposit paid',s.deposit);
        if (s.credited) payment('',tr('Credit from')+' '+bill.creditFrom,s.credited);
        for (const p of bill.payments || []) payment(p.date,p.method,units(p.amount));
        for (const r of gone) payment('',tr('Credit used on')+' '+r.number,-units(r.creditAmount));
      }
      const need = 36 + (credit?15:0) + Math.min(6,detail.length)*15;
      if (seen.size===1 || paper.y + need > bottom) {
        paper.reserve(31+need);
        heading();
      }
      row([bill.number,paper.date(bill.date),sale?'':paper.date(bill.due)||tr('On receipt'),
        fmt(s.total),fmt(received),fmt(credit||debt)]);
      paper.y += 17;
      if (credit) {
        text(tr('Credit'),R,paper.y,10.5,600,accent,155,true);
        paper.y += 15;
      }
      for (const line of detail) {
        if (paper.y+25 > bottom) {
          paper.page();
          text(tr('Payments') + '  ·  ' + bill.number,L,paper.y,11,600,gray);
          paper.y += 19;
        }
        text(line,L+12,paper.y,10.5,400,gray,width-14);
        paper.y += 15;
      }
      paper.y += 6;
      rule(paper.y);
      paper.y += 12;
    }
    const summary = [[t('Total charged','Cargos totales'),charged],[t('Total paid','Total pagado'),paid]];
    if (credits) summary.push([t('Open invoices','Facturas pendientes'),due],[tr('Credit'),credits]);
    paper.reserve(summary.length*19+54);
    paper.y += 5;
    for (const [label,value] of summary) {
      text(label,R-260,paper.y,11,400,gray,130);
      text(fmt(value),R,paper.y,11.5,500,ink,124,true);
      paper.y += 19;
    }
    rule(paper.y+3,accent,1.2);
    const label = credits > due ? t('Net credit','Saldo neto a favor') :
      credits ? t('Net balance','Saldo neto') : tr('Balance due');
    text(label,R-260,paper.y+16,14,700,ink,134);
    text(fmt(credits>due ? credits-due : due-credits),R,paper.y+16,15,700,ink,120,true);
    return paper.done();
  }

  async function approvalPDF(doc, change) {
    const {id,description,signer,signature,date} = change;
    const values = [change.before,change.amount,change.after];
    if (![id,description,signer,signature,date].every(x => String(x??'').trim()) ||
        values.some(v => !String(v??'').trim() || decimal(v)===null)) throw Error('approval');
    const [before,extra,after] = values.map(v=>units(v));
    if (before+extra !== after) throw Error('approval');
    const paper = await customerPaper(doc,doc.lang==='es'?'Orden de cambio':'Change order',id,date,signature);
    const {left:L,right:R,width,ink,gray,accent,t,tr,text,wrap,lines,rule} = paper;
    paper.reserve(76);
    text(t('Additional work','Trabajo adicional'),L,paper.y,14,600);
    paper.y += 23;
    lines(description,L,width,12,400,ink,17);
    const consent = t('I approve the additional work described above and the new total for this job.',
      'Apruebo el trabajo adicional descrito arriba y el nuevo total de este trabajo.');
    const signedLines = wrap(consent,width,12,500);
    const block = 235 + 17*signedLines.length + 15*wrap(signer,width-150,11,600).length;
    paper.y += 22;
    // Keep the approval sentence, amounts and signature together.
    paper.reserve(Math.min(block,paper.bottom-85));
    rule(paper.y,accent,1.2);
    paper.y += 15;
    const valuesToPrint = [
      [t('Previously agreed total','Total acordado anteriormente'),before],
      [t('Additional work','Trabajo adicional'),extra],
      [t('New job total','Nuevo total del trabajo'),after]
    ];
    valuesToPrint.forEach(([label,value],i) => {
      const size = i===2?15:12, weight = i===2?700:400;
      text(label,L,paper.y,size,weight,ink,width*.6);
      text(money(value,doc.currency),R,paper.y,size,weight,ink,width*.37,true);
      paper.y += i===2?25:21;
    });
    text(t('These amounts include any applicable tax. This is not a bill.',
      'Los montos incluyen los impuestos aplicables. Este documento no es una factura.'),L,paper.y,11,500,gray);
    paper.y += 32;
    for (const line of signedLines) {
      text(line,L,paper.y,12,500);
      paper.y += 17;
    }
    paper.y += 11;
    paper.photo(paper.sign,L,paper.y,180,52);
    paper.y += 59;
    rule(paper.y);
    paper.y += 9;
    text(tr('Signature'),L,paper.y,10.5,500,gray);
    text(t('Signed','Firmado'),R,paper.y,10.5,500,gray,125,true);
    paper.y += 16;
    text(paper.date(date),R,paper.y,11,600,ink,125,true);
    lines(signer,L,width-150,11,600,ink,15);
    return paper.done();
  }

  window.PaidEngine = {statementPDF,approvalPDF,render,currencies,accents,types,methods,decimal,price,priceUnits,unitMoney,money,units,totals,lineGross,hourQuantity,timeLabel,payLink,today,later,dateLabel,esDate,status,number,fresh,item,initial};
})();
