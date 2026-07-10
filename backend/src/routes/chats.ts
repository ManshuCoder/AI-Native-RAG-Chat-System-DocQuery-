import { Router, Response } from "express";
import { prisma } from "../utils/db";
import { AuthenticatedRequest, requireAuth, requireVerification } from "../middleware/auth";
import { generateMockEmbedding } from "../utils/document";
import { z } from "zod";

const chatsRouter = Router();

const chatSessionSchema = z.object({
  title: z.string().min(1, { message: "Session title is required." }).optional(),
});

const messageSchema = z.object({
  content: z.string().min(1, { message: "Message content cannot be empty." }),
});

// Helper: Cosine Similarity between two unit-normalized vectors (simple dot product)
function calculateCosineSimilarity(v1: number[], v2: number[]): number {
  if (v1.length !== v2.length) return 0;
  let dotProduct = 0;
  for (let i = 0; i < v1.length; i++) {
    dotProduct += v1[i] * v2[i];
  }
  return dotProduct;
}

// GET /api/chats/session - List all user conversations
chatsRouter.get("/session", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const sessions = await prisma.chatSession.findMany({
      where: { userId: req.user!.id },
      orderBy: { updatedAt: "desc" },
    });
    res.json({ sessions });
  } catch (error) {
    console.error("List chat sessions error:", error);
    res.status(500).json({ message: "Internal server error." });
  }
});

// POST /api/chats/session - Create a new conversation
chatsRouter.post("/session", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const parseResult = chatSessionSchema.safeParse(req.body);
    const title = parseResult.success && parseResult.data.title
      ? parseResult.data.title
      : "New Conversation";

    const session = await prisma.chatSession.create({
      data: {
        title,
        userId: req.user!.id,
      },
    });

    res.status(201).json({ session });
  } catch (error) {
    console.error("Create chat session error:", error);
    res.status(500).json({ message: "Internal server error." });
  }
});

// GET /api/chats/session/:id - Fetch messages inside a conversation session
chatsRouter.get("/session/:id", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;

    const chatSession = await prisma.chatSession.findFirst({
      where: { id, userId: req.user!.id },
    });

    if (!chatSession) {
      return res.status(404).json({ message: "Conversation not found." });
    }

    const messages = await prisma.chatMessage.findMany({
      where: { chatSessionId: id },
      orderBy: { createdAt: "asc" },
      include: {
        docsUsed: {
          include: {
            document: {
              select: {
                id: true,
                filename: true,
              },
            },
          },
        },
      },
    });

    res.json({ session: chatSession, messages });
  } catch (error) {
    console.error("Fetch conversation messages error:", error);
    res.status(500).json({ message: "Internal server error." });
  }
});

// POST /api/chats/session/:id/message - Post query and run RAG document search
chatsRouter.post("/session/:id/message", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const parseResult = messageSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({ errors: parseResult.error.flatten().fieldErrors });
    }

    const { content } = parseResult.data;

    // 1. Confirm session belongs to user
    const chatSession = await prisma.chatSession.findFirst({
      where: { id, userId: req.user!.id },
    });

    if (!chatSession) {
      return res.status(404).json({ message: "Conversation not found." });
    }

    // 2. Perform Cosine Similarity vector search locally on database chunks
    const messageEmbedding = generateMockEmbedding(content);

    // Fetch active document chunks for the user
    const docCondition: any = {
      deletedAt: null,
    };
    if (req.user!.role === "MEMBER" || req.user!.role === "VIEWER") {
      docCondition.userId = req.user!.id;
    }

    const activeChunks = await prisma.documentChunk.findMany({
      where: {
        document: docCondition,
      },
      include: {
        document: true,
      },
    });

    // Score chunks by vector similarity
    const scoredChunks = activeChunks
      .map((chunk) => {
        const parsedEmbedding = JSON.parse(chunk.embedding) as number[];
        const score = calculateCosineSimilarity(messageEmbedding, parsedEmbedding);
        return { chunk, score };
      })
      // Filter out low scores (threshold 0.1 for mock embeddings)
      .filter((item) => item.score > 0.1)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3); // Top 3 context slices

    // 3. Synthesize context content
    let ragContextText = "";
    const referencedDocIds = new Set<string>();
    const referencedDocDetails: { filename: string; page?: number | null }[] = [];

    if (scoredChunks.length > 0) {
      ragContextText = scoredChunks
        .map((item, idx) => {
          const doc = item.chunk.document;
          referencedDocIds.add(doc.id);
          referencedDocDetails.push({ filename: doc.filename, page: item.chunk.pageNumber });
          return `[Source ${idx + 1}: ${doc.filename} (Page ${item.chunk.pageNumber || "N/A"})]: "${item.chunk.content}"`;
        })
        .join("\n\n");
    }

    // 4. Generate Context-Aware AI Answer
    let aiResponse = "";
    if (scoredChunks.length > 0) {
      aiResponse = `Based on your uploaded document, here is what I found:\n\n`;
      scoredChunks.forEach((item, idx) => {
        const snippet = item.chunk.content.substring(0, 200) + (item.chunk.content.length > 200 ? "..." : "");
        aiResponse += `• From **${item.chunk.document.filename}** (page ${item.chunk.pageNumber || 1}):\n  "${snippet}"\n\n`;
      });
      aiResponse += `Let me know if you would like me to detail other portions of these sources!`;
    } else {
      aiResponse = `I couldn't find any relevant sections in your uploaded documents to answer your question.\n\nHowever, in general terms: to answer "${content}", please make sure your uploaded documents contain detailed notes on this topic, or clarify the query.`;
    }

    // 5. Transaction: Write User message, AI message, and context relationships to DB
    const result = await prisma.$transaction(async (tx) => {
      // A. Save User Message
      const userMsg = await tx.chatMessage.create({
        data: {
          chatSessionId: id,
          role: "USER",
          content,
        },
      });

      // B. Save Assistant Message
      const assistantMsg = await tx.chatMessage.create({
        data: {
          chatSessionId: id,
          role: "ASSISTANT",
          content: aiResponse,
        },
      });

      // C. Update Chat Session updatedAt timestamp
      await tx.chatSession.update({
        where: { id },
        data: { updatedAt: new Date() },
      });

      // D. Insert Document reference relationships
      if (referencedDocIds.size > 0) {
        const relations = Array.from(referencedDocIds).map((docId) => ({
          messageId: assistantMsg.id,
          documentId: docId,
        }));
        await tx.chatMessageDocument.createMany({
          data: relations,
        });
      }

      return { userMsg, assistantMsg };
    });

    // Fetch the assistant message with references for API response
    const finalAssistantMsg = await prisma.chatMessage.findUnique({
      where: { id: result.assistantMsg.id },
      include: {
        docsUsed: {
          include: {
            document: {
              select: {
                id: true,
                filename: true,
              },
            },
          },
        },
      },
    });

    res.status(201).json({
      userMessage: result.userMsg,
      assistantMessage: finalAssistantMsg,
    });
  } catch (error) {
    console.error("Post message RAG error:", error);
    res.status(500).json({ message: "Internal server error." });
  }
});

export { chatsRouter };
