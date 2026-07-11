import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import dotenv from "dotenv";
import { prisma } from "./utils/db";

// Load environment variables
dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

// Configure CORS to allow our Vite client (port 5173 by default)
const allowedOrigins = [
  'http://localhost:5173',
  'https://ai-native-rag-chat-system-doc-query.vercel.app',
  'https://ai-native-rag-chat-system-doc-query-gilt.vercel.app'
];

app.use(
  cors({
    origin: allowedOrigins,
    credentials: true,
  })
);
app.options('*', cors({ origin: allowedOrigins, credentials: true }));

app.use(express.json());
app.use(cookieParser());

// Session verification middleware
import { authenticate } from "./middleware/auth";
import { authRouter } from "./routes/auth";
app.use(authenticate);

// Mount API routers
app.use("/api/auth", authRouter);

import { documentsRouter } from "./routes/documents";
app.use("/api/documents", documentsRouter);

import { chatsRouter } from "./routes/chats";
app.use("/api/chats", chatsRouter);

// Base health check endpoint
app.get("/api/health", async (req, res) => {
  try {
    // Basic ping to verify database connection
    await prisma.$queryRaw`SELECT 1`;
    res.json({
      status: "OK",
      service: "DocQuery API",
      database: "Connected",
      timestamp: new Date(),
    });
  } catch (error) {
    console.error("Database connection check failed:", error);
    res.status(500).json({
      status: "ERROR",
      service: "DocQuery API",
      database: "Connection Failed",
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

// Boot server
app.listen(PORT, () => {
  console.log(`[Server]: DocQuery API running on http://localhost:${PORT}`);
});
