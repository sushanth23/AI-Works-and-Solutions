// practice/stage3_embed_store.js
import fs from "fs";
import { GoogleGenAI } from "@google/genai";

if (!process.env.GEMINI_API_KEY) {
  throw new Error("Missing GEMINI_API_KEY! Run with: node --env-file=../.env stage3_embed_store.js");
}
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

// Reusable helper (same logic you just wrote in Stage 2!)
function chunkDocument(text, chunkSize = 600, overlap = 100) {
  const chunks = [];
  let start = 0, id = 1;
  while (start < text.length) {
    const end = Math.min(start + chunkSize, text.length);
    chunks.push({ chunkId: `CHUNK-${id++}`, text: text.slice(start, end) });
    if (end === text.length) break;
    start += chunkSize - overlap;
  }
  return chunks;
}

async function buildVectorStore() {
  const markdown = fs.readFileSync("../extracted_manual.md", "utf8");
  const chunks = chunkDocument(markdown, 600, 100);
  console.log(`1. Prepared ${chunks.length} ChunkDTOs.`);

  // TODO 1 (YOUR TURN - 1 line!):
  // Transform `chunks` (array of objects) into `textsToEmbed` (array of strings) using .map()
  const textsToEmbed = chunks.map((c) => c.text)

  // Single Batch HTTPS Request (like JDBC executeBatch!)
  console.log(`2. Sending 1 batch HTTP request for all ${textsToEmbed.length} chunks...`);
  const embResponse = await ai.models.embedContent({
    model: "gemini-embedding-001",
    contents: textsToEmbed
  });

  // Zip each ChunkDTO with its returned float[3072] vector at the same index `idx`
  const vectorEntities = chunks.map((chunk, idx) => ({
    ...chunk,
    // TODO 2 (YOUR TURN - 1 line!):
    // Grab the float array from embResponse.embeddings at position `idx` (property name is `.values`)
    vector: embResponse.embeddings[idx].values
  }));

  console.log(`3. Received ${vectorEntities.length} vectors. Dimension of CHUNK-1:`, vectorEntities[0].vector.length);

  // Persist to disk (Java: objectMapper.writeValue(new File("my_vector_db.json"), vectorEntities))
  fs.writeFileSync("my_vector_db.json", JSON.stringify(vectorEntities));
  console.log("4. Saved my_vector_db.json! Offline Ingestion Phase A COMPLETE!");
}

buildVectorStore();
