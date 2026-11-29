// Each current app instance has its own shift. Older clients can still send a ping without an ID.
import db from '../db/database.js';
import {LocationPayloadError} from './location-protocol.js';
export function sessionId(id) {
  if(id == null)return null;
  if(typeof id !== 'string' || !/^[A-Za-z0-9._:-]{8,128}$/.test(id)) throw new LocationPayloadError('Turno inválido');
  return id;
}
export async function touchShift(driver,id) {
  if(!id)return;
  const result=await db.run(`INSERT INTO driver_location_sessions(driver_id,session_id) VALUES (?,?)
    ON CONFLICT(driver_id,session_id) DO UPDATE SET last_seen=CURRENT_TIMESTAMP WHERE driver_location_sessions.closed=0`,[driver,id]);
  if(!result.changes)throw new LocationPayloadError('El turno ya terminó',409);
}
export async function closeShift(driver,id,io) {
  if(id)await db.run(`INSERT INTO driver_location_sessions(driver_id,session_id,closed) VALUES (?,?,1)
    ON CONFLICT(driver_id,session_id) DO UPDATE SET closed=1,last_seen=CURRENT_TIMESTAMP`,[driver,id]);
  const cutoff=new Date(Date.now()-90000).toISOString().slice(0,19).replace('T',' ');
  const update=await db.run(`UPDATE drivers SET status='offline',last_seen=CURRENT_TIMESTAMP WHERE user_id=? AND NOT EXISTS
    (SELECT 1 FROM driver_location_sessions WHERE driver_id=? AND closed=0 AND last_seen>=?)`,[driver,driver,cutoff]);
  if(update.changes)io.to('admins').emit('driver:offline',{id:driver});
}
