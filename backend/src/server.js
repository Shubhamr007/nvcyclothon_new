const { buildApplication } = require("./bootstrap");
const { writeDiagnostic, errorDiagnostic } = require("./services/diagnosticLog");
let runtime, server, cleanupTimer;
let shuttingDown = false;
let shutdownCode = 0;

async function shutdown(reason, exitCode = 0) {
  shutdownCode = Math.max(shutdownCode,exitCode);
  if (shuttingDown) return;
  shuttingDown = true;
  clearInterval(cleanupTimer);
  writeDiagnostic(console,"info","process.shutdown",{reason,exit_code:exitCode});
  const forceExit = setTimeout(()=>process.exit(shutdownCode),10000);
  forceExit.unref();
  try {
    if (server) await new Promise((resolve)=>server.close(resolve));
    await runtime?.close();
  } catch (error) {
    writeDiagnostic(console,"error","process.shutdown_failed",errorDiagnostic(error));
    shutdownCode = 1;
  }
  clearTimeout(forceExit);
  process.exit(shutdownCode);
}
function fatal(error,event) {
  writeDiagnostic(console,"error",event,errorDiagnostic(error));
  void shutdown(event,1);
}
process.on("unhandledRejection",(error)=>fatal(error,"process.unhandled_rejection"));
process.on("uncaughtException",(error)=>fatal(error,"process.uncaught_exception"));
process.on("SIGINT",()=>void shutdown("SIGINT"));
process.on("SIGTERM",()=>void shutdown("SIGTERM"));

async function start() {
  runtime = await buildApplication();
  server = runtime.app.listen(runtime.config.port,()=>{
    writeDiagnostic(console,"info","process.started",{port:runtime.config.port,environment:runtime.config.environment,db_backend:runtime.config.dbBackend});
  });
  server.on("error",(error)=>fatal(error,"process.listen_failed"));
  cleanupTimer = setInterval(async()=>{
    try {
      const cleaned=await runtime.repository.cleanupExpiredPendingRegistrations(30);
      if(cleaned.length)writeDiagnostic(console,"info","registration.expired_holds_cleaned",{count:cleaned.length});
    } catch(error) { writeDiagnostic(console,"error","registration.cleanup_failed",errorDiagnostic(error)); }
  },15*60*1000);
}
start().catch((error)=>fatal(error,"process.startup_failed"));
