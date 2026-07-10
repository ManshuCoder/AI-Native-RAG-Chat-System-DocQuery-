import fs from "fs";
import pdfParse from "pdf-parse";

// Deterministic mock embedding generator (generates normalized 1536-dim vector)
export function generateMockEmbedding(text: string): number[] {
  const dimensions = 1536;
  const vector = new Array(dimensions).fill(0);
  
  // Calculate frequencies of word characters
  const cleanText = text.toLowerCase().replace(/[^a-z0-9]/g, "");
  
  for (let i = 0; i < cleanText.length; i++) {
    const charCode = cleanText.charCodeAt(i);
    // Simple hash to map character code + position to a dimension index
    const index = (charCode * (i + 1)) % dimensions;
    vector[index] += 1;
  }
  
  // If the text was empty, fill with random values to prevent division by zero
  let magnitude = 0;
  for (let i = 0; i < dimensions; i++) {
    magnitude += vector[i] * vector[i];
  }
  
  if (magnitude === 0) {
    for (let i = 0; i < dimensions; i++) {
      vector[i] = Math.sin(i) * 0.5 + 0.5;
      magnitude += vector[i] * vector[i];
    }
  }
  
  // Normalize vector to unit length (length = 1.0) so dot product equals cosine similarity
  const len = Math.sqrt(magnitude);
  for (let i = 0; i < dimensions; i++) {
    vector[i] = vector[i] / len;
  }
  
  return vector;
}

// Splits raw text into chunks of given size with overlap
export function chunkText(text: string, chunkSize = 800, overlap = 150): string[] {
  const chunks: string[] = [];
  let index = 0;

  while (index < text.length) {
    // Slice chunk
    const chunk = text.slice(index, index + chunkSize).trim();
    if (chunk.length > 50) { // skip tiny fragmented chunks
      chunks.push(chunk);
    }
    
    // Shift index forward by chunkSize - overlap
    index += chunkSize - overlap;
  }

  // If no chunks were made, push the whole text if non-empty
  if (chunks.length === 0 && text.trim().length > 0) {
    chunks.push(text.trim());
  }

  return chunks;
}

// Extract raw text from file path based on MIME type
export async function extractTextFromFile(filePath: string, mimeType: string): Promise<string> {
  if (mimeType === "text/plain") {
    return fs.readFileSync(filePath, "utf-8");
  } else if (mimeType === "application/pdf") {
    const dataBuffer = fs.readFileSync(filePath);
    const parsedData = await pdfParse(dataBuffer);
    return parsedData.text;
  } else {
    throw new Error(`Unsupported MIME type: ${mimeType}`);
  }
}
