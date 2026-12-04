import {createHash} from 'node:crypto';
import {request} from 'node:http';
import {DatabaseSync} from 'node:sqlite';

// The caller validates a disposable local browser-test database before starting either build.
// Compare the complete stored rows. Only changed table names are logged, never staff input.
function snapshot(db){
  const hashes=new Map();
  db.exec('BEGIN');
  try{
    const tables=db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
    for(const {name} of tables){
      const quoted='"'+name.replaceAll('"','""')+'"';
      const rows=db.prepare('SELECT * FROM '+quoted).all();
      const digest=createHash('sha256');
      for(const row of rows.map(r=>JSON.stringify(r)).sort())digest.update(JSON.stringify(row));
      hashes.set(name,digest.digest('hex'));
    }
    return hashes;
  }finally{db.exec('ROLLBACK');}
}

function submit(port,method,path,headers,body){
  return new Promise((resolve,reject)=>{
    const call=request({hostname:'127.0.0.1',port,method,path,headers},res=>{
      const bytes=[];
      res.on('data',chunk=>bytes.push(chunk));
      res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,bytes:Buffer.concat(bytes)}));
      res.on('error',reject);
    });
    call.on('error',reject);
    call.end(body);
  });
}

export async function repeatWrite({dbPath,port,incoming}){
  const chunks=[];
  for await(const part of incoming)chunks.push(part);
  const body=Buffer.concat(chunks);
  const send=()=>submit(port,incoming.method,incoming.url,incoming.headers,body);
  const original=await send();
  if(original.status<200||original.status>=300)return {original};
  const db=new DatabaseSync(dbPath,{readOnly:true});
  try{
    const before=snapshot(db),repeat=await send(),after=snapshot(db);
    const changed=[...new Set([...before.keys(),...after.keys()])].filter(key=>before.get(key)!==after.get(key));
    return {original,duplicateStatus:repeat.status,changed};
  }finally{db.close();}
}
