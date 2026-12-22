// Runs inside the original map closure. Keep all geometry in its coordinate
// system and let its projection update the pins on every drag and zoom.
function createDeskMap(selectDriver) {
  const layer=document.createElement('div');
  layer.id='labPins';
  const strip=document.createElement('div');
  strip.id='labStrip';
  cityCanvas.append(layer,strip);
  let model=null, playing=null, visible=true;
  const toPoint=v=>v && Number.isFinite(v.lat) && Number.isFinite(v.lng) ? fromGeo([v.lng,v.lat]):null;
  // The street graph includes the connector between the road and the door.
  // Re-snapping the same door twice would add a spurious round trip.
  function roadBetween(a,b){
    return dist(a,b)*meters<1?{length:0,total:0,cost:0,p:[m(a),m(b)]}:linkPath(a,b);
  }

  function rank(order,fleet) {
    const pickup=toPoint(order?.stops[0]);
    if(!pickup) return [];
    return (order.ready?order.candidates:order.preview).filter(d=>!order.returned?.includes(d.id)).map(candidate=>{
      const rider=fleet.find(d=>d.id===candidate.id);
      const from=toPoint(rider);
      return {...candidate,leg:from?roadBetween(from,pickup):null};
    }).sort((a,b)=>(a.leg?.cost??Infinity)-(b.leg?.cost??Infinity)||a.meters-b.meters);
  }

  function describe(order,driver) {
    const destination=toPoint(order?.destination);
    const stops=order?.stops.filter(s=>!s.collected).map(s=>({p:toPoint(s),name:s.label,key:'shop'}))||[];
    const delivery=destination?{p:destination,name:'Entrega',key:'home'}:null;
    const points=delivery?[...stops,delivery]:stops;
    const chosen=driver?.on && driver.fresh?toPoint(driver):null;
    const legs=[];
    function add(a,b,approach) {
      if(!a||!b) return;
      const road=roadBetween(a,b);
      legs.push({a,b,road,approach});
    }
    if(chosen && points.length) add(chosen,points[0].p,points[0].key==='shop');
    for(let i=1;i<points.length;i++) add(points[i-1].p,points[i].p,false);
    const valid=legs.length>0 && legs.every(v=>v.road);
    const total=valid?legs.reduce((n,v)=>n+v.road.total,0):null;
    const cost=valid?legs.reduce((n,v)=>n+v.road.cost,0):null;
    const tariff=destination?quoteDetails(destination):null;
    return {points,legs,total,minutes:valid?(total===0?'Llegó':eta({cost},false)):null,tariff,chosen,driver};
  }

  function stepAlongRoad(order,driver) {
    const step={orderId:order.id,phase:order.status,since:driver.lastSeen,east:0,north:0};
    const leg=model?.legs[0];
    if(!leg?.road || !['assigned','on_the_way'].includes(order.status))return step;
    const line=profile([leg.a,...leg.road.p.map(loc),leg.b]);
    if(!line.len)return step;
    const {p}=pointAt(line,Math.min(1,100/(line.len*meters)));
    return {...step,east:Math.round((p[0]-leg.a[0])*meters*10),north:Math.round((leg.a[1]-p[1])*meters*10)};
  }

  function focusRoute() {
    if(!model||!visible||draft||cityCanvas.classList.contains('detail'))return;
    const pts=[...model.points.map(p=>p.p),model.chosen,...model.legs.flatMap(l=>l.road?.p.map(loc)||[])].filter(Boolean);
    if(!pts.length){fit();return}
    const [left,top,right,bottom]=limits(pts);
    turn=0;sy=tiltScale();
    const roof=mobile.matches?106:168,base=mobile.matches?83:133;
    const freeHeight=Math.max(H*.32,H-roof-base);
    const freeWidth=Math.max(W*.5,W-(mobile.matches?128:310));
    q=clamp(Math.min(freeWidth/Math.max(65,right-left),freeHeight/Math.max(50,(bottom-top)*sy)),.45,mobile.matches?2.2:3.65);
    view=[(left+right)/2+(mobile.matches?6:0)/q,(top+bottom)/2+(base-roof)/(2*q*sy)];
    isFresh=false;setCamera();queue();
  }

  const originalDraw=window.opDraw;
  window.opDraw=g=>{
    originalDraw(g);
    if(!visible||!model||followMode)return;
    for(const leg of model.legs) {
      if(leg.road?.total) routeLine(g,leg.road,leg.a,leg.b,leg.approach?'#55f1cb':'#ffd052',mobile.matches?4:5.5);
    }
    for(const pin of model.pins) {
      const [x,y]=screen(pin.p);
      if(pin.key==='rider')pin.el.classList.toggle('left',x>W-70);
      pin.el.style.transform='translate('+Math.round(x)+'px,'+Math.round(y)+'px) translate(-50%,-100%)';
      pin.el.hidden=x<0||y<0||x>W||y>H||!!(playing&&pin.key==='rider');
    }
  };

  function addPin(p,key,name,label,sign,driverId) {
    const el=document.createElement(driverId?'button':'div');
    el.className='lab-pin '+key;
    el.innerHTML=`<span>${plain(label)}</span><b>${sign}</b>`;
    if(driverId) {
      el.setAttribute('aria-label','Elegir a '+name);
      el.onclick=()=>selectDriver(driverId);
    }
    layer.append(el);
    model.pins.push({p,key,el});
  }

  function paint(data,candidates,fitCamera) {
    stop();
    model={...data,pins:[]};
    layer.replaceChildren();
    const atStop=data.chosen && data.legs[0]?.road?.total===0;
    for(const [index,p] of data.points.entries()) {
      if(index===0&&atStop)continue;
      const shop=p.key==='shop';
      addPin(p.p,p.key,p.name,p.name,shop?(data.points.filter(i=>i.key==='shop').length>1?String(index+1):icon('city')):icon('pin'));
    }
    for(const d of candidates) {
      if(d.id!==data.driver?.id && d.leg) {
        const p=toPoint(d.location);
        if(p) addPin(p,'alt',d.name,d.name,icon('ride'),d.id);
      }
    }
    if(data.chosen)addPin(data.chosen,'rider',data.driver.name,data.driver.name+(atStop?' · Llegó':''),icon('ride'));
    strip.hidden=!data.legs.length||!data.total;
    controls();
    if(fitCamera)requestAnimationFrame(focusRoute);
    queue();
  }

  function controls(){
    if(!model) return;
    const road=model.legs.find(l=>l.road && l.road.length>9);
    strip.innerHTML=`<button data-fit aria-label="Centrar ruta" title="Centrar ruta">${icon('focus')}</button>`+
      (model.total>9?`<button data-play>${icon('play')} ${commerce?'Vista previa':'Simular ruta'}</button>`:'')+
      (road?`<button data-moto>${icon('ride')} Moto 3D</button>`:'');
    strip.querySelector('[data-fit]').onclick=focusRoute;
    const start=strip.querySelector('[data-play]');
    if(start)start.onclick=playTrip;
    const moto=strip.querySelector('[data-moto]');
    if(moto)moto.onclick=()=>{
      moveFocus();hidePin();
      const leg=model.legs.find(l=>l.road && !l.approach && l.road.length>9)||road;
      showRide(1,{a:leg.a,b:leg.b,name:model.points.find(p=>p.p===leg.b)?.name||'Tramo de prueba'});
      if($('flight').open)$('flight').addEventListener('close',()=>{
        if(visible){hidePin();requestAnimationFrame(focusRoute)}
      },{once:true});
    };
  }

  // A preview uses the real polylines but never marks a stop as collected.
  function playTrip(){
    if(!model?.total||playing)return;
    const line=profile(model.legs.flatMap(l=>[l.a,...l.road.p.map(loc),l.b]));
    if(line.len<=0)return;
    const bike=document.createElement('div');
    bike.className='lab-preview';
    bike.innerHTML=icon('ride');
    layer.append(bike);
    strip.innerHTML=`<button data-pause aria-label="Pausar recorrido">${icon('pause')}</button>
      <input type="range" min="0" max="1000" value="0" aria-label="Avance del ensayo">
      <output></output><button data-end aria-label="Salir del ensayo">${icon('close')}</button>`;
    const toggle=strip.querySelector('[data-pause]'),bar=strip.querySelector('input');
    const run=playing={bike,frame:0,elapsed:0,previous:null,paused:quiet.matches};
    const duration=15500;
    const paintBike=()=>{
      const t=run.elapsed/duration;
      const pos=pointAt(line,t);
      const [x,y]=screen(pos.p);
      bike.style.transform='translate('+x+'px,'+y+'px) translate(-50%,-50%)';
      bar.value=Math.round(t*1000);
      strip.querySelector('output').textContent=t>=1?'Fin del ensayo':unit((1-t)*model.total);
    };
    function label(){
      toggle.innerHTML=icon(run.paused?'play':'pause');
      toggle.setAttribute('aria-label',run.paused?'Reanudar recorrido':'Pausar recorrido');
    }
    function tick(time) {
      if(playing!==run)return;
      if(!run.paused && !document.hidden && run.previous!==null)run.elapsed=Math.min(duration,run.elapsed+Math.min(120,time-run.previous));
      run.previous=time;
      paintBike();
      if(run.elapsed>=duration&&!run.paused){run.paused=true;label()}
      run.frame=requestAnimationFrame(tick);
    }
    toggle.onclick=()=>{if(run.elapsed>=duration)run.elapsed=0;run.paused=!run.paused;label()};
    bar.oninput=()=>{run.elapsed=+bar.value*duration/1000;paintBike()};
    strip.querySelector('[data-end]').onclick=stop;
    label();focusRoute();queue();run.frame=requestAnimationFrame(tick);
  }
  function stop(){
    if(!playing)return;
    cancelAnimationFrame(playing.frame);
    playing.bike.remove();playing=null;
    controls();queue();
  }
  function clear(){
    stop();model=null;layer.replaceChildren();strip.hidden=true;queue();
  }
  function show(on){
    visible=on;
    if(!on)stop();
    layer.hidden=!on;strip.hidden=!on||!model?.total;queue();
  }
  for(const key of ['takeoff','motorView','walk']) $(key).addEventListener('click',stop,true);
  return {paint,rank,describe,stepAlongRoad,focusRoute,clear,show};
}
