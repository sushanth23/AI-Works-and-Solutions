// 1_ingest_pdf.js
import fs from "fs";
import { GoogleGenAI } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const PDF_PATH = "Amendment to Rabi Drought Declaration.pdf";
const GEN_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
const EMB_MODEL = process.env.GEMINI_EMBED_MODEL || "gemini-embedding-001";

function chunkText(text, chunkSize = 700, overlap = 140) {
  const chunks = [];
  let start = 0;
  let id = 1;
  while (start < text.length) {
    const end = Math.min(start + chunkSize, text.length);
    chunks.push({ chunkId: `CHUNK-${id++}`, text: text.slice(start, end) });
    if (end === text.length) break;
    start += chunkSize - overlap;
  }
  return chunks;
}

async function ingestScannedPdf() {
  console.log(`1. Reading scanned PDF: ${PDF_PATH}...`);
  const pdfBase64 = fs.readFileSync(PDF_PATH).toString("base64");

  console.log(`2. Structuring policy text & tables via ${GEN_MODEL}...`);
  const visionRes = await ai.models.generateContent({
    model: GEN_MODEL,
    contents: [
      {
        role: "user",
        parts: [
          { inlineData: { mimeType: "application/pdf", data: pdfBase64 } },
          {
            text:
              "You are a technical document parser. Convert this scanned Rabi Drought Declaration policy manual into structured Markdown notes for a RAG knowledge base. " +
              "Include every section's key facts, numbers, percentages, dates, indices, and reconstruct Tables 1, 2, 3, 4, and 5 as clean Markdown tables with exact thresholds and drought trigger rules. " +
              "Skip page 1-2 mailing distribution lists and handwritten scribbles."
          }
        ]
      }
    ],
    config: {
      temperature: 0.1,
      maxOutputTokens: 8192
    }
  });

  // DEFENSIVE ARCHITECT CHECK: Inspect candidate & finishReason instead of trusting .text blindly!
  const candidate = visionRes.candidates?.[0];
  console.log(`   -> Model finishReason: ${candidate?.finishReason}`);

  const extractedParts = (candidate?.content?.parts || [])
    .filter((p) => typeof p.text === "string" && !p.thought)
    .map((p) => p.text)
    .join("\n")
    .trim();

  const cleanMarkdown = visionRes.text || extractedParts;

  if (!cleanMarkdown) {
    console.error("FULL RAW RESPONSE FOR DEBUGGING:", JSON.stringify(visionRes, null, 2));
    throw new Error(`No Markdown returned! finishReason was: ${candidate?.finishReason}`);
  }

  fs.writeFileSync("extracted_manual.md", cleanMarkdown, "utf8");
  console.log(`   Saved structured Markdown (${cleanMarkdown.length} chars) -> extracted_manual.md`);

  // STAGE B: Chunking with Overlap
  const chunks = chunkText(cleanMarkdown);
  console.log(`3. Split into ${chunks.length} overlapping chunks.`);

  // STAGE C: Batch Embeddings
  console.log(`4. Generating vector embeddings via ${EMB_MODEL}...`);
  const embRes = await ai.models.embedContent({
    model: EMB_MODEL,
    contents: chunks.map((c) => c.text)
  });

  const vectorStore = chunks.map((chunk, idx) => ({
    ...chunk,
    vector: embRes.embeddings[idx].values
  }));

  fs.writeFileSync("vector_index.json", JSON.stringify(vectorStore));
  console.log(`5. SUCCESS! Saved ${vectorStore.length} vectors -> vector_index.json`);
}

ingestScannedPdf();
