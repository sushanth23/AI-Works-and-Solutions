// practice/stage5_rag_complete.js
import fs from "fs";
import { GoogleGenAI, Type } from "@google/genai";

if (!process.env.GEMINI_API_KEY) {
  throw new Error("Missing GEMINI_API_KEY! Run with: node --env-file=../.env stage5_rag_complete.js");
}
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

function dotProduct(vecA, vecB) {
  let sum = 0;
  for (let i = 0; i < vecA.length; i++) {
    sum += vecA[i] * vecB[i];
  }
  return sum;
}

async function askRagService(userQuestion) {
  // --- PART A: RETRIEVAL (Exact code you wrote in Stage 4!) ---
  const vectorDb = JSON.parse(fs.readFileSync("my_vector_db.json", "utf8"));

  const qEmbResponse = await ai.models.embedContent({
    model: "gemini-embedding-001",
    contents: userQuestion
  });
  const queryVec = qEmbResponse.embeddings[0].values;

  const top3 = vectorDb
    .map((item) => ({
      chunkId: item.chunkId,
      text: item.text,
      score: Number(dotProduct(queryVec, item.vector).toFixed(4))
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  console.log("Retrieved Top 3 Chunk IDs:", top3.map((c) => `${c.chunkId} (${c.score})`));

  // --- PART B: AUGMENTED GENERATION (Prompt + Guardrail + DTO Schema!) ---
  const augmentedPrompt =
    `Retrieved Policy Chunks:\n${JSON.stringify(top3, null, 2)}\n\n` +
    `User Question: ${userQuestion}`;

  const res = await ai.models.generateContent({
    model: "gemini-3.5-flash-lite",
    contents: augmentedPrompt,
    config: {
      temperature: 0.0,
      // TODO 1 (YOUR TURN - 1 string line!):
      // Add `systemInstruction:` telling the AI to answer STRICTLY using Retrieved Policy Chunks,
      // and if the answer is not in the chunks, set foundInPolicy to false and do not guess.
      systemInstruction: "Answer STRICTLY using the Retrieved Policy Chunks. If the answer is missing, set foundInPolicy to false and never guess.",
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          foundInPolicy: { type: Type.BOOLEAN },
          answer: { type: Type.STRING },
          citedChunkIds: {
            type: Type.ARRAY,
            items: { type: Type.STRING }
          }
        },
        required: ["foundInPolicy", "answer", "citedChunkIds"]
      }
    }
  });

  // TODO 2 (YOUR TURN - 1 JS line!):
  // Deserialize `res.text` from a JSON String into a JS object named `ragDto`
  // (Java equivalent: RagResponseDTO ragDto = objectMapper.readValue(res.text, RagResponseDTO.class);)
  // JS syntax hint: const ragDto = JSON.parse(...);
  const ragDto =  JSON.parse(res.text);

  console.log("\n--- RAG SERVICE DTO OUTPUT ---");
  console.log(ragDto);
}

// Allow passing any question from CLI (Java: String args[0]), with a default fallback!
// Note: in Node.js, process.argv[0] is "node", process.argv[1] is "stage5_rag_complete.js", so process.argv[2] is your 1st CLI arg!
const question =
  process.argv[2] ||
  "What percentage deficit in reservoir live storage sets off Drought Trigger-1?";

askRagService(question);
