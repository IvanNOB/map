import { coordinates, riders } from './fixtures.js';
import { motorBase } from './motor/base.js';
import { motorPedidos } from './motor/pedidos.js';
import { motorDespacho } from './motor/despacho.js';
import { motorVista } from './motor/vista.js';

// Shared domain logic. SQLite runs in Node for the local LAB and in memory
// in the portable browser edition. No access to a production data source.
export function createLabStore(db, schema, now = Date.now, examples = true) {
  db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000');
  const base = motorBase(db, now);
  const pedidos = motorPedidos(base);
  const despacho = motorDespacho(base, pedidos);
  const { snapshot, track } = motorVista(base, pedidos, despacho);
  const { one, put, atomic, iso, event, expire } = base;
  const { receive, checkout, kitchen, ready, pickupByCustomer } = pedidos;
  const { offerTo, readyAndOffer, respond, transition, collect, move, duty } = despacho;

  try {
    atomic(()=>{
      db.exec(schema);
      if(!one('SELECT id FROM users LIMIT 1')){
        for(const r of riders){
          const p=coordinates(r), online=r.id!==3;
          put("INSERT INTO users(id,name,email,password,role) VALUES(?,?,?,'!','driver')",r.id,r.name,'r'+r.id+'@lab.invalid');
          put('INSERT INTO drivers(user_id,status,lat,lng,last_seen) VALUES(?,?,?,?,?)',r.id,online?'available':'offline',p.lat,p.lng,iso());
          put('INSERT INTO lab_duty(driver_id,on_duty,gps_ms) VALUES(?,?,?)',r.id,Number(online),now());
        }
        if(examples){
          const first=receive({receipt:'LAB-INICIAL-1',scenario:'personal',restaurant:'brasa'});
          ready(first.id);
          receive({receipt:'LAB-INICIAL-2',scenario:'regalo',restaurant:'miga'});
        }
      }
    });
  } catch (err) { db.close(); throw err; }
  // Persist expiration even when the requested action subsequently fails.
  const write = fn => { atomic(expire); return atomic(fn); };
  return {
    snapshot, close:()=>db.close(), receive:p=>write(()=>receive(p)), ready:id=>write(()=>ready(id)),
    checkout:p=>write(()=>checkout(p)), kitchen:(id,shop,to)=>write(()=>kitchen(id,shop,to)),
    readyAndOffer:(id,d)=>write(()=>readyAndOffer(id,d)),
    offer:(id,d=null)=>write(()=>offerTo(id,d)), respond:(f,d,a)=>write(()=>respond(f,d,a)),
    refreshFleet:()=>write(()=>{
      const result=put('UPDATE lab_duty SET gps_ms=? WHERE on_duty=1',now());
      if(result.changes)event(null,null,'fleet','Se renovaron las señales ficticias del turno.');
      return {count:result.changes};
    }),
    move:(d,step)=>write(()=>move(d,step)), duty:(d,on)=>write(()=>duty(d,on)),
    collect:(id,d,pos)=>write(()=>collect(id,d,pos)), advance:(id,d,to)=>write(()=>transition(id,d,to)),
    pickupByCustomer:id=>write(()=>pickupByCustomer(id)),
    track,
  };
}
