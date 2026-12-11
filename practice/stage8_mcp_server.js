// practice/stage8_mcp_server.js
import fs from "fs";
import { z } from "zod";
import { GoogleGenAI } from "@google/genai";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

if (!process.env.GEMINI_API_KEY) {
  throw new Error("MCP Server missing GEMINI_API_KEY in environment!");
}
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

function dotProduct(vecA, vecB) {
  let sum = 0;
  for (let i = 0; i < vecA.length; i++) {
    sum += vecA[i] * vecB[i];
  }
  return sum;
}

// Java equivalent: @SpringBootApplication / Microservice Container
const server = new McpServer({
  name: "karnataka-water-mcp-service",
  version: "1.0.0"
});

// ============================================================================
// ENDPOINT 1: Policy RAG Vector Search (Java: @PostMapping("/searchPolicy"))
// ============================================================================
server.tool(
  "searchDroughtPolicyManual",
  "Searches the official Rabi Drought Declaration policy manual vector DB for rules, thresholds, cropping situations, and triggers.",
  {
    // Zod DTO Schema == Java @NotNull @JsonPropertyDescription String searchQuery
    searchQuery: z.string().describe("Semantic search query for the policy rule needed")
  },
  async ({ searchQuery }) => {
    // Log to stderr (System.err) so stdout stays 100% pure JSON-RPC!
    console.error(`   [MCP-SERVER PID ${process.pid}] Executing RAG search: "${searchQuery}"`);

    const vectorDb = JSON.parse(fs.readFileSync("my_vector_db.json", "utf8"));
    const qEmb = await ai.models.embedContent({
      model: "gemini-embedding-001",
      contents: searchQuery
    });
    const queryVec = qEmb.embeddings[0].values;

    const top3 = vectorDb
      .map((item) => ({
        chunkId: item.chunkId,
        score: Number(dotProduct(queryVec, item.vector).toFixed(4)),
        text: item.text
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 3);

    // MCP standard response envelope: List<ContentBlock>
    return {
      content: [{ type: "text", text: JSON.stringify(top3) }]
    };
  }
);

// ============================================================================
// ENDPOINT 2: Live Dam Telemetry DAO (Java: @PostMapping("/damTelemetry"))
// ============================================================================
server.tool(
  "getLiveDamTelemetry",
  "Fetches today's live reservoir storage (TMC) and 10-year storage deficit percentage for a Karnataka dam (e.g. 'KRS', 'KABINI').",
  {
    damName: z.string().describe("Short dam identifier in uppercase, e.g. 'KRS' or 'KABINI'")
  },
  async ({ damName }) => {
    console.error(`   [MCP-SERVER PID ${process.pid}] Querying live DB for dam: "${damName}"`);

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

    const record = mockDb[damName.toUpperCase()] || { error: `Unknown dam: ${damName}` };

    return {
      content: [{ type: "text", text: JSON.stringify(record) }]
    };
  }
);

// Start listening over JSON-RPC 2.0 stdio transport
const transport = new StdioServerTransport();
await server.connect(transport);
console.error(`   [MCP-SERVER PID ${process.pid}] Online and awaiting JSON-RPC requests!`);
