// practice/stage6_tool_call.js
import { GoogleGenAI, Type } from "@google/genai";

if (!process.env.GEMINI_API_KEY) {
  throw new Error("Missing GEMINI_API_KEY! Run with: node --env-file=../.env stage6_tool_call.js");
}
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

// 1. LOCAL DAO IMPLEMENTATION (Lives securely inside YOUR server/VPC — Gemini never sees this code)
// Java equivalent: class KrsTelemetryDaoImpl implements KrsTelemetryDao
function getLiveDamTelemetry(damName) {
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

// 2. INTERFACE CONTRACT / METADATA (Only this JSON schema is sent to Gemini)
// Java equivalent: public interface KrsTelemetryDao { DamReading getLiveDamTelemetry(String damName); }
const getLiveDamTelemetryDeclaration = {
  name: "getLiveDamTelemetry",
  description:
    "Fetches today's live reservoir storage (in TMC) and 10-year storage deficit percentage for a Karnataka dam.",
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
};

async function runFullToolHandshake() {
  const userPrompt =
    "Check today's live storage deficit at Krishna Raja Sagara (KRS) dam and report the exact numbers.";
  console.log("1. User Prompt:\n  ", userPrompt);

  // ============================================================================
  // HOP 1: Send User Prompt + Tool Interface Declaration to Gemini
  // ============================================================================
  const hop1Response = await ai.models.generateContent({
    model: "gemini-3.5-flash-lite",
    contents: userPrompt,
    config: {
      temperature: 0.0,
      tools: [{ functionDeclarations: [getLiveDamTelemetryDeclaration] }]
    }
  });

  console.log("\n2. HOP 1 — What Gemini Returned:");
  console.log("   hop1Response.text:         ", hop1Response.text);
  console.log("   hop1Response.functionCalls:", hop1Response.functionCalls);

  // Safety check: Did Gemini ask to invoke a tool?
  if (!hop1Response.functionCalls || hop1Response.functionCalls.length === 0) {
    console.log("Model answered directly without calling a tool:", hop1Response.text);
    return;
  }

  // ============================================================================
  // LOCAL EXECUTION: Run our own DAO method inside our server!
  // ============================================================================
  const callDto = hop1Response.functionCalls[0];
  let daoResult;

  if (callDto.name === "getLiveDamTelemetry") {
    daoResult = getLiveDamTelemetry(callDto.args.damName);
  } else {
    daoResult = { error: `Unsupported tool: ${callDto.name}` };
  }

  console.log("\n3. LOCAL DAO EXECUTED ON OUR SERVER:");
  console.log("  ", daoResult);

  // ============================================================================
  // HOP 2: Send [User Prompt, Model's FunctionCall, Our FunctionResponse] back!
  // ============================================================================
  const hop2Response = await ai.models.generateContent({
    model: "gemini-3.5-flash-lite",
    contents: [
      // Turn 1: Original User Prompt
      { role: "user", parts: [{ text: userPrompt }] },

      // Turn 2: Echo back Gemini's exact Hop 1 candidate content (contains the functionCall part)
      hop1Response.candidates[0].content,

      // Turn 3: Hand Gemini our DAO return payload wrapped in a `functionResponse` Part
      {
        role: "user",
        parts: [
          {
            functionResponse: {
              name: callDto.name,
              response: { result: daoResult }
            }
          }
        ]
      }
    ],
    config: {
      temperature: 0.0,
      tools: [{ functionDeclarations: [getLiveDamTelemetryDeclaration] }]
    }
  });

  console.log("\n4. HOP 2 — FINAL GROUNDED ANSWER FROM GEMINI:");
  console.log("  ", hop2Response.text);
}

runFullToolHandshake();
