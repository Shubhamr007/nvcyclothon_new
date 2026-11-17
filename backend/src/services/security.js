const {permissionsFor} = require("./adminPermissions");
const crypto = require("crypto");
const { UnauthorizedError } = require("../errors");

function base64UrlEncode(input) {
  return Buffer.from(input).toString("base64url");
}

function safeCompare(left, right) {
  const a = Buffer.from(String(left));
  const b = Buffer.from(String(right));
  if (a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

function issueScopedToken({ scope, expiresInSeconds, secret, claims = {} }) {
  const payload = {
    scope,
    exp: Math.floor(Date.now() / 1000) + expiresInSeconds,
    ...claims,
  };
  const encoded = base64UrlEncode(JSON.stringify(payload));
  const signature = crypto
    .createHmac("sha256", secret)
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${signature}`;
}

function verifyScopedToken(token, { expectedScope, secret, errorMessage }) {
  const parts = String(token || "").split(".");
  const [encoded, providedSignature] = parts;
  if (parts.length !== 2 || !/^[A-Za-z0-9_-]+$/.test(encoded || '') || !/^[A-Za-z0-9_-]{43}$/.test(providedSignature || '')) {
    throw new UnauthorizedError(errorMessage);
  }

  const expectedSignature = crypto
    .createHmac("sha256", secret)
    .update(encoded)
    .digest("base64url");

  if (!safeCompare(providedSignature, expectedSignature)) {
    throw new UnauthorizedError(errorMessage);
  }

  let payload;
  try {
    payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
  } catch {
    throw new UnauthorizedError(errorMessage);
  }

  if (
    payload.scope !== expectedScope ||
    typeof payload.exp !== "number" ||
    payload.exp < Math.floor(Date.now() / 1000)
  ) {
    throw new UnauthorizedError(errorMessage);
  }

  return payload;
}

function issueAdminToken(config, claims = {}) {
  return issueScopedToken({
    scope: "admin",
    expiresInSeconds: config.adminSessionTtlSeconds,
    secret: config.adminTokenSecret,
    claims: { subject: "admin", ...claims },
  });
}

function issueAdminRefreshToken(config) {
  return issueScopedToken({
    scope: "admin_refresh",
    expiresInSeconds: config.adminRefreshSessionTtlSeconds,
    secret: config.adminRefreshTokenSecret,
    claims: { subject: "admin" },
  });
}

function verifyAdminToken(token, config) {
  return verifyScopedToken(token, {
    expectedScope: "admin",
    secret: config.adminTokenSecret,
    errorMessage: "Invalid or expired admin session",
  });
}

function verifyAdminRefreshToken(token, config) {
  return verifyScopedToken(token, {
    expectedScope: "admin_refresh",
    secret: config.adminRefreshTokenSecret,
    errorMessage: "Invalid or expired admin refresh session",
  });
}

function issueVolunteerToken(config, { volunteerId = null, volunteerName }) {
  const resolvedName = String(volunteerName || "Volunteer").trim() || "Volunteer";
  return issueScopedToken({
    scope: "volunteer_checkin",
    expiresInSeconds: config.volunteerSessionTtlSeconds,
    secret: config.volunteerTokenSecret,
    claims: {
      volunteer_name: resolvedName,
      ...(volunteerId ? { volunteer_id: String(volunteerId).trim().toLowerCase() } : {}),
    },
  });
}

function verifyVolunteerToken(token, config) {
  return verifyScopedToken(token, {
    expectedScope: "volunteer_checkin",
    secret: config.volunteerTokenSecret,
    errorMessage: "Invalid or expired volunteer session",
  });
}

function requireAdmin(config, repository) {
  return async (req, _res, next) => {
    try {
      const authorization = req.header("authorization") || "";
      const [scheme, bearerToken] = authorization.split(" ");
      const token =
        (scheme || "").toLowerCase() === "bearer" && bearerToken
          ? bearerToken
          : null;

      if (!token) {
        throw new UnauthorizedError("Admin authentication is required");
      }
      req.adminSession = verifyAdminToken(token, config);
      const session = req.adminSession;
      let account;
      if (session.sid) {
        account = await repository.getAdminBrowserSession(session.sid);
        if (!account?.active || account.username !== session.subject) throw new UnauthorizedError("Admin session has ended. Please sign in again.");
      } else {
        // Preserve test/development service fixtures only; production requires revocable sessions.
        if (config.environment === 'production') throw new UnauthorizedError("Sign in again to start a browser session.");
        account = await repository.getAdminUser(session.subject || config.adminUsername);
        if (!account?.active) throw new UnauthorizedError("Admin account is inactive.");
      }
      req.adminSession = {...session,subject:account.username,user_id:account.id || account.user_id,
        role:account.role || 'owner',permissions:permissionsFor(account.role || 'owner')};
      next();
    } catch (error) {
      next(error);
    }
  };
}

function requireVolunteer(config, repository) {
  return async (req, _res, next) => {
    try {
      const authorization = req.header("authorization") || "";
      const [scheme, token] = authorization.split(" ");
      if ((scheme || "").toLowerCase() !== "bearer" || !token) {
        throw new UnauthorizedError("Volunteer authentication is required");
      }
      const payload = verifyVolunteerToken(token, config);
      // Tokens issued for administrator-managed volunteers carry their stable
      // volunteer ID. Confirming the account is still active lets an admin
      // revoke an already-issued race-day token immediately.
      if (payload.volunteer_id) {
        const account = await repository.getVolunteerAccount(payload.volunteer_id);
        if (!account || !account.active) {
          throw new UnauthorizedError("Volunteer session is no longer active");
        }
        payload.volunteer_name = account.display_name;
      }
      req.volunteerSession = payload;
      next();
    } catch (error) {
      next(error);
    }
  };
}

module.exports = {
  safeCompare,
  issueAdminToken,
  issueAdminRefreshToken,
  verifyAdminToken,
  verifyAdminRefreshToken,
  issueVolunteerToken,
  verifyVolunteerToken,
  requireAdmin,
  requireVolunteer,
};
