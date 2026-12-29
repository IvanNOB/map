import { LabError } from './motor/base.js';
import { riders } from './fixtures.js';
import { askGhosty } from './ghosty.js';

function id(value) {
  if (!Number.isSafeInteger(value) || value < 1) throw new LabError('Identificador inválido.',400);
  return value;
}
const controlActions = {
  checkout: (s,p) => s.checkout(p),
  kitchen: (s,p) => s.kitchen(id(p.orderId),p.shop,p.to),
  receive: (s,p) => s.receive({receipt:p.receipt,scenario:p.scenario,restaurant:p.restaurant}),
  ready: (s,p) => s.ready(id(p.orderId)),
  offer: (s,p) => s.offer(id(p.orderId),p.target == null ? null : id(p.target)),
  readyOffer: (s,p) => s.readyAndOffer(id(p.orderId),id(p.target)),
  refreshFleet: s => s.refreshFleet(),
  pickup: (s,p) => s.pickupByCustomer(id(p.orderId)),
  pin: (s,p) => s.pinShop(p.shop,Number(p.lat),Number(p.lng)),
  pinLink: (s,p) => s.pinShopLink(p.shop,String(p.url??'').slice(0,600)),
};
const driverActions = {
  respond: (s,p,d) => s.respond(id(p.offerId),d,p.decision),
  move: (s,p,d) => s.move(d,p.step),
  duty: (s,p,d) => s.duty(d,p.on),
  collect: (s,p,d) => s.collect(id(p.orderId),d,id(p.position)),
  advance: (s,p,d) => {
    if (!['on_the_way','delivered'].includes(p.to)) throw new LabError('Paso de reparto inválido.',400);
    return s.advance(id(p.orderId),d,p.to);
  },
};

export function labProfile({role,driverId}) {
  if(role==='central') return {role,driverId:null};
  if(role==='driver' && riders.some(r=>r.id===driverId)) return {role,driverId};
  throw new LabError('Perfil de ensayo inválido.',400);
}

export function labAction(store,session,p,ghosty=false) {
  if(ghosty){
    if(session.role!=='central') throw new LabError('Ghosty está disponible en la central.',403);
    return askGhosty(store,p.message);
  }
  const actions=session.role==='central'?controlActions:driverActions;
  if(typeof p.action!=='string'||!Object.hasOwn(actions,p.action)) throw new LabError('Acción ajena a este perfil.',403);
  return actions[p.action](store,p,session.driverId) ?? {ok:true};
}
