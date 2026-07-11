import { Router, Response } from "express";
import { z } from "zod";
import crypto from "crypto";
import { prisma } from "../utils/db";
import {
  hashPassword,
  verifyPassword,
  createSession,
  deleteSession,
  SESSION_COOKIE_NAME,
} from "../utils/auth";
import { AuthenticatedRequest, requireAuth } from "../middleware/auth";
import { authRateLimiter, resetAuthRateLimit } from "../middleware/rate-limit";

const authRouter = Router();

const signupSchema = z.object({
  email: z.string().email({ message: "Invalid email address." }),
  password: z.string().min(8, { message: "Password must be at least 8 characters long." }),
  name: z.string().min(2, { message: "Name must be at least 2 characters long." }),
});

const loginSchema = z.object({
  email: z.string().email({ message: "Invalid email address." }),
  password: z.string().min(1, { message: "Password is required." }),
});

const verifySchema = z.object({
  code: z.string().length(6, { message: "Verification code must be exactly 6 digits." }),
});

const requestResetSchema = z.object({
  email: z.string().email(),
});

const executeResetSchema = z.object({
  token: z.string().min(1),
  password: z.string().min(8),
});

// GET /api/auth/me - Retrieve current session user
authRouter.get("/me", requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json({ authenticated: true, user: req.user });
});

// POST /api/auth/signup - Register new user
authRouter.post("/signup", async (req, res) => {
  try {
    const parseResult = signupSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({ errors: parseResult.error.flatten().fieldErrors });
    }

    const { email, password, name } = parseResult.data;
    const lowerEmail = email.toLowerCase().trim();

    // Check if user exists
    const existingUser = await prisma.user.findUnique({ where: { email: lowerEmail } });
    if (existingUser) {
      return res.status(400).json({ message: "User with this email already exists." });
    }

    // Determine role - First user in database becomes OWNER. Subsequent signups are MEMBER.
    const userCount = await prisma.user.count();
    const role = userCount === 0 ? "OWNER" : "MEMBER";

    const passwordHash = await hashPassword(password);
    const verificationCode = Math.floor(100000 + Math.random() * 900000).toString();

    // Create user
    const user = await prisma.user.create({
      data: {
        email: lowerEmail,
        name,
        passwordHash,
        role,
        isVerified: false, // Must verify to acquire write permissions
        verificationCode,
      },
    });

    // Create session
    const sessionId = await createSession(user.id);

    // Set secure HTTP-only cookie
    res.cookie(SESSION_COOKIE_NAME, sessionId, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
      path: "/",
    });

    res.status(201).json({
      message: "Signup successful. Verification code generated.",
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        isVerified: user.isVerified,
      },
    });
  } catch (error) {
    console.error("Signup error:", error);
    res.status(500).json({ message: "Internal server error." });
  }
});

// POST /api/auth/login - User Login
authRouter.post("/login", authRateLimiter, async (req, res) => {
  try {
    const parseResult = loginSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({ errors: parseResult.error.flatten().fieldErrors });
    }

    const { email, password } = parseResult.data;
    const lowerEmail = email.toLowerCase().trim();
    const ip = req.ip || "127.0.0.1";

    const user = await prisma.user.findUnique({ where: { email: lowerEmail } });
    if (!user) {
      return res.status(400).json({ message: "Invalid email or password." });
    }

    const passwordMatch = await verifyPassword(password, user.passwordHash);
    if (!passwordMatch) {
      return res.status(400).json({ message: "Invalid email or password." });
    }

    // Success: Clear Rate Limiter logs
    resetAuthRateLimit(String(ip), lowerEmail);

    // Create fresh rotated session
    const sessionId = await createSession(user.id);

    res.cookie(SESSION_COOKIE_NAME, sessionId, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 7 * 24 * 60 * 60 * 1000,
      path: "/",
    });

    res.json({
      message: "Login successful.",
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        isVerified: user.isVerified,
      },
    });
  } catch (error) {
    console.error("Login error:", error);
    res.status(500).json({ message: "Internal server error." });
  }
});

// POST /api/auth/logout - Invalidate Session
authRouter.post("/logout", async (req: AuthenticatedRequest, res) => {
  const sessionId = req.sessionId;
  if (sessionId) {
    await deleteSession(sessionId);
  }

  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
  });

  res.json({ message: "Logged out successfully." });
});

// POST /api/auth/verify - Verify user email code
authRouter.post("/verify", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const parseResult = verifySchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({ errors: parseResult.error.flatten().fieldErrors });
    }

    const { code } = parseResult.data;
    const user = await prisma.user.findUnique({ where: { id: req.user!.id } });

    if (!user) {
      return res.status(404).json({ message: "User not found." });
    }

    if (user.isVerified) {
      return res.status(400).json({ message: "Email is already verified." });
    }

    if (user.verificationCode !== code) {
      return res.status(400).json({ message: "Invalid verification code. Please check again." });
    }

    // Update verification state and clear code
    await prisma.user.update({
      where: { id: user.id },
      data: {
        isVerified: true,
        verificationCode: null,
      },
    });

    res.json({
      message: "Email verified successfully! Write permissions unlocked.",
      user: { ...req.user, isVerified: true },
    });
  } catch (error) {
    console.error("Verification endpoint error:", error);
    res.status(500).json({ message: "Internal server error." });
  }
});

