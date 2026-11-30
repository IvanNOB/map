// A call uses the existing authenticated dispatch socket for signalling.
window.attachDeskMedia = function (socket, selectedDriver) {
  let peer, target, timer, local, callId;
  const dialog = document.createElement('dialog');
  dialog.className = 'desk-call-dialog';
  dialog.innerHTML = '<p></p><video autoplay playsinline controls></video><div><button type="button" data-answer>Contestar</button> <button type="button" data-end>Cerrar</button></div>';
  document.body.append(dialog);
  const label = dialog.querySelector('p'), answer = dialog.querySelector('[data-answer]');
  const video = dialog.querySelector('video');
  function close(notify = true) {
    if (notify && callId) socket.emit('desk:signal', {id:callId,kind:'end',driverId:target});
    callId = null;
    clearTimeout(timer);
    if (peer) { peer.onconnectionstatechange = null; peer.close(); peer = null; }
    local?.getTracks().forEach(track => track.stop());
    local = null; video.srcObject = null; dialog.close();
  }
  dialog.querySelector('[data-end]').onclick = () => close();
  dialog.oncancel = e => {e.preventDefault(); close();};
  function signal(kind, sdp) {
    socket.emit('desk:signal',{id:callId,driverId:target,kind,sdp}, ok => {
      if (!ok && dialog.open) { close(false); alert('El destinatario está desconectado.'); }
    });
  }
  async function prepare(id) {
    const stream = await navigator.mediaDevices.getUserMedia({video:true,audio:true});
    if (callId !== id) {stream.getTracks().forEach(t => t.stop()); throw Error('Llamada finalizada');}
    local = stream;
    const pc = new RTCPeerConnection({iceServers:[{urls:'stun:stun.l.google.com:19302'}]});
    peer = pc;
    stream.getTracks().forEach(t => pc.addTrack(t,stream));
    pc.ontrack = e => {video.srcObject = e.streams[0];};
    pc.onconnectionstatechange = () => {
      if(pc.connectionState === 'connected'){clearTimeout(timer);label.textContent='Videollamada en curso';}
      if(pc.connectionState === 'failed'){close();alert('La red no permitió conectar la videollamada.');}
    };
    return pc;
  }
  async function sendDescription(pc, kind) {
    pc.onicecandidate = e => {
      if (!e.candidate && pc === peer) signal(kind,pc.localDescription.sdp);
    };
    await pc.setLocalDescription(kind === 'offer' ? await pc.createOffer() : await pc.createAnswer());
  }
  function show(id,text,incoming) {
    callId=id;label.textContent=text;answer.hidden=!incoming;dialog.showModal();
    timer=setTimeout(()=>{close();alert('Terminó el tiempo de conexión.');},60000);
  }
  async function run(action) {
    const id=callId;
    try {await action();} catch {if(callId===id){close();alert('Revisa los permisos de cámara y micrófono y la conexión.');}}
  }
  socket.on('desk:signal', msg => {
    if(msg.kind==='offer' && !selectedDriver && !callId){
      show(msg.id,'Videollamada de la central de despacho',true);
      answer.onclick=()=>run(async()=>{
        answer.hidden=true;const pc=await prepare(msg.id);
        await pc.setRemoteDescription({type:'offer',sdp:msg.sdp});await sendDescription(pc,'answer');
      });
    } else if(msg.id===callId && msg.kind==='answer' && peer) {
      run(()=>peer.setRemoteDescription({type:'answer',sdp:msg.sdp}));
    } else if(msg.id===callId && msg.kind==='end') close(false);
  });
  if(selectedDriver){
    const fileInput=document.getElementById('desk-file');
    document.getElementById('desk-attach').onclick=()=>{
      if(!selectedDriver() || !socket.connected) return alert('Selecciona un repartidor conectado.');
      fileInput.click();
    };
    fileInput.onchange=async()=>{
      const file=fileInput.files[0], driverId=selectedDriver(); fileInput.value='';
      if(!file || !driverId)return;
      if(!['image/png','image/jpeg'].includes(file.type) || file.size>512*1024) return alert('Elige una imagen JPG o PNG de hasta 512 KB.');
      try{
        const data=await file.arrayBuffer();
        socket.timeout(15000).emit('desk:image',{driverId,data},(err,ok)=>alert(!err && ok ? 'Imagen recibida en la aplicación del repartidor.' : 'El repartidor no confirmó la recepción.'));
      }catch{alert('No se pudo leer la imagen.');}
    };
  }else{
    socket.on('desk:image',(bytes,ack)=>{
      const url=URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'}));
      const notice=document.createElement('dialog'), save=document.createElement('a'), dismiss=document.createElement('button');
      save.href=url;save.download=new Uint8Array(bytes)[0]===137?'despacho.png':'despacho.jpg';
      save.textContent='Descargar imagen de la central';dismiss.textContent='Cerrar';
      notice.className='desk-call-dialog';notice.append(save,' ',dismiss);document.body.append(notice);
      dismiss.onclick=()=>notice.close();notice.onclose=()=>{URL.revokeObjectURL(url);notice.remove();};
      notice.showModal();ack(true);
    });
  }
  socket.on('disconnect',()=>{if(callId)close(false);});
  if(selectedDriver) document.getElementById('desk-video').onclick=()=>{
    target=selectedDriver();
    if(!target || !socket.connected)return alert('Selecciona un repartidor conectado.');
    show(crypto.randomUUID(),'Conectando con el repartidor…',false);
    run(async()=>{const pc=await prepare(callId);await sendDescription(pc,'offer');});
  };
};
