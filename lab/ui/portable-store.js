// The standalone file gets a private SQLite database per opened document.
// This wrapper mirrors the small synchronous API used by createLabStore.
const instance=initSqlJs().then(SQL=>{
  const memory=new SQL.Database();
  const db={
    exec:sql=>memory.exec(sql),
    close:()=>memory.close(),
    prepare(sql){
      const query=(args,all)=>{
        const stmt=memory.prepare(sql);
        try {
          stmt.bind(args);
          if(!all) return stmt.step()?stmt.getAsObject():undefined;
          const result=[];
          while(stmt.step()) result.push(stmt.getAsObject());
          return result;
        } finally {stmt.free()}
      };
      return {
        get:(...args)=>query(args,false),all:(...args)=>query(args,true),
        run(...args) {
          memory.run(sql,args);
          const changes=memory.getRowsModified();
          const lastInsertRowid=memory.exec('SELECT last_insert_rowid()')[0].values[0][0];
          return {changes,lastInsertRowid};
        },
      };
    },
  };
  return createLabStore(db,schema,Date.now,examples);
});
window.portableLab=async function(profile,endpoint,payload) {
  const db=await instance;
  if(endpoint==='track') return db.track(payload.code);
  const session=labProfile(profile);
  if(endpoint==='state') return db.snapshot(session.driverId);
  if(endpoint==='action'||endpoint==='ghosty') return labAction(db,session,payload,endpoint==='ghosty');
  throw Error('Acción desconocida.');
};
