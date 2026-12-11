// 2_query_rag.js
import fs from "fs";
import { GoogleGenAI, Type } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

function cosineSimilarity(vecA, vecB) {
  let dot = 0, normA = 0, normB = 0;
  for (let i = 0; i < vecA.length; i++) {
    dot += vecA[i] * vecB[i];
    normA += vecA[i] * vecA[i];
    normB += vecB[i] * vecB[i];
  }
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

async function queryManual(question) {
  const vectorStore = JSON.parse(fs.readFileSync("vector_index.json", "utf8"));

  // 1. Embed ONLY the user's question
  const qEmb = await ai.models.embedContent({
    model: "gemini-embedding-001",
    contents: question
  });
  const queryVec = qEmb.embeddings[0].values;

  // 2. Cosine Similarity Search -> Top 3 Chunks
  const ranked = vectorStore
    .map((item) => ({
      chunkId: item.chunkId,
      text: item.text,
      score: Number(cosineSimilarity(queryVec, item.vector).toFixed(4))
    }))
    .sort((a, b) => b.score - a.score);

  const top3 = ranked.slice(0, 3);

  console.log("\n--- TOP 3 RETRIEVED CHUNKS ---");
  top3.forEach((c) =>
    console.log(`[${c.chunkId}] Score: ${c.score} | ${c.text.replace(/\s+/g, " ").slice(0, 85)}...`)
  );

  // 3. Grounded Generation with Strict JSON Schema
  const res = await ai.models.generateContent({
    model: "gemini-3.5-flash-lite",
    contents: `Retrieved Policy Chunks:\n${JSON.stringify(top3, null, 2)}\n\nQuestion: ${question}`,
    config: {
      systemInstruction:
        "You are a Karnataka Drought Monitoring Cell (KSNDMC) Compliance Officer. " +
        "Answer STRICTLY using the Retrieved Policy Chunks. If the answer is not in the chunks, set foundInPolicy to false and do not guess.",
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          foundInPolicy: { type: Type.BOOLEAN },
          answer: { type: Type.STRING },
          citedChunkIds: { type: Type.ARRAY, items: { type: Type.STRING } }
        },
        required: ["foundInPolicy", "answer", "citedChunkIds"]
      }
    }
  });

  console.log("\n--- GROUNDED RAG ANSWER ---");
  console.log(JSON.parse(res.text));
}

const question =
  process.argv[2] ||
  "In surface irrigated canal command areas like KRS Mandya, what reservoir storage deficit sets off Drought Trigger-1?";

queryManual(question);
