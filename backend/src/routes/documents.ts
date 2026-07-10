import { Router, Response } from "express";
import { prisma } from "../utils/db";
import { uploadMiddleware } from "../middleware/upload";
import { AuthenticatedRequest, requireAuth, requireVerification } from "../middleware/auth";
import { extractTextFromFile, chunkText, generateMockEmbedding } from "../utils/document";
import fs from "fs";

const documentsRouter = Router();

// Asynchronous Document Chunking Worker
async function processDocumentInBackground(docId: string, path: string, mime: string) {
  try {
    const rawText = await extractTextFromFile(path, mime);
    const chunks = chunkText(rawText);

    // Prepare chunk records
    const chunkData = chunks.map((content, idx) => ({
      documentId: docId,
      content,
      pageNumber: idx + 1,
      embedding: JSON.stringify(generateMockEmbedding(content)),
    }));

    // Save chunks & mark ready inside a transaction
    await prisma.$transaction(async (tx) => {
      if (chunkData.length > 0) {
        await tx.documentChunk.createMany({
          data: chunkData,
        });
      }
      await tx.document.update({
        where: { id: docId },
        data: {
          status: "READY",
          content: rawText,
        },
      });
    });
  } catch (error) {
    console.error(`[Background Processing Error] Document ${docId}:`, error);
    await prisma.document.update({
      where: { id: docId },
      data: { status: "FAILED" },
    }).catch(() => {});
  } finally {
    // Delete file from disk once parsed and saved to Database
    if (fs.existsSync(path)) {
      fs.unlinkSync(path);
    }
  }
}

// POST /api/documents/upload - Upload a single document
documentsRouter.post(
  "/upload",
  requireAuth,
  requireVerification,
  uploadMiddleware.single("file"),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const file = req.file;
      if (!file) {
        return res.status(400).json({ message: "No file uploaded." });
      }

      // Create Document DB record in PROCESSING state
      const doc = await prisma.document.create({
        data: {
          filename: file.originalname,
          fileKey: file.filename,
          mimeType: file.mimetype,
          size: file.size,
          status: "PROCESSING",
          userId: req.user!.id,
        },
      });

      // Spawn background parser worker immediately (non-blocking)
      processDocumentInBackground(doc.id, file.path, file.mimetype);

      res.status(202).json({
        message: "Document upload received. Processing has started in the background.",
        document: doc,
      });
    } catch (error) {
      console.error("Document upload route error:", error);
      // Clean up file if route crashed after upload
      if (req.file && fs.existsSync(req.file.path)) {
        fs.unlinkSync(req.file.path);
      }
      res.status(500).json({ message: "Internal server error." });
    }
  }
);

// GET /api/documents - Fetch uploaded documents
documentsRouter.get("/", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const search = req.query.search as string;

    const whereCondition: any = {
      deletedAt: null,
    };

    // If member, they can only see their own documents. Admins/owners see all documents.
    if (req.user!.role === "MEMBER" || req.user!.role === "VIEWER") {
      whereCondition.userId = req.user!.id;
    }

    if (search) {
      whereCondition.filename = {
        contains: search,
        mode: "insensitive",
      };
    }

    const docs = await prisma.document.findMany({
      where: whereCondition,
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    res.json({ documents: docs });
  } catch (error) {
    console.error("Fetch documents route error:", error);
    res.status(500).json({ message: "Internal server error." });
  }
});

// DELETE /api/documents/:id - Soft-delete a document
documentsRouter.delete("/:id", requireAuth, requireVerification, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;

    const doc = await prisma.document.findUnique({ where: { id } });
    if (!doc || doc.deletedAt) {
      return res.status(404).json({ message: "Document not found." });
    }

    // Role Guard: Member can only delete their own documents. Admin/Owner can delete any.
    if (req.user!.role === "MEMBER" && doc.userId !== req.user!.id) {
      return res.status(403).json({ message: "Forbidden: You cannot delete another user's document." });
    }

    // Mark as soft deleted
    const deletedDoc = await prisma.document.update({
      where: { id },
      data: {
        deletedAt: new Date(),
      },
    });

    res.json({
      message: "Document deleted successfully.",
      document: deletedDoc,
    });
  } catch (error) {
    console.error("Delete document route error:", error);
    res.status(500).json({ message: "Internal server error." });
  }
});

export { documentsRouter };
