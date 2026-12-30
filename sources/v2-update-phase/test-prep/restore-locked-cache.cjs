const fs=require('node:fs');
const path=require('node:path');
const { pipeline }=require('node:stream/promises');
const cacache=require('/usr/local/lib/node_modules/npm/node_modules/cacache');

const root=path.resolve(__dirname,'../..');
const stage=path.join(root,'update-phase-offline');
const source='/home/carlos/.npm/_cacache';
const destination=path.join(stage,'cache','_cacache');
const lock=JSON.parse(fs.readFileSync(path.join(root,'madar-v2/package-lock.json'),'utf8'));
const packages=[...new Map(Object.values(lock.packages).filter(p=>p.resolved&&p.integrity)
  .map(p=>[p.resolved,p])).values()];
async function main() {
  fs.mkdirSync(stage,{recursive:true});
  for (const name of ['package.json','package-lock.json']) fs.copyFileSync(path.join(root,'madar-v2',name),path.join(stage,name));
  let next=0,copied=0,missing=0;
  async function worker() {
    while (next<packages.length) {
      const p=packages[next++], key='make-fetch-happen:request-cache:'+p.resolved;
      const info=await cacache.get.info(source,key);
      if (!info || info.integrity!==p.integrity) {missing++;continue;}
      const write=cacache.put.stream(destination,key,{metadata:info.metadata,integrity:p.integrity});
      await pipeline(cacache.get.stream(source,key),write);
      copied++;
    }
  }
  await Promise.all(Array.from({length:8},worker));
  console.log(JSON.stringify({locked:packages.length,copied,missing}));
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
