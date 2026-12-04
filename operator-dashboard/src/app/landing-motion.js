/* Olink landing motion — imperative DOM work, kept out of the typed component.
   initLanding() returns a disposer so every timer, frame and listener it
   starts is torn down when the component unmounts. */
export function initLanding() {
  const _t = [], _r = [], _l = []
  let stopped = false
  // shadow the globals so the code below registers everything for cleanup
  const setInterval = (fn, ms) => { const id = window.setInterval(fn, ms); _t.push(id); return id }
  const setTimeout  = (fn, ms) => { const id = window.setTimeout(fn, ms); _t.push(id); return id }
  const requestAnimationFrame = fn => {
    if (stopped) return 0
    const id = window.requestAnimationFrame(fn); _r.push(id); return id
  }
  const addEventListener = (type, fn, opts) => {
    window.addEventListener(type, fn, opts); _l.push([type, fn, opts])
  }

  "use strict";
  var reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
  var $=function(s,r){return (r||document).querySelector(s)};
  var $$=function(s,r){return [].slice.call((r||document).querySelectorAll(s))};
  
  /* hero clip: plays on phones too, gated on the connection rather than width.
     The poster still stays put if the fetch is slow or autoplay is refused. */
  (function(){
    var v=document.querySelector('.hero-vid');
    if(!v) return;
    v.muted=true;   /* React does not emit the muted attribute on SSR output */
    var c=navigator.connection;
    if(c&&(c.saveData||/^(slow-)?2g$/.test(c.effectiveType||''))) return;
    v.addEventListener('loadeddata',function(){v.classList.add('on')},{once:true});
    v.src=v.getAttribute('data-src');
    var pr=v.play(); if(pr&&pr.catch) pr.catch(function(){});
  })();
  
  /* headline split — rise + fade. No clipping, no line-height under 1.06. */
  $$('[data-split]').forEach(function(h){
    var words=h.textContent.trim().split(/\s+/); h.textContent=''; var n=0;
    words.forEach(function(w,wi){
      var wrap=document.createElement('span');
      wrap.style.display='inline-block'; wrap.style.whiteSpace='nowrap';
      w.split('').forEach(function(c){
        var s=document.createElement('span'); s.className='ch'; s.textContent=c;
        if(!reduce){
          s.style.transform='translateY(.26em)'; s.style.opacity=0;
          s.style.transition='transform .82s cubic-bezier(.22,1,.36,1) '+(n*13)+'ms, opacity .64s ease '+(n*13)+'ms';
        }
        wrap.appendChild(s); n++;
      });
      h.appendChild(wrap);
      if(wi<words.length-1) h.appendChild(document.createTextNode(' '));
    });
    requestAnimationFrame(function(){requestAnimationFrame(function(){
      $$('.ch',h).forEach(function(s){s.style.transform='none';s.style.opacity=1});
    })});
  });
  
  var io=new IntersectionObserver(function(es){
    es.forEach(function(e){if(e.isIntersecting){e.target.classList.add('in');io.unobserve(e.target)}});
  },{threshold:.12,rootMargin:'0px 0px -70px 0px'});
  $$('.rv').forEach(function(el){io.observe(el)});
  
  function countUp(el){
    var to=parseFloat(el.dataset.to),pre=el.dataset.pre||'',suf=el.dataset.suf||'';
    if(reduce){el.innerHTML=pre+to+suf;return}
    var t0=null;
    requestAnimationFrame(function step(ts){
      if(!t0)t0=ts;
      var p=Math.min((ts-t0)/1200,1),e=1-Math.pow(1-p,3);
      el.innerHTML=pre+Math.round(to*e)+suf;
      if(p<1)requestAnimationFrame(step);
    });
  }
  var cio=new IntersectionObserver(function(es){
    es.forEach(function(e){if(e.isIntersecting){countUp(e.target);cio.unobserve(e.target)}});
  },{threshold:.6});
  $$('[data-to]').forEach(function(el){cio.observe(el)});
  
  /* ══════ THE LANE — a live GPS strip with a rig on it ══════
     Built in pixel space so nothing is stretched, rebuilt on resize.
     The rig eases toward the scroll target instead of tracking it
     exactly — that lag is what makes it coast to a stop and park.   */
  var CH=[['c1','START'],['c2','LEDGER'],['c3','PRODUCT'],['c4','ROUTE'],
          ['c5','THE RULE'],['c6','COST'],['c7','ASK'],['c8','BEGIN']];
  var TRIP=620; /* the whole page, in map miles */
  var NS='http://www.w3.org/2000/svg';
  var laneSvg=$('#lane'),mapG=$('#lane-map'),hud=$('#hud');
  var routeEl=null,doneEl=null,glowEl=null,rigEl=null,routeLen=0,wpNodes=[];
  
  function mk(tag,attrs){
    var e=document.createElementNS(NS,tag);
    for(var k in attrs) e.setAttribute(k,attrs[k]);
    return e;
  }
  
  function buildLane(){
    if(!laneSvg||!mapG) return;
    var W=laneSvg.clientWidth,H=laneSvg.clientHeight;
    if(!W||!H) return;
    laneSvg.setAttribute('viewBox','0 0 '+W+' '+H);
    mapG.textContent='';
    wpNodes=[];
  
    var cx=W/2, sw=Math.min(W*0.26,20);
    var d='M'+cx+',-16'+
          'C'+(cx-sw)+','+(H*0.15).toFixed(1)+' '+(cx+sw)+','+(H*0.29).toFixed(1)+' '+cx+','+(H*0.44).toFixed(1)+
          'S'+(cx-sw*1.15)+','+(H*0.69).toFixed(1)+' '+(cx+sw*0.55)+','+(H*0.81).toFixed(1)+
          'S'+(cx-sw*0.45)+','+(H*0.95).toFixed(1)+' '+cx+','+(H+16);
  
    mapG.appendChild(mk('rect',{'class':'lane-plate',x:0,y:0,width:W,height:H}));
  
    /* a measuring path we can sample before anything else is drawn */
    var probe=mk('path',{d:d,fill:'none'});
    mapG.appendChild(probe);
    var L=probe.getTotalLength();
  
    /* city blocks + minor roads, placed off the tangent so it reads as a map */
    [0.09,0.21,0.34,0.47,0.58,0.71,0.84,0.93].forEach(function(t,i){
      var pt=probe.getPointAtLength(L*t), nx=probe.getPointAtLength(L*Math.min(t+0.01,1));
      var ang=Math.atan2(nx.y-pt.y,nx.x-pt.x), px=Math.cos(ang+Math.PI/2), py=Math.sin(ang+Math.PI/2);
      var side=i%2?1:-1, reach=W*0.42;
      mapG.appendChild(mk('path',{'class':'minor',
        d:'M'+pt.x+','+pt.y+'L'+(pt.x+px*reach*side)+','+(pt.y+py*reach*side)}));
      if(i%2===0){
        var bw=W*0.2,bh=16+((i*7)%14);
        mapG.appendChild(mk('rect',{'class':'blk',
          x:(pt.x+px*reach*side*0.55-bw/2).toFixed(1),
          y:(pt.y+py*reach*side*0.55-bh/2).toFixed(1),
          width:bw.toFixed(1),height:bh,rx:2}));
      }
    });
    mapG.removeChild(probe);
  
    /* road: casing under fill under centre dashes — how real maps draw roads */
    mapG.appendChild(mk('path',{'class':'road-case',d:d}));
    mapG.appendChild(mk('path',{'class':'road-edge',d:d}));
    mapG.appendChild(mk('path',{'class':'road-fill',d:d}));
    glowEl=mk('path',{'class':'road-glow',d:d}); mapG.appendChild(glowEl);
    doneEl=mk('path',{'class':'road-done',d:d}); mapG.appendChild(doneEl);
    mapG.appendChild(mk('path',{'class':'road-dash',d:d}));
    routeEl=mk('path',{d:d,fill:'none',stroke:'none'}); mapG.appendChild(routeEl);
    routeLen=routeEl.getTotalLength();
    [doneEl,glowEl].forEach(function(el){
      el.style.strokeDasharray=routeLen;
      el.style.strokeDashoffset=routeLen;
    });
  
    /* waypoints — clickable */
    CH.forEach(function(c,i){
      var at=routeEl.getPointAtLength(routeLen*(i/(CH.length-1)));
      var g=mk('g',{'class':'wp'});
      g.appendChild(mk('circle',{'class':'wp-pulse',cx:at.x,cy:at.y,r:5}));
      g.appendChild(mk('circle',{'class':'wp-ring',cx:at.x,cy:at.y,r:5}));
      g.appendChild(mk('circle',{'class':'wp-core',cx:at.x,cy:at.y,r:2.2}));
      var t=mk('text',{'class':'wp-t',x:at.x+9,y:at.y+2.4}); t.textContent=c[1];
      g.appendChild(t);
      var hit=mk('circle',{'class':'wp-hit',cx:at.x,cy:at.y,r:13});
      hit.addEventListener('click',function(){
        var el=document.getElementById(c[0]);
        if(el) el.scrollIntoView({behavior:reduce?'auto':'smooth',block:'start'});
      });
      g.appendChild(hit);
      mapG.appendChild(g);
      wpNodes.push(g);
    });
  
    /* the rig — top-down tractor + trailer, drawn nose-up so 0deg = north */
    rigEl=mk('g',{id:'rig'});
    rigEl.appendChild(mk('path',{'class':'rig-beam',d:'M-5,-6 L-11,-30 L11,-30 L5,-6 Z'}));
    rigEl.appendChild(mk('circle',{'class':'rig-halt',cx:0,cy:0,r:7}));
    rigEl.appendChild(mk('rect',{'class':'rig-trailer',x:-3.6,y:-1,width:7.2,height:12,rx:1.4}));
    rigEl.appendChild(mk('rect',{'class':'rig-cab',x:-3.6,y:-7.4,width:7.2,height:6.2,rx:1.4}));
    mapG.appendChild(rigEl);
  }
  buildLane();
  addEventListener('resize',buildLane);
  
  /* ── rig physics: ease toward the scroll target, then park ── */
  var targetP=0,curP=0,lastP=0,shownAng=0,parked=true,stillMs=0,lastT=0,hudShown=false;
  var mroad=$('#mroad'),mDone=$('#mroad-done'),mRig=$('#mroad-rig'),mMi=$('#mroad-mi'),mState=$('#mroad-state');
  var mroadShown=false,mParked=true;
  
  function shortestTurn(from,to){
    var diff=((to-from+540)%360)-180; return from+diff;
  }
  
  function laneFrame(now){
    var dt=Math.min(now-(lastT||now),60); lastT=now;
    /* one set of physics, two vehicles: the lane rig on a desktop, the
       bottom-edge road on a phone. */
    curP += (targetP-curP)*0.085;                   /* momentum */
    var vel=curP-lastP; lastP=curP;
    var moving=Math.abs(vel)>0.00022;
    stillMs = moving ? 0 : stillMs+dt;
    var nowParked = stillMs>220;
    var clamped=Math.min(Math.max(curP,0),1);

    if(mroad){
      if(!mroadShown&&curP>0.004){mroad.classList.add('show');mroadShown=true}
      if(mDone) mDone.style.transform='scaleX('+clamped.toFixed(4)+')';
      if(mRig){ mRig.style.left=(clamped*100).toFixed(2)+'%'; mRig.classList.toggle('rev',vel<-0.00022) }
      if(mMi)   mMi.textContent=Math.round(clamped*TRIP);
      if(nowParked!==mParked){
        mroad.classList.toggle('parked',nowParked);
        if(mState) mState.textContent=nowParked?'Parked':'En route';
        mParked=nowParked;
      }
    }

    if(routeEl&&rigEl&&routeLen){
      var at=routeEl.getPointAtLength(routeLen*clamped);
      var ahead=routeEl.getPointAtLength(Math.min(routeLen*clamped+6,routeLen));
      var tangent=Math.atan2(ahead.y-at.y,ahead.x-at.x)*180/Math.PI+90;
      /* scrolling up turns the rig around rather than reversing it */
      var heading=tangent+(vel<-0.00022?180:0);
      shownAng += (shortestTurn(shownAng,heading)-shownAng)*0.14;
  
      rigEl.setAttribute('transform','translate('+at.x.toFixed(2)+','+at.y.toFixed(2)+') rotate('+shownAng.toFixed(2)+')');
      rigEl.classList.toggle('live',curP>0.002);
      rigEl.classList.toggle('moving',moving&&!nowParked);
      rigEl.classList.toggle('parked',nowParked&&curP>0.002);
  
      var off=routeLen*(1-clamped);
      doneEl.style.strokeDashoffset=off;
      glowEl.style.strokeDashoffset=off;
  
      if(hud){
        if(!hudShown&&curP>0.01){hud.classList.add('show');hudShown=true}
        if(nowParked!==parked){
          hud.classList.toggle('parked',nowParked);
          var st=$('#hud-state'); if(st) st.textContent=nowParked?'Parked':'En route';
          parked=nowParked;
        }
        var mi=$('#hud-mi'); if(mi) mi.textContent=Math.round(clamped*TRIP);
        var mk2=$('#mile-n'); if(mk2) mk2.textContent=Math.round(clamped*TRIP);
      }
    }
    requestAnimationFrame(laneFrame);
  }
  requestAnimationFrame(laneFrame);
  
  var pars=$$('[data-par]'),pinOuter=$('#c4'),pinBar=$('#pin-bar'),psteps=$$('.pstep');
  var pstepsBox=$('#psteps'),phone=matchMedia('(max-width:860px)');
  var nav=$('#nav');
  var secs=CH.map(function(c){return document.getElementById(c[0])});
  var hall=$('.hall'),ticking=false;
  function onScroll(){
    if(ticking)return; ticking=true;
    requestAnimationFrame(function(){
      var docH=document.documentElement.scrollHeight-innerHeight;
      var prog=docH>0?Math.min(Math.max(scrollY/docH,0),1):0;
  
      targetP=prog;
  
      /* strip, HUD and nav flip to ink over the light zone */
      if(hall){
        var hr=hall.getBoundingClientRect();
        var overLight = hr.top<innerHeight*0.55 && hr.bottom>innerHeight*0.45;
        if(laneSvg) laneSvg.classList.toggle('light',overLight);
        if(hud) hud.classList.toggle('light',overLight);
        /* the nav sits at the very top, so it judges the zone by its own line */
        if(nav) nav.classList.toggle('light', hr.top<64 && hr.bottom>64);
      }
      if(nav) nav.classList.toggle('stuck', scrollY>40);
  
      var active=0;
      secs.forEach(function(el,i){ if(el&&el.getBoundingClientRect().top<=innerHeight*0.45) active=i; });
      wpNodes.forEach(function(g,i){
        g.classList.toggle('done',i<=active);
        g.classList.toggle('on',i===active);
      });
  
      if(!reduce){
        pars.forEach(function(el){
          var host=el.parentElement, r=host.getBoundingClientRect();
          if(r.bottom<-200||r.top>innerHeight+200)return;
          var mid=(r.top+r.height/2-innerHeight/2)/innerHeight;
          el.style.transform='translate3d(0,'+(mid*parseFloat(el.dataset.par)*100).toFixed(2)+'px,0)';
        });
        if(phone.matches){
          /* the section cannot pin on a phone, so the steps light up as they
             pass the reading line and the route draws itself between them */
          if(pstepsBox){
            var br=pstepsBox.getBoundingClientRect();
            var span=br.height||1;
            var dp=Math.min(Math.max((innerHeight*0.68-br.top)/span,0),1);
            pstepsBox.style.setProperty('--pdraw',dp.toFixed(3));
            if(pinBar)pinBar.style.transform='scaleX('+dp+')';
            var act=0;
            psteps.forEach(function(el,i){ if(el.getBoundingClientRect().top<=innerHeight*0.56) act=i });
            psteps.forEach(function(el,i){el.classList.toggle('on',i===act)});
          }
        } else if(pinOuter){
          var pr=pinOuter.getBoundingClientRect(),total=pinOuter.offsetHeight-innerHeight;
          var pp=Math.min(Math.max(-pr.top/total,0),1);
          if(pinBar)pinBar.style.transform='scaleX('+pp+')';
          var idx=Math.min(Math.floor(pp*3.02),2);
          psteps.forEach(function(s,i){s.classList.toggle('on',i===idx)});
        }
      }
      ticking=false;
    });
  }
  addEventListener('scroll',onScroll,{passive:true});
  addEventListener('resize',onScroll);
  onScroll();
  
  /* the rim light on the demo window and on every card follows the pointer */
  $$('#win, .card').forEach(function(el){
    el.addEventListener('pointermove',function(e){
      var r=el.getBoundingClientRect();
      el.style.setProperty('--mx',(e.clientX-r.left)+'px');
      el.style.setProperty('--my',(e.clientY-r.top)+'px');
    });
  });
  
  /* ══ dashboard demo ══ */
  var VIEWS=['inbox','approvals','fleet','pay'],current='inbox',autoTimer=null,userTook=false;
  function toast(m){
    var w=$('#toasts'); if(!w)return;
    var t=document.createElement('div'); t.className='toast'; t.innerHTML='<em></em>'+m;
    w.appendChild(t);
    setTimeout(function(){t.classList.add('out');setTimeout(function(){t.remove()},320)},2600);
  }
  function show(v){
    current=v;
    $$('.view').forEach(function(el){el.classList.toggle('on',el.dataset.view===v)});
    $$('.sb').forEach(function(b){b.classList.toggle('on',b.dataset.v===v)});
    $$('.fitem').forEach(function(b){var on=b.dataset.v===v;b.classList.toggle('on',on);b.classList.toggle('paused',on&&userTook)});
    /* phones show the rail as chips, so the active copy moves under the strip */
    var note=$('#frail-note'); if(note){var d=$('.fitem.on .fitem-d'); note.textContent=d?d.textContent.trim():''}
    var act=$('.fitem.on'),rail=$('#frail');
    if(act&&rail&&rail.scrollWidth>rail.clientWidth+4){rail.scrollTo({left:act.offsetLeft-(rail.clientWidth-act.offsetWidth)/2,behavior:'smooth'})}
    if(v==='pay')runPay(); if(v==='fleet')runFleet();
  }
  function stopAuto(){userTook=true;if(autoTimer){clearInterval(autoTimer);autoTimer=null}$$('.fitem').forEach(function(b){b.classList.add('paused')})}
  $('#sidebar').addEventListener('click',function(e){var b=e.target.closest('.sb');if(b){stopAuto();show(b.dataset.v)}});
  $('#frail').addEventListener('click',function(e){var b=e.target.closest('.fitem');if(b){stopAuto();show(b.dataset.v)}});
  (function(){var n=$('#frail-note'),d=$('.fitem.on .fitem-d');if(n&&d)n.textContent=d.textContent.trim()})();
  
  var MAILS=[
    {from:'TQL Logistics',sub:'ATL → CHI · dry van · needs truck Thu',kind:'offer',c:'#d4652f'},
    {from:'Coyote Logistics',sub:'Availability check — this week',kind:'info',c:'#6f9fd8'},
    {from:'Echo Global',sub:'Check call — load 44812',kind:'auto',c:'#4fae7c'},
    {from:'Landstar',sub:'DAL → MEM · $1,940 offered',kind:'offer',c:'#d4652f'}
  ];
  var LABEL={offer:['t-offer','Load offer'],info:['t-info','Info'],auto:['t-auto','Auto-sent']};
  var DRAFTS={
    offer:'Thank you for the offer. Truck 104 is available Thursday out of Atlanta. Please send the rate confirmation for review.',
    info:'We have two dry vans available this week out of Atlanta and Dallas. MC 1148223 · DOT 3492118. Certificates available on request.',
    auto:'Driver is 184 miles out and on schedule for the 14:00 delivery window. Next check call in two hours.'
  };
  var typing=null;
  function openDraft(m){
    var box=$('#draft-box'),t=$('#typer'); if(!box)return;
    box.hidden=false; $('#draft-ms').textContent=(1.6+Math.random()*1.6).toFixed(1)+'s';
    var msg=DRAFTS[m.kind];
    if(typing)clearTimeout(typing);
    if(reduce){t.textContent=msg;return}
    var i=0;
    (function tick(){
      t.innerHTML=msg.slice(0,i)+'<span class="caret"></span>';
      if(i++<msg.length)typing=setTimeout(tick,15); else t.textContent=msg;
    })();
  }
  function addMail(m){
    var list=$('#mail-list'); if(!list)return;
    var row=document.createElement('div'); row.className='row enter';
    row.innerHTML='<em style="background:'+m.c+'"></em><div><div class="row-f">'+m.from+'</div><div class="row-s">'+m.sub+'</div></div><span class="tag t-scan">classifying</span>';
    list.insertBefore(row,list.firstChild);
    while(list.children.length>4)list.removeChild(list.lastChild);
    setTimeout(function(){
      var tag=row.querySelector('.tag'); if(!tag)return;
      tag.className='tag '+LABEL[m.kind][0]; tag.textContent=LABEL[m.kind][1];
      if(m.kind==='auto')toast('Auto-reply sent to '+m.from);
    },reduce?0:1150);
    row.addEventListener('click',function(){
      stopAuto();
      $$('#mail-list .row').forEach(function(r){r.classList.remove('sel')});
      row.classList.add('sel'); openDraft(m);
    });
  }
  MAILS.slice(0,3).reverse().forEach(addMail);
  var si=0;
  if(!reduce)setInterval(function(){if(current==='inbox'){addMail(MAILS[si%MAILS.length]);si++}},7000);
  $('#send-btn').addEventListener('click',function(){
    stopAuto(); toast('Reply sent · logged to audit trail');
    $('#draft-box').hidden=true;
    $$('#mail-list .row').forEach(function(r){r.classList.remove('sel')});
  });
  
  var APVS=[
    {b:'TQL · ATL → CHI',d:'$2,800 offered · draft ready'},
    {b:'Landstar · DAL → MEM',d:'$1,940 offered · draft ready'},
    {b:'Echo · IND → CLE',d:'Rate confirmation received'}
  ];
  function renderApvs(){
    var list=$('#apv-list'); if(!list)return;
    list.innerHTML='';
    APVS.forEach(function(a,i){
      var row=document.createElement('div'); row.className='row';
      row.innerHTML='<em style="background:'+(i===0?'#d4652f':'rgba(248,245,239,.24)')+'"></em>'+
        '<div><div class="row-f">'+a.b+'</div><div class="row-s">'+a.d+'</div></div>'+
        '<span style="display:flex;gap:6px"><button class="db pri" data-ok>Approve</button><button class="db" data-no>Reject</button></span>';
      list.appendChild(row);
    });
    $('#apv-count').textContent=APVS.length?APVS.length+' waiting':'all clear';
    if(!APVS.length)list.innerHTML='<div class="empty"><svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>Queue clear. Nothing waiting on you.</div>';
  }
  renderApvs();
  $('#apv-list').addEventListener('click',function(e){
    var ok=e.target.closest('[data-ok]'),no=e.target.closest('[data-no]');
    if(!ok&&!no)return;
    stopAuto();
    var row=e.target.closest('.row'),i=$$('#apv-list .row').indexOf(row);
    row.classList.add('leave');
    toast(ok?'Approved · reply sent to broker':'Rejected · broker notified');
    setTimeout(function(){APVS.splice(i,1);renderApvs()},reduce?0:340);
  });
  
  var fleetRAF=null;
  function runFleet(){
    if(reduce||fleetRAF)return;
    var g=$('#trucks'); if(!g)return;
    var lanes=['ln1','ln2','ln3'].map(function(id){return document.getElementById(id)});
    if(lanes.some(function(l){return !l}))return;
    var NS='http://www.w3.org/2000/svg';
    var units=lanes.map(function(ln,i){
      var ring=document.createElementNS(NS,'circle');ring.setAttribute('class','truck-ring');ring.setAttribute('r','8');
      var dot=document.createElementNS(NS,'circle');dot.setAttribute('class','truck-dot');dot.setAttribute('r','4');
      if(i===1){dot.style.fill='#6f9fd8';ring.style.stroke='#6f9fd8'}
      if(i===2){dot.style.fill='#d3a03e';ring.style.stroke='#d3a03e'}
      g.appendChild(ring);g.appendChild(dot);
      return {ln:ln,len:ln.getTotalLength(),dot:dot,ring:ring,t:i*.28,sp:.00013+i*.00004};
    });
    var last=performance.now();
    (function frame(now){
      var dt=Math.min(now-last,50);last=now;
      units.forEach(function(u){
        u.t+=u.sp*dt; if(u.t>1)u.t=0;
        var p=u.ln.getPointAtLength(u.len*u.t);
        u.dot.setAttribute('cx',p.x);u.dot.setAttribute('cy',p.y);
        u.ring.setAttribute('cx',p.x);u.ring.setAttribute('cy',p.y);
        u.ring.setAttribute('r',8+Math.sin(now/420+u.t*7)*2.2);
      });
      fleetRAF=requestAnimationFrame(frame);
    })(last);
    setInterval(function(){$$('.fcard-m span').forEach(function(s){var v=parseInt(s.textContent,10);if(v>1)s.textContent=v-1})},1400);
  }
  
  var payDone=false;
  function runPay(){
    if(payDone)return; payDone=true;
    var rows=$$('#pay-sheet .pay-r');
    rows.forEach(function(r,i){setTimeout(function(){r.classList.add('in')},reduce?0:i*110)});
    var net=5650-842.35-509.40,el=$('#net');
    setTimeout(function(){
      if(reduce){el.textContent='$'+net.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});return}
      var t0=null;
      requestAnimationFrame(function step(ts){
        if(!t0)t0=ts;
        var p=Math.min((ts-t0)/1200,1),e=1-Math.pow(1-p,3);
        el.textContent='$'+(net*e).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
        if(p<1)requestAnimationFrame(step);
      });
    },reduce?0:rows.length*110);
  }
  
  var seen=false;
  var dio=new IntersectionObserver(function(es){
    es.forEach(function(e){
      if(!e.isIntersecting||seen)return;
      seen=true;dio.disconnect(); if(reduce)return;
      var i=0;
      autoTimer=setInterval(function(){
        if(userTook){clearInterval(autoTimer);return}
        i=(i+1)%VIEWS.length;show(VIEWS[i]);
      },9000);
    });
  },{threshold:.3});
  if($('#c3'))dio.observe($('#c3'));
  
  setInterval(function(){
    var d=new Date(),c=$('#clock');
    if(c)c.textContent=String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0');
  },1000);
  
  /* ── the weigh station: road drawn from measured element positions,
        then mail runs it and lights the exit sign it takes ── */
  (function(){
    var yard=$('.yard'), svg=$('#yard-road'), g=$('#yard-g'), gate=$('.gate');
    var exA=$('#ex-auto'), exH=$('#ex-hold');
    if(!yard||!svg||!g||!gate||!exA||!exH) return;
    var pIn=null,pA=null,pH=null,packets=[];
  
    function build(){
      var yb=yard.getBoundingClientRect();
      if(yb.width<40||matchMedia('(max-width:1080px)').matches){g.textContent='';pIn=null;return}
      var W=yb.width,H=yb.height;
      svg.setAttribute('viewBox','0 0 '+W+' '+H);
  
      function signPoint(ex){
        var sg=ex.querySelector('.sign').getBoundingClientRect();
        return { x:(sg.left-yb.left)-10, y:(sg.top+sg.height/2)-yb.top };
      }
      var A=signPoint(exA), Hh=signPoint(exH);
      // put the gate exactly between the two signs so the fork is symmetric
      var midY=(A.y+Hh.y)/2;
      gate.style.top=midY.toFixed(1)+'px';
      var gb=gate.getBoundingClientRect();
      // clear the gate box, not just the road
      var lbl=$('.gate-lbl');
      if(lbl) lbl.style.top=(midY-gb.height/2-6).toFixed(1)+'px';
      var gx=(gb.left+gb.width/2)-yb.left, gy=midY, gr=gb.width/2;
  
      var dIn='M-26 '+gy.toFixed(1)+' H'+(gx-gr-6).toFixed(1);
      var mid=gx+gr+6;
      var dA='M'+mid.toFixed(1)+' '+gy.toFixed(1)+
             ' C'+(mid+(A.x-mid)*0.45).toFixed(1)+' '+gy.toFixed(1)+
             ' '+(mid+(A.x-mid)*0.5).toFixed(1)+' '+A.y.toFixed(1)+
             ' '+A.x.toFixed(1)+' '+A.y.toFixed(1);
      var dH='M'+mid.toFixed(1)+' '+gy.toFixed(1)+
             ' C'+(mid+(Hh.x-mid)*0.45).toFixed(1)+' '+gy.toFixed(1)+
             ' '+(mid+(Hh.x-mid)*0.5).toFixed(1)+' '+Hh.y.toFixed(1)+
             ' '+Hh.x.toFixed(1)+' '+Hh.y.toFixed(1);
  
      g.textContent='';
      [dIn,dA,dH].forEach(function(d){
        ['y-case','y-fill','y-edge','y-dash'].forEach(function(c){
          g.appendChild(mk('path',{'class':c,d:d}));
        });
      });
      pIn=mk('path',{d:dIn,fill:'none',stroke:'none'});
      pA =mk('path',{d:dA, fill:'none',stroke:'none'});
      pH =mk('path',{d:dH, fill:'none',stroke:'none'});
      [pIn,pA,pH].forEach(function(el){g.appendChild(el)});
    }
    build();
    addEventListener('resize',build);
  
    var KINDS=[{to:'a',cls:'blue'},{to:'h',cls:'hold'},{to:'a',cls:'ok'}];
    var k=0;
    setInterval(function(){
      if(!pIn||reduce) return;
      var kind=KINDS[k++%KINDS.length];
      var c=mk('circle',{'class':'pkt '+kind.cls,cx:0,cy:0});
      g.appendChild(c);
      packets.push({el:c,t:0,leg:0,kind:kind});
    },2000);
  
    function step(){
      for(var i=packets.length-1;i>=0;i--){
        var pk=packets[i];
        var path=pk.leg===0?pIn:(pk.kind.to==='a'?pA:pH);
        if(!path){pk.el.remove();packets.splice(i,1);continue}
        pk.t+=pk.leg===0?0.026:0.016;
        if(pk.t>=1){
          if(pk.leg===0){pk.leg=1;pk.t=0}
          else{
            var d=pk.kind.to==='a'?exA:exH;
            d.classList.add('hit');
            setTimeout(function(el){return function(){el.classList.remove('hit')}}(d),640);
            pk.el.remove(); packets.splice(i,1); continue;
          }
        }
        var L=path.getTotalLength(), pt=path.getPointAtLength(L*pk.t);
        pk.el.setAttribute('cx',pt.x); pk.el.setAttribute('cy',pt.y);
      }
      requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  })();
  
  var slider=$('#drivers');
  function priceFor(n){
    if(n<=3)return{p:99,t:'Starter'};
    if(n<=10)return{p:249,t:'Growth'};
    return{p:599,t:'Enterprise'};
  }
  function setPrice(){
    var n=parseInt(slider.value,10),r=priceFor(n);
    slider.style.setProperty('--pct',((n-1)/39*100)+'%');
    $('#drv-n').textContent=n>=40?'40+':n;
    $('#tier-name').textContent=r.t;
    var el=$('#price-amt'),from=parseInt(el.textContent.replace(/,/g,''),10),to=r.p;
    if(reduce||from===to){el.textContent=to;return}
    var t0=null;
    requestAnimationFrame(function step(ts){
      if(!t0)t0=ts;
      var p=Math.min((ts-t0)/380,1),e=1-Math.pow(1-p,3);
      el.textContent=Math.round(from+(to-from)*e);
      if(p<1)requestAnimationFrame(step);
    });
  }
  if(slider){slider.addEventListener('input',setPrice);setPrice()}

  /* the yard road only carries traffic while the section is on screen */
  (function(){
    var y=$('.yard'); if(!y||!('IntersectionObserver' in window)) return;
    var io=new IntersectionObserver(function(es){
      es.forEach(function(e){y.classList.toggle('rolling',e.isIntersecting)});
    },{rootMargin:'0px 0px -12% 0px'});
    io.observe(y);
  })();

  return () => {
    stopped = true
    _t.forEach(id => { window.clearTimeout(id); window.clearInterval(id) })
    _r.forEach(id => window.cancelAnimationFrame(id))
    _l.forEach(([type, fn, opts]) => window.removeEventListener(type, fn, opts))
  }
}
