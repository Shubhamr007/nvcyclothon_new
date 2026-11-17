const {loadConfig}=require('../src/config');
const {createRepository}=require('../src/db');
const {initAdminAccessSchema}=require('../src/db/adminAccessSchema');
async function main(){
 const config=loadConfig();
 if(config.dbBackend!=='postgres')throw new Error('Admin access migration requires DB_BACKEND=postgres.');
 const repository=createRepository(config);
 try{await initAdminAccessSchema(repository,config);console.log('Admin identity and audit schema updated. Existing data and passwords were preserved.');}
 finally{await repository.close();}
}
main().catch(error=>{console.error('Admin access migration failed:',error.code || error.name);process.exitCode=1;});
