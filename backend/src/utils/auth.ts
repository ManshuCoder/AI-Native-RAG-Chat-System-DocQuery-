import bcrypt from "bcryptjs";
import { prisma } from "./db";

export const SESSION_COOKIE_NAME = "docquery_session";
export const SESSION_DURATION_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

export type SessionUser = {
  id: string;
  email: string;
  name: string;
  role: "OWNER" | "ADMIN" | "MEMBER" | "VIEWER";
  isVerified: boolean;
};

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 12);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export async function createSession(userId: string): Promise<string> {
  const expiresAt = new Date(Date.now() + SESSION_DURATION_MS);
  const session = await prisma.session.create({
    data: {
      userId,
      expiresAt,
    },
  });
  return session.id;
}

export async function validateSession(sessionId: string): Promise<{ user: SessionUser; sessionId: string } | null> {
  if (!sessionId) return null;

  const result = await prisma.session.findUnique({
    where: { id: sessionId },
    include: {
      user: true,
    },
  });

  if (!result) return null;

  const { expiresAt, user } = result;

  // Check if session has expired
  if (Date.now() > expiresAt.getTime()) {
    await prisma.session.delete({ where: { id: sessionId } });
    return null;
  }

  // Extend session if it is expiring within 3 days
  if (expiresAt.getTime() - Date.now() < 1000 * 60 * 60 * 24 * 3) {
    const newExpiresAt = new Date(Date.now() + SESSION_DURATION_MS);
    await prisma.session.update({
      where: { id: sessionId },
      data: { expiresAt: newExpiresAt },
    });
  }

  return {
    sessionId,
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role as "OWNER" | "ADMIN" | "MEMBER" | "VIEWER",
      isVerified: user.isVerified,
    },
  };
}

export async function deleteSession(sessionId: string): Promise<void> {
  try {
    await prisma.session.delete({ where: { id: sessionId } });
  } catch (error) {
    // Ignore error if session already deleted or missing
  }
}
