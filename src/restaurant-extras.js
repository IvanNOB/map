import {Router} from 'express';
import db from '../db/database.js';
import {requireAuth,requireRole} from './auth.js';
const router=Router({mergeParams:true});
router.use(requireAuth,requireRole('admin'));
router.use(async(req,res,next)=>{
  const id=Number(req.params.id);
  if(!Number.isSafeInteger(id) || !await db.get('SELECT user_id FROM restaurants WHERE user_id=?',[id])) return res.status(404).json({error:'Restaurante no encontrado'});
  req.partnerId=id; next();
});
router.get('/',async(req,res)=>{
  const profile=await db.get('SELECT hours FROM restaurant_hours WHERE restaurant_id=?',[req.partnerId]);
  const entries=await db.all('SELECT entry_key,kind,title,price,image FROM restaurant_entries WHERE restaurant_id=? ORDER BY created_at DESC,entry_key',[req.partnerId]);
  res.json({hours:profile?.hours || '',entries});
});
router.put('/hours',async(req,res)=>{
  if(typeof req.body?.hours !== 'string' || req.body.hours.length>400) return res.status(400).json({error:'Horario inválido'});
  await db.run('INSERT INTO restaurant_hours(restaurant_id,hours) VALUES (?,?) ON CONFLICT(restaurant_id) DO UPDATE SET hours=excluded.hours',[req.partnerId,req.body.hours.trim()]);
  res.json({ok:true});
});
router.post('/entries',async(req,res)=>{
  const {kind,title,price,image}=req.body;
  if(!['product','story','promotion'].includes(kind) || typeof title!=='string' || !title.trim() || title.length>120)
    return res.status(400).json({error:'Revisa el tipo y el nombre'});
  if(price!=null && (!Number.isSafeInteger(price)||price<0||price>999999999)) return res.status(400).json({error:'Precio inválido'});
  if(image && (typeof image!=='string' || image.length>1600 || !URL.canParse(image) || new URL(image).protocol!=='https:'))
    return res.status(400).json({error:'La foto necesita una dirección HTTPS válida'});
  const key=crypto.randomUUID();
  await db.run('INSERT INTO restaurant_entries(entry_key,restaurant_id,kind,title,price,image) VALUES (?,?,?,?,?,?)',
    [key,req.partnerId,kind,title.trim(),kind==='story'?null:price??null,image||null]);
  res.status(201).json({entry_key:key});
});
router.delete('/entries/:key',async(req,res)=>{
  const result=await db.run('DELETE FROM restaurant_entries WHERE restaurant_id=? AND entry_key=?',[req.partnerId,req.params.key]);
  res.status(result.changes?200:404).json({ok:Boolean(result.changes)});
});
export default router;
