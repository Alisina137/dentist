// Production runtime uses build-time JavaScript, not a TypeScript loader.
// The conditional workspace export selects the matching compiled DB module.
console.info("[startup] loading compiled API");
try{
 await import("../dist/server.js");
}catch(error){
 console.error("[startup] initialization failed",error instanceof Error?error.name:"unknown");
 process.exitCode=1;
}
