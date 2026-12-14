import {readdirSync,readFileSync,mkdirSync,writeFileSync,renameSync,rmSync} from "node:fs";
import {join,dirname,resolve} from "node:path";
import {fileURLToPath} from "node:url";
import ts from "typescript";
const root=fileURLToPath(new URL("../../../",import.meta.url));
const packages=["packages/db","apps/api"];
const options={target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,isolatedModules:true,esModuleInterop:true,sourceMap:false};
function emit(src,out){
 for(const entry of readdirSync(src,{withFileTypes:true})){
  const input=join(src,entry.name);
  if(entry.isDirectory()){emit(input,join(out,entry.name));continue}
  if(!entry.isFile()||!entry.name.endsWith(".ts")||entry.name.endsWith(".d.ts"))continue;
  const target=join(out,entry.name.replace(/\.ts$/,".js"));
  const result=ts.transpileModule(readFileSync(input,"utf8"),{fileName:input,compilerOptions:options,reportDiagnostics:true});
  if(result.diagnostics?.some(d=>d.category===ts.DiagnosticCategory.Error))throw Error("Runtime compilation failed: "+entry.name);
  mkdirSync(dirname(target),{recursive:true});writeFileSync(target,result.outputText);
 }
}
for(const pkg of packages){
 const dir=resolve(root,pkg),out=join(dir,"dist"),tmp=join(dir,"dist.runtime-tmp");
 rmSync(tmp,{recursive:true,force:true});
 emit(join(dir,"src"),tmp);
 rmSync(out,{recursive:true,force:true});renameSync(tmp,out);
}
console.info("[runtime-build] API and database JavaScript compiled");
