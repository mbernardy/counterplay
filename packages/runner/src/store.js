import { mkdir, readFile, rename, writeFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

export function runSummary(r) {return {id:r.id,status:r.status,createdAt:r.createdAt||'',finishedAt:r.finishedAt,decisions:r.decisions,stage:r.game.stage,outcome:r.game.outcome,models:r.models,error:r.error,frames:r.frames.length};}

export class Store {
  constructor(directory) { this.directory=resolve(directory); }
  path(kind,id) {
    if(!['runs','players','reports','summaries'].includes(kind)||!/^[a-zA-Z0-9_-]+$/.test(id))throw Error('Invalid storage key');
    return resolve(this.directory,kind,`${id}.json`);
  }
  async get(kind,id) {
    try{return JSON.parse(await readFile(this.path(kind,id),'utf8'));}
    catch(error){if(error.code==='ENOENT')return null;throw error;}
  }
  async put(kind,id,value) {
    await mkdir(resolve(this.directory,kind),{recursive:true});
    const file=this.path(kind,id),temp=`${file}.${randomUUID()}.tmp`;
    await writeFile(temp,JSON.stringify(value),{mode:0o600});await rename(temp,file);
  }
  async list(kind) {
    if(!['runs','players','reports','summaries'].includes(kind))throw Error('Invalid collection');
    try {const names=await readdir(resolve(this.directory,kind));return Promise.all(names.filter(n=>n.endsWith('.json')).map(n=>this.get(kind,n.slice(0,-5))));}
    catch(error){if(error.code==='ENOENT')return [];throw error;}
  }
}