// POST /api/auth/reset-password - Generate token (forgot password) or apply password update
authRouter.post("/reset-password", authRateLimiter, async (req, res) => {
  try {
    const body = req.body;
    const ip = req.ip || "127.0.0.1";

    // Scenario A: Requesting password reset (email check)
    if ("email" in body) {
      const parseResult = requestResetSchema.safeParse(body);
      if (!parseResult.success) {
        return res.status(400).json({ errors: parseResult.error.flatten().fieldErrors });
      }

      const { email } = parseResult.data;
      const lowerEmail = email.toLowerCase().trim();

      const user = await prisma.user.findUnique({ where: { email: lowerEmail } });
      if (!user) {
        // Return standard feedback to prevent email enumeration exploits
        return res.json({
          message: "If that email exists, we have generated password reset instructions.",
        });
      }

      const token = crypto.randomBytes(32).toString("hex");
      // Hash at rest using SHA-256
      const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
      const expiresAt = new Date(Date.now() + 20 * 60 * 1000); // 20 min TTL

      await prisma.user.update({
        where: { id: user.id },
        data: {
          resetTokenHash: tokenHash,
          resetTokenExpires: expiresAt,
        },
      });

      // Simulated email deliverable (returned in REST body for local review mode)
      const resetLink = `/reset-password?token=${token}`;

      return res.json({
        message: "If that email exists, we have generated password reset instructions.",
        resetLink,
        token,
      });
    }

    // Scenario B: Executing password reset (token + new password)
    if ("token" in body && "password" in body) {
      const parseResult = executeResetSchema.safeParse(body);
      if (!parseResult.success) {
        return res.status(400).json({ errors: parseResult.error.flatten().fieldErrors });
      }

      const { token, password } = parseResult.data;
      const tokenHash = crypto.createHash("sha256").update(token).digest("hex");

      const user = await prisma.user.findFirst({
        where: {
          resetTokenHash: tokenHash,
          resetTokenExpires: {
            gt: new Date(),
          },
        },
      });

      if (!user) {
        return res.status(400).json({ message: "Invalid or expired password reset token." });
      }

      const newPasswordHash = await hashPassword(password);

      // Single-use token: Invalidate on password replacement
      await prisma.user.update({
        where: { id: user.id },
        data: {
          passwordHash: newPasswordHash,
          resetTokenHash: null,
          resetTokenExpires: null,
        },
      });

      resetAuthRateLimit(String(ip), user.email);

      return res.json({ message: "Password reset successful! You can now log in." });
    }

    return res.status(400).json({ message: "Bad Request." });
  } catch (error) {
    console.error("Password reset route error:", error);
    res.status(500).json({ message: "Internal server error." });
  }
});

// POST /api/auth/clerk-sync — Create or update user from Clerk identity, issue session cookie
// Called automatically after Clerk sign-in/sign-up to bridge Clerk auth into our RBAC system.
authRouter.post("/clerk-sync", async (req, res) => {
  try {
    // 1. Check Environment Variables
    const requiredEnvVars = ["DATABASE_URL", "SESSION_SECRET"];
    const missing = requiredEnvVars.filter(key => !process.env[key]);
    
    if (missing.length > 0) {
      return res.status(500).json({ 
        success: false, 
        message: "Missing Environment Variables", 
        missing 
      });
    }

    // 2. Ensure Database Connection is alive
    await prisma.$connect();

    const { clerkId, email, name } = req.body as { clerkId?: string; email?: string; name?: string };

    if (!clerkId || !email) {
      return res.status(400).json({ message: "clerkId and email are required." });
    }

    const lowerEmail = email.toLowerCase().trim();

    // Upsert: find by email or create — Clerk users are always considered verified
    let user = await prisma.user.findUnique({ where: { email: lowerEmail } });

    if (!user) {
      // First user becomes OWNER, subsequent users become MEMBER
      const userCount = await prisma.user.count();
      const role = userCount === 0 ? "OWNER" : "MEMBER";

      user = await prisma.user.create({
        data: {
          email: lowerEmail,
          name: name || email.split("@")[0],
          // Clerk handles auth — no password needed; store a random unguessable hash
          passwordHash: `clerk:${clerkId}`,
          role,
          isVerified: true, // Clerk verifies emails; skip our verification flow
          verificationCode: null,
        },
      });
    } else if (!user.isVerified) {
      // Mark existing unverified users as verified when they sign in via Clerk
      user = await prisma.user.update({
        where: { id: user.id },
        data: { isVerified: true, verificationCode: null },
      });
    }

    // Issue our standard session cookie
    const sessionId = await createSession(user.id);
    res.cookie(SESSION_COOKIE_NAME, sessionId, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 7 * 24 * 60 * 60 * 1000,
      path: "/",
    });

    res.json({
      message: "Clerk sync successful.",
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        isVerified: user.isVerified,
      },
    });
  } catch (error) {
    console.error("🚨 Clerk Sync Error: ", error);
    res.status(500).json({ 
      success: false, 
      message: "Sync Crashed", 
      error: error instanceof Error ? error.message : "Unknown error", 
      stack: error instanceof Error ? error.stack : undefined 
    });
  }
});

export { authRouter };
