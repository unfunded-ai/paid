/* Paid · local accountant and QuickBooks Online exports. No account access. */
(function(){
  'use strict';
  const E = window.PaidEngine;
  const inYear = (date,year) => String(date).slice(0,4) === String(year);
  const usDate = iso => iso ? [iso.slice(5,7),iso.slice(8,10),iso.slice(0,4)].join('/') : '';
  const customerName = d => d.customer.name.trim() || d.customer.company.trim();
  const cents = n => n === undefined ? '' : n < 0n ? '-'+cents(-n) : (n/100n)+'.'+String(n%100n).padStart(2,'0');
  const total = values => values.reduce((sum,n)=>sum+n,0n);
  // Round half away from zero, as the engine does for charges and credits.
  const round = (a,b) => a < 0n ? -((-a + b/2n) / b) : (a + b/2n) / b;

  function cell(value){
    // Keep every line item on a single row. Neutralize spreadsheet formulas in user text.
    let s=String(value??'').replace(/[\u0000-\u001f\u007f]+/g,' ').trim();
    // A plain number below zero, like -770.76, stays a number.
    if(/^[=+\-@＝＋－＠]/.test(s) && !/^-\d+(\.\d+)?$/.test(s)) s="'"+s;
    return /[",]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s;
  }
  function csv(header,rows){
    return [header,...rows].map(row=>row.map(cell).join(',')).join('\r\n')+'\r\n';
  }

  // A receipt linked to an invoice is proof of a payment, not a second sale.
  // A deposit has no separate payment date, so use the invoice date.
  function income(docs){
    const events=[];
    for(const d of docs){
      if(d.void || d.type==='Estimate' || (d.type==='Receipt' && d.reference)) continue;
      const add=(date,amount,method,receipt='')=>{
        if(amount>0n && date) events.push({date,currency:d.currency,amount,customer:d.customer,
          number:d.number,method,receipt});
      };
      if(d.type==='Receipt' && d.paidDate){
        add(d.paidDate||d.date,E.totals(d).total,d.method,d.number);
      }else if(d.type==='Invoice'){
        add(d.date,E.units(d.deposit),'Deposit');
        // A credit carried over from another invoice is not a payment line, so it is never counted twice.
        for(const p of d.payments||[]) add(p.date,E.units(p.amount),p.method,p.receipt);
      }
    }
    return events;
  }

  function accountant(docs,year){
    const header=['Number','Date','Customer','Subtotal','Tax','Total','Paid','Method','Status',
      'Type','Currency','Reference','Discount','Shipping','Late fee','Balance','Document amount','Job site','PO number'];
    const rows=[];
    for(const d of docs){
      if(d.type==='Estimate') continue;
      const direct=d.type==='Receipt' && !d.reference;
      const date=direct ? d.paidDate||d.date : d.date;
      if(!inYear(date,year)) continue;
      const status=d.void?'Void':E.status(d), t=E.totals(d);
      // Sum Total for issued sales, Paid for actual receipts of money. Linked
      // receipts, voids and drafts retain their face value separately for reference.
      const sale=!d.void && status!=='Draft' && (direct || d.type==='Invoice');
      const value=n=>sale?cents(n):'';
      rows.push([d.number,usDate(date),customerName(d),value(t.subtotal),value(total(t.taxes)),value(t.total),
        direct&&sale?cents(t.total):'',d.method,status,d.type,d.currency,d.reference,
        value(t.discount),value(t.shipping),value(t.fee||0n),value(status==='Paid'?0n:t.due),cents(t.total),d.jobSite||'',d.poNumber||'']);
    }
    // Payments can fall in a different year from the invoice. A direct cash
    // sale already carries its amount in the Paid column on the receipt row.
    for(const p of income(docs)){
      if(!inYear(p.date,year) || p.number===p.receipt) continue;
      rows.push([p.number,usDate(p.date),customerName(p),'','','',cents(p.amount),p.method,'Paid',
        'Payment',p.currency,p.receipt,'','','','','','','']);
    }
    if(!rows.length) return [];
    return [{name:'Paid for my accountant '+year+'.csv',text:'\uFEFF'+csv(header,rows)}];
  }

  // Allocate in whole cents. The cumulative rounded allocation finishes at
  // exactly the document discount, including when three lines share one cent.
  // Only charges share the discount. A credit line stays exactly as written.
  function discounted(lines,discount){
    const sum=total(lines.filter(line=>line>0n));
    if(!discount || !sum) return lines;
    let seen=0n, allocated=0n;
    return lines.map(line=>{
      if(line<=0n) return line;
      seen+=line;
      const target=(seen*discount+sum/2n)/sum;
      const net=line-(target-allocated);
      allocated=target;
      return net;
    });
  }
  function rateFor(amount,qty){
    if(amount<0n) return '-'+rateFor(-amount,qty);
    // Quantity has up to four decimal places. Carry seven places in the
    // discounted unit rate and keep the charge itself exact to a cent.
    const rate=(amount*1000000000n+qty/2n)/qty;
    return (rate/10000000n)+'.'+String(rate%10000000n).padStart(7,'0').replace(/(\d{2,}?)0+$/,'$1');
  }
  // Prices show at least two decimals, as before: 340.00, 0.1909.
  const twoPlaces = v => { const [w,f='']=v.split('.'); return w+'.'+f.padEnd(2,'0'); };
  function invoiceRows(d,product){
    const t=E.totals(d), net=discounted(t.lines,t.discount);
    const fields=[d.number,customerName(d),usDate(d.date),usDate(d.due)];
    const row=(text,qty,rate,amount)=>[...fields,product,text,qty,rate,cents(amount),'N',''];
    const rows=net.map((amount,i)=>{
      const item=d.items[i], qty=E.units(item.qty,4);
      // The price in ten-thousandths, so 0.1909 per square foot keeps its four decimals.
      const list=E.priceUnits(item.price), rateText=twoPlaces(E.price(item.price)||'0');
      // For timed work, preserve the agreed hourly rate. Don't turn a
      // rounded quantity back into a different price for the customer.
      if(item.minutes && amount===E.lineGross(item)){
        const scale=100000000n;
        const hours=(BigInt(item.minutes)*scale+30n)/60n;
        if(round(list*hours,scale*100n)===amount){
          const value=(hours/scale)+'.'+String(hours%scale).padStart(8,'0');
          return row(item.description,value.replace(/\.?0+$/,''),rateText,amount);
        }
        // Retain the exact charge and state the rate if decimal hours cannot express it.
        return row(item.description+' ('+E.timeLabel(item.minutes)+' @ '+rateText+'/hr)','1',cents(amount),amount);
      }
      const rate=round(list*qty,1000000n)===amount ? rateText : qty?rateFor(amount,qty):'0.00';
      return row(item.description,E.decimal(item.qty,4),rate,amount);
    });
    const extra=(label,amount)=>{ if(amount) rows.push(row(label,'1',cents(amount),amount)); };
    extra('Shipping',t.shipping);
    // QuickBooks Online US disallows this import with sales tax turned on.
    // Record each tax as an explicit charge. Do not ask for tax a second time.
    t.taxes.forEach((amount,i)=>{
      const tax=d.taxes[i];
      extra((tax.label||'Tax')+' ('+E.decimal(tax.rate,4)+'%)',amount);
    });
    extra('Late fee',t.fee);
    return rows;
  }

  function quickbooks(docs,year,product='Services'){
    const header=['Invoice number','Customer','Invoice date','Due date','Item (product/service)',
      'Item description','Item quantity','Item rate','Item amount','Taxable (Y/N)','Tax rate'];
    const batches=[], byCurrency=new Map();
    for(const d of docs){
      if(d.type!=='Invoice'||d.void||!inYear(d.date,year)||E.status(d)==='Draft') continue;
      const rows=invoiceRows(d,product.trim()||'Services');
      // Never split one invoice across imports or silently discard lines.
      if(rows.length>1000) throw Object.assign(new RangeError(),{number:d.number});
      let batch=byCurrency.get(d.currency);
      if(!batch || batch.count===100 || batch.rows.length+rows.length>1000){
        batch={currency:d.currency,count:0,rows:[]};
        byCurrency.set(d.currency,batch);
        batches.push(batch);
      }
      batch.rows.push(...rows);
      batch.count++;
    }
    return batches.map(({rows,currency},i)=>{
      const code=currency==='USD'?'':' '+currency;
      const part=batches.length>1?' '+(i+1)+' of '+batches.length:'';
      return {name:'Paid for QuickBooks'+code+part+'.csv',text:csv(header,rows)};
    });
  }
  // Money out and Miles for the same year, as their own spreadsheets.
  function spending(rows,costs,year){
    const header=['Date','What','Category','Amount','Currency','Job'];
    const list=[...rows.map(x=>[x.date,x.description,x.category,x.amount,x.currency,'']),
      ...costs.map(c=>[c.date,c.description,'Job costs',c.amount,c.currency,c.source])]
      .filter(r=>inYear(r[0],year)).sort((a,b)=>a[0].localeCompare(b[0])).map(r=>[usDate(r[0]),...r.slice(1)]);
    return list.length?[{name:'Paid money out '+year+'.csv',text:'\uFEFF'+csv(header,list)}]:[];
  }
  function trips(rows,year,value){
    const header=['Date','From','To','Why','Miles','Round trip','Total miles','Value'];
    const list=rows.filter(t=>inYear(t.date,year)).sort((a,b)=>a.date.localeCompare(b.date)).map(t=>{
      const tenths=E.units(t.miles,1)*(t.round?2n:1n);
      return [usDate(t.date),t.from,t.to,t.purpose,t.miles,t.round?'Yes':'No',(tenths/10n)+'.'+(tenths%10n),cents(value(t))];
    });
    return list.length?[{name:'Paid miles '+year+'.csv',text:'\uFEFF'+csv(header,list)}]:[];
  }
  window.PaidExports={accountant,quickbooks,income,spending,trips};
})();
