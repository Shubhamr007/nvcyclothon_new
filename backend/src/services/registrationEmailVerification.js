const crypto = require('crypto');
const { ValidationError } = require('../errors');
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const emailHash = email => hash(String(email).trim().toLowerCase());
const codeHash = (config, id, code) => crypto.createHmac('sha256', config.adminTokenSecret).update(`registration-email:${id}:${code}`).digest('hex');
const verificationSchema = `CREATE TABLE IF NOT EXISTS registration_email_verifications (
  id UUID PRIMARY KEY, email_hash CHAR(64) NOT NULL, code_hash CHAR(64) NOT NULL,
  proof_hash CHAR(64), attempts INTEGER NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ NOT NULL, verified_at TIMESTAMPTZ, consumed_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS registration_email_verification_proof_idx
ON registration_email_verifications(proof_hash) WHERE proof_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS registration_email_verification_expiry_idx ON registration_email_verifications(expires_at);`;

async function createChallenge(repository, config, email) {
  const id = crypto.randomUUID(), code = String(crypto.randomInt(100000, 1000000));
  const entry = { id, email_hash: emailHash(email), code_hash: codeHash(config,id,code), proof_hash:null,
    attempts:0, expires_at:new Date(Date.now()+10*60*1000).toISOString(), verified_at:null, consumed_at:null };
  if (repository.pool) {
    await repository.pool.query('DELETE FROM registration_email_verifications WHERE expires_at < NOW()', []);
    await repository.pool.query('INSERT INTO registration_email_verifications (id,email_hash,code_hash,expires_at) VALUES ($1,$2,$3,$4)', [id,entry.email_hash,entry.code_hash,entry.expires_at]);
  } else {
    repository.tables.registration_email_verifications = (repository.tables.registration_email_verifications || []).filter(row=>Date.parse(row.expires_at)>Date.now());
    repository.tables.registration_email_verifications.push(entry);
  }
  return {id,code};
}
async function invalidateChallenge(repository,id) {
  if (repository.pool) await repository.pool.query('DELETE FROM registration_email_verifications WHERE id=$1',[id]);
  else repository.tables.registration_email_verifications = repository.tables.registration_email_verifications.filter(row=>row.id!==id);
}
async function verifyChallenge(repository,config,{challenge_id,email,code}) {
  const proof = crypto.randomBytes(32).toString('hex');
  const result = await repository.withTransaction(async client=>{
    const row = repository.pool
      ? (await client.query('SELECT * FROM registration_email_verifications WHERE id=$1 FOR UPDATE',[challenge_id])).rows[0]
      : repository.tables.registration_email_verifications?.find(item=>item.id===challenge_id);
    if (!row || row.consumed_at || row.verified_at || Date.parse(row.expires_at)<=Date.now() || row.attempts>=5 || row.email_hash!==emailHash(email)) return false;
    const correct = crypto.timingSafeEqual(Buffer.from(row.code_hash,'hex'),Buffer.from(codeHash(config,challenge_id,code),'hex'));
    if (repository.pool) await client.query('UPDATE registration_email_verifications SET attempts=attempts+1, proof_hash=$2, verified_at=$3 WHERE id=$1',[challenge_id,correct?hash(proof):null,correct?new Date():null]);
    else { row.attempts++; if(correct){row.proof_hash=hash(proof);row.verified_at=new Date().toISOString();} }
    return correct ? Math.max(1, Math.floor((Date.parse(row.expires_at)-Date.now())/1000)) : false;
  });
  // Throw AFTER committing the failed attempt, so rollback cannot reset the budget.
  if (!result) throw new ValidationError('The code is incorrect, expired or already used. Check it or request a new code.', 'EMAIL_CODE_INVALID');
  return {verification_token:proof,expires_in:result};
}
async function consumeVerification(repository,token,email) {
  if (!/^[a-f0-9]{64}$/.test(token || '')) throw new ValidationError('Verify your email address before continuing to payment.', 'EMAIL_VERIFICATION_REQUIRED');
  let consumed;
  if (repository.pool) {
    const result=await repository.pool.query(`UPDATE registration_email_verifications SET consumed_at=NOW()
      WHERE proof_hash=$1 AND email_hash=$2 AND verified_at IS NOT NULL AND consumed_at IS NULL AND expires_at>NOW() RETURNING id`,[hash(token),emailHash(email)]);
    consumed=result.rows.length>0;
  } else {
    const row=repository.tables.registration_email_verifications?.find(item=>item.proof_hash===hash(token)&&item.email_hash===emailHash(email)&&item.verified_at&&!item.consumed_at&&Date.parse(item.expires_at)>Date.now());
    if(row){row.consumed_at=new Date().toISOString();consumed=true;}
  }
  if(!consumed) throw new ValidationError('Email verification expired or does not match this email. Please verify again.', 'EMAIL_VERIFICATION_REQUIRED');
}
module.exports={verificationSchema,createChallenge,invalidateChallenge,verifyChallenge,consumeVerification,emailHash};
