// practice/stage4_vector_search.js
import fs from "fs";
import { GoogleGenAI } from "@google/genai";

if (!process.env.GEMINI_API_KEY) {
  throw new Error("Missing GEMINI_API_KEY! Run with: node --env-file=../.env stage4_vector_search.js");
}
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

// Java equivalent: double dotProduct(float[] vecA, float[] vecB)
function dotProduct(vecA, vecB) {
  let sum = 0;
  // TODO 1 (YOUR TURN - 3 lines!):
  // Loop `i` from 0 to vecA.length - 1, and add (vecA[i] * vecB[i]) to `sum`
  for (let i = 0; i < vecA.length; i++) {
    sum += vecA[i] * vecB[i];
  }

  return sum;
}

async function searchVectorDb(userQuestion) {
  // 1. Load pre-computed vectors from disk (0 API calls, ~1 millisecond!)
  const vectorDb = JSON.parse(fs.readFileSync("my_vector_db.json", "utf8"));
  console.log(`Loaded ${vectorDb.length} VectorEntities from my_vector_db.json`);

  // 2. Embed ONLY the user's question (1 lightweight API call)
  const qEmbResponse = await ai.models.embedContent({
    model: "gemini-embedding-001",
    contents: userQuestion
  });
  const queryVec = qEmbResponse.embeddings[0].values;

  // 3. Score every chunk against queryVec
  const scoredChunks = vectorDb.map((item) => ({
    chunkId: item.chunkId,
    text: item.text,
    score: dotProduct(queryVec, item.vector)
  }));

  // TODO 2 (YOUR TURN - 1 or 2 lines!):
  // Sort `scoredChunks` DESCENDING by `score` (highest first) and slice the Top 3 into `top3`!
  const top3 = scoredChunks.sort((a, b) => b.score - a.score).slice(0, 3);

  console.log(`\nQuery: "${userQuestion}"\n`);
  console.log("--- TOP 3 MATCHING CHUNKS FROM YOUR DB ---");
  top3.forEach((c, rank) => {
    console.log(`#${rank + 1} [${c.chunkId}] Score: ${c.score.toFixed(4)}`);
    console.log(`   Preview: ${c.text.replace(/\s+/g, " ").slice(0, 120)}...\n`);
  });
}

searchVectorDb("What percentage deficit in reservoir live storage sets off Drought Trigger-1?");
