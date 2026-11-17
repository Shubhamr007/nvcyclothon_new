const {appendAudit} = require("./adminAudit");
const {permissionsFor} = require("./adminPermissions");
const crypto = require("crypto");
const { UnauthorizedError, ApiError } = require("../errors");
const { issueAdminToken } = require("./security");

const cookieName = (config) =>
  config.environment === "production"
    ? "__Host-nvc_admin_session"
    : "nvc_admin_session";
const cookieOptions = (config) => ({
  httpOnly: true,
  secure: config.environment === "production",
  sameSite: "strict",
  path: "/",
});
const hash = (token) => crypto.createHash("sha256").update(token).digest("hex");
function readSessionCookie(req, config) {
  const prefix = cookieName(config) + "=";
  const part = String(req.headers.cookie || "")
    .split(";")
    .map((s) => s.trim())
    .find((s) => s.startsWith(prefix));
  const token = part?.slice(prefix.length);
  return /^[a-f0-9]{64}$/.test(token || "") ? token : null;
}
function requireSessionOrigin(req, config) {
  if (req.headers["sec-fetch-site"] === "cross-site")
    throw new ApiError(403, "Cross-site session request blocked");
  const origin = req.headers.origin;
  if (origin && !config.allowedOrigins.includes(origin))
    throw new ApiError(403, "Origin is not allowed");
  // Requests from browsers must use JSON; ordinary cross-site forms cannot forge this content type.
  if (!req.is("application/json"))
    throw new ApiError(415, "Session requests must use application/json");
}
async function createBrowserSession(req, res, repository, config, admin) {
  const old = readSessionCookie(req, config);

  const token = crypto.randomBytes(32).toString("hex");
  const expiresAt = new Date(
    Date.now() + config.adminRefreshSessionTtlSeconds * 1000,
  );
  await repository.withTransaction(async () => {
    if (old) await repository.deleteAdminBrowserSession(hash(old));
    await repository.createAdminBrowserSession(hash(token), expiresAt, admin.username);
    await appendAudit(repository,{id:crypto.randomUUID(),actor:admin.username,role:admin.role || 'owner',action:'login',target_ids:[admin.id],before:{},after:{},requestId:req.id || null});
  });
  res.cookie(cookieName(config), token, {
    ...cookieOptions(config),
    maxAge: config.adminRefreshSessionTtlSeconds * 1000,
  });
  return sessionPayload(config, hash(token), admin);
}
function sessionPayload(config, sid, admin) {
  return {
    access_token: issueAdminToken(config, { sid, subject:admin.username }),
    user:{id:admin.id || admin.user_id,username:admin.username,role:admin.role || "owner",permissions:permissionsFor(admin.role || "owner")},
    token_type: "bearer",
    expires_in: config.adminSessionTtlSeconds,
  };
}
async function restoreBrowserSession(req, res, repository, config) {
  const token = readSessionCookie(req, config);
  const session =
    token && (await repository.getAdminBrowserSession(hash(token)));
  const admin = session;
  if (!session || !admin?.active) {
    if (session && token)
      await repository.deleteAdminBrowserSession(hash(token));
    res.clearCookie(cookieName(config), cookieOptions(config));
    throw new UnauthorizedError(
      "Admin session has expired. Please sign in again.",
    );
  }
  return sessionPayload(config, hash(token), admin);
}
async function revokeBrowserSession(req, res, repository, config) {
  const token = readSessionCookie(req, config);
  if (token) {
    const session = await repository.getAdminBrowserSession(hash(token));
    await repository.withTransaction(async()=>{
      await repository.deleteAdminBrowserSession(hash(token));
      if (session) await appendAudit(repository,{id:crypto.randomUUID(),actor:session.username,role:session.role || 'owner',action:'logout',target_ids:[session.user_id],before:{},after:{},requestId:req.id || null});
    });
  }
  res.clearCookie(cookieName(config), cookieOptions(config));
}
module.exports = {
  cookieName,
  readSessionCookie,
  requireSessionOrigin,
  createBrowserSession,
  restoreBrowserSession,
  revokeBrowserSession,
};
