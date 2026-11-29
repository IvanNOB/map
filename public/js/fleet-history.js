// Dispatch history uses only the measurements retained for the chosen driver.
window.attachFleetHistory = function (apiFetch) {
  const section = document.querySelector('.fleet-history');
  const select = section.querySelector('select'), frame=section.querySelector('input'), play=section.querySelector('button');
  const output=section.querySelector('output'), status=section.querySelector('[role=status]'), element=section.querySelector('.trail-map');
  const controls=section.querySelector('.trail-controls');
  let points=[], timer, map, path, marker, request=0;
  function stop(){ clearInterval(timer); timer=null; play.textContent='Reproducir'; }
  function draw(){
    const p=points[Number(frame.value)];
    if (!p) return;
    marker.setLatLng([p.lat,p.lng]);
    output.textContent=new Date(p.captured_at).toLocaleTimeString('es-CO',{timeZone:'America/Bogota'})+' · '+
      (p.accuracy==null?'Precisión no informada':'± '+Math.round(p.accuracy)+' m')+' · '+p.transport;
  }
  frame.oninput=()=>{stop();draw();};
  play.onclick=()=>{
    if(timer) return stop();
    if(Number(frame.value)>=points.length-1) frame.value=0;
    draw(); play.textContent='Pausar';
    timer=setInterval(()=>{if(Number(frame.value)>=points.length-1)return stop();frame.value=Number(frame.value)+1;draw();},500);
  };
  section.ontoggle=()=>{if(!section.open)stop();else map?.invalidateSize();};
  select.onchange=async()=>{
    stop(); points=[]; controls.hidden=true; element.hidden=true;
    const id=select.value, current=++request;
    status.textContent=id?'Cargando capturas…':'Selecciona un repartidor.';
    if(!id)return;
    try{
      const res=await apiFetch('/api/drivers/'+id+'/trail');
      if(!res.ok)throw Error();
      const data=await res.json();
      if(current!==request)return;
      points=data.points;
      status.textContent=data.truncated?'Últimas 1.000 capturas de las últimas 24 horas.':points.length+' capturas en las últimas 24 horas.';
      if(!points.length)return;
      element.hidden=false;controls.hidden=false;
      if(!map){
        map=L.map(element);
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(map);
      }
      map.invalidateSize();path?.remove();marker?.remove();
      const coords=points.map(p=>[p.lat,p.lng]);
      path=L.polyline(coords,{color:'#226bba',weight:4}).addTo(map);
      map.fitBounds(path.getBounds(),{maxZoom:17,padding:[20,20]});
      marker=L.circleMarker(coords[0],{color:'#513b08',fillColor:'#ffd033',fillOpacity:1,radius:7}).addTo(map);
      frame.max=points.length-1;frame.value=0;draw();
    }catch{if(current===request)status.textContent='No se pudo cargar el historial.';}
  };
  return {stop,update(drivers){
    const value=select.value;
    select.length=1;
    drivers.forEach(d=>select.add(new Option(d.name,d.id)));
    select.value=value;
  }};
};
