import { Request, Response, NextFunction } from "express";
import { validateSession, SESSION_COOKIE_NAME, SessionUser } from "../utils/auth";

// Extended Request interface for authenticated routes
export interface AuthenticatedRequest extends Request {
  user?: SessionUser;
  sessionId?: string;
}

// Authentication middleware to populate req.user from session cookie
export async function authenticate(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const sessionId = req.cookies[SESSION_COOKIE_NAME];

  if (!sessionId) {
    req.user = undefined;
    req.sessionId = undefined;
    return next();
  }

  try {
    const sessionData = await validateSession(sessionId);
    if (sessionData) {
      req.user = sessionData.user;
      req.sessionId = sessionData.sessionId;
    } else {
      // Clear invalid cookie
      res.clearCookie(SESSION_COOKIE_NAME, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
      });
      req.user = undefined;
      req.sessionId = undefined;
    }
  } catch (error) {
    console.error("Session authentication middleware error:", error);
    req.user = undefined;
    req.sessionId = undefined;
  }
  next();
}

// Route guard requiring login
export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!req.user) {
    return res.status(401).json({ message: "Unauthorized: Access denied." });
  }
  next();
}

// Route guard requiring specific RBAC roles
export function requireRole(allowedRoles: ("OWNER" | "ADMIN" | "MEMBER" | "VIEWER")[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ message: "Unauthorized." });
    }

    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        message: `Forbidden: You do not have permission. Required role: one of [${allowedRoles.join(", ")}]`,
      });
    }

    next();
  };
}

// Route guard requiring email verification before write operations
export function requireVerification(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!req.user) {
    return res.status(401).json({ message: "Unauthorized." });
  }

  if (!req.user.isVerified) {
    return res.status(403).json({
      message: "Forbidden: Your account is unverified. Verification is required for this action.",
    });
  }

  next();
}
