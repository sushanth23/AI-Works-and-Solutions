// practice/stage7_autonomous_agent.js
import fs from "fs";
import { GoogleGenAI, Type } from "@google/genai";

if (!process.env.GEMINI_API_KEY) {
  throw new Error("Missing GEMINI_API_KEY! Run with: node --env-file=../.env stage7_autonomous_agent.js");
}
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

// ============================================================================
// 1. LOCAL SERVICE / DAO IMPLEMENTATIONS (Private inside our VPC)
// ============================================================================

function dotProduct(vecA, vecB) {
  let sum = 0;
  for (let i = 0; i < vecA.length; i++) {
    sum += vecA[i] * vecB[i];
  }
  return sum;
}

// DAO 1: Your exact Stage 4 Vector Search against my_vector_db.json
async function searchDroughtPolicyManual({ searchQuery }) {
  const vectorDb = JSON.parse(fs.readFileSync("my_vector_db.json", "utf8"));
  const qEmb = await ai.models.embedContent({
    model: "gemini-embedding-001",
    contents: searchQuery
  });
  const queryVec = qEmb.embeddings[0].values;

  return vectorDb
    .map((item) => ({
      chunkId: item.chunkId,
      score: Number(dotProduct(queryVec, item.vector).toFixed(4)),
      text: item.text
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);
}

// DAO 2: Your exact Stage 6 Live Telemetry Lookup
async function getLiveDamTelemetry({ damName }) {
  const mockDb = {
    KRS: {
      damName: "KRS",
      observedDate: "2026-12-09",
      liveStorageTmc: 28.4,
      tenYearAvgTmc: 43.5,
      deficitPercent: 34.7
    },
    KABINI: {
      damName: "KABINI",
      observedDate: "2026-12-09",
      liveStorageTmc: 14.1,
      tenYearAvgTmc: 15.8,
      deficitPercent: 10.8
    }
  };
  return mockDb[damName.toUpperCase()] || { error: `Unknown dam: ${damName}` };
}

// Java Strategy Pattern: Map<String, ToolHandler> toolRegistry
const toolRegistry = {
  searchDroughtPolicyManual,
  getLiveDamTelemetry
};

// ============================================================================
// 2. INTERFACE DECLARATIONS ADVERTISED TO GEMINI
// ============================================================================
const toolDeclarations = [
  {
    name: "searchDroughtPolicyManual",
    description:
      "Searches the official Rabi Drought Declaration policy manual vector DB for official rules, thresholds, cropping situations, and triggers.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        searchQuery: {
          type: Type.STRING,
          description: "Semantic search query for the policy rule needed"
        }
      },
      required: ["searchQuery"]
    }
  },
  {
    name: "getLiveDamTelemetry",
    description:
      "Fetches today's live reservoir storage (TMC) and 10-year storage deficit percentage for a Karnataka dam (e.g. 'KRS', 'KABINI').",
    parameters: {
      type: Type.OBJECT,
      properties: {
        damName: {
          type: Type.STRING,
          description: "Short dam identifier in uppercase, e.g. 'KRS' or 'KABINI'"
        }
      },
      required: ["damName"]
    }
  }
];

// ============================================================================
// 3. THE AUTONOMOUS AGENT LOOP (Java: while (turn < MAX_TURNS))
// ============================================================================
async function runAgent(userGoal) {
  console.log("USER GOAL:\n ", userGoal, "\n");

  // Stateful conversation history across hops (Java: List<Content> history = new ArrayList<>())
  const history = [{ role: "user", parts: [{ text: userGoal }] }];

  const MAX_HOPS = 5; // Guard against infinite loops!
  for (let hop = 1; hop <= MAX_HOPS; hop++) {
    console.log(`--- [AGENT HOP ${hop}] Calling Gemini... ---`);

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash-lite",
      contents: history,
      config: {
        temperature: 0.0,
        systemInstruction:
          "You are a Karnataka Water Resources Compliance Agent. " +
          "NEVER guess policy thresholds or live dam numbers. Always call searchDroughtPolicyManual " +
          "to verify official rules (and cite chunkId) and call getLiveDamTelemetry for live dam readings.",
        tools: [{ functionDeclarations: toolDeclarations }]
      }
    });

    // Check if Gemini requested any tool calls in this hop
    const calls = response.functionCalls;
    if (!calls || calls.length === 0) {
      console.log(`\n=== FINAL AUTONOMOUS VERDICT (Completed in ${hop} hops) ===\n`);
      console.log(response.text);
      return;
    }

    // 1. Append Gemini's tool-call turn to conversation history
    history.push(response.candidates[0].content);

    // 2. Execute ALL requested tool calls locally and collect functionResponse parts
    const responseParts = [];
    for (const call of calls) {
      console.log(`   -> Gemini invoked: ${call.name}(${JSON.stringify(call.args)})`);
      const handler = toolRegistry[call.name];
      const result = handler
        ? await handler(call.args)
        : { error: `Unknown tool: ${call.name}` };

      responseParts.push({
        functionResponse: {
          name: call.name,
          response: { result }
        }
      });
    }

    // 3. Push all tool results back as a single "user" turn for the next loop iteration!
    history.push({ role: "user", parts: responseParts });
  }

  throw new Error("Max agent hops exceeded!");
}

const goal =
  process.argv[2] ||
  "Check both KRS and KABINI dams today against the official Surface Irrigated reservoir storage Drought Trigger-1 rule. Tell me which dam triggers drought, cite the exact policy chunkId, and show the numbers.";

runAgent(goal);
