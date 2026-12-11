// 3_mcp_server.js
import fs from "fs";
import { DatabaseSync } from "node:sqlite";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { GoogleGenAI } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const EMB_MODEL = process.env.GEMINI_EMBED_MODEL || "gemini-embedding-001";

// 1. INITIALIZE SQLITE TELEMETRY DATABASE (Built-in Node v26 node:sqlite!)
const db = new DatabaseSync(":memory:");
db.exec(`
  CREATE TABLE reservoir_october_telemetry (
    reservoir_name TEXT PRIMARY KEY,
    district TEXT,
    command_situation TEXT,
    max_live_capacity_tmc REAL,
    ten_yr_avg_oct_live_tmc REAL,
    current_oct_live_tmc REAL,
    last_updated TEXT
  );

  INSERT INTO reservoir_october_telemetry VALUES
    ('KRS', 'Mandya', 'Situation 2 (Surface irrigated command area)', 45.051, 38.40, 24.10, '2026-10-31'),
    ('Kabini', 'Mysuru', 'Situation 2 (Surface irrigated command area)', 15.670, 13.50, 11.20, '2026-10-31'),
    ('Hemavathi', 'Hassan', 'Situation 2 (Surface irrigated command area)', 35.760, 30.00, 19.50, '2026-10-31'),
    ('Tungabhadra', 'Vijayanagara', 'Situation 2 (Surface irrigated command area)', 100.86, 82.00, 68.50, '2026-10-31');
`);

// 2. LOAD YOUR PERSISTENT KSNDMC VECTOR INDEX
const vectorStore = JSON.parse(fs.readFileSync("vector_index.json", "utf8"));

function cosineSimilarity(vecA, vecB) {
  let dot = 0, normA = 0, normB = 0;
  for (let i = 0; i < vecA.length; i++) {
    dot += vecA[i] * vecB[i];
    normA += vecA[i] * vecA[i];
    normB += vecB[i] * vecB[i];
  }
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

// 3. CREATE OFFICIAL MCP SERVER
const server = new McpServer({
  name: "ksndmc-reservoir-mcp",
  version: "1.0.0"
});

// TOOL 1: Unstructured Policy Search (RAG)
server.tool(
  "search_drought_policy",
  "Searches the official KSNDMC Rabi Drought Declaration Manual for mandatory indicators, percentage thresholds, cropping situations, and timelines.",
  { query: z.string().describe("Semantic search query about drought rules or thresholds") },
  async ({ query }) => {
    const qEmb = await ai.models.embedContent({ model: EMB_MODEL, contents: query });
    const qVec = qEmb.embeddings[0].values;

    const top3 = vectorStore
      .map((c) => ({
        chunkId: c.chunkId,
        score: Number(cosineSimilarity(qVec, c.vector).toFixed(4)),
        text: c.text
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 3);

    return {
      content: [{ type: "text", text: JSON.stringify(top3, null, 2) }]
    };
  }
);

// TOOL 2: Structured SQLite Reservoir Telemetry Lookup
server.tool(
  "get_reservoir_telemetry",
  "Queries SQLite for end-of-October live storage (in TMC), 10-year historical average live storage, and percentage deficit for Karnataka reservoirs (KRS, Kabini, Hemavathi, Tungabhadra, or ALL).",
  {
    reservoirName: z
      .string()
      .describe("Reservoir name such as 'KRS', 'Kabini', 'Hemavathi', 'Tungabhadra', or 'ALL'")
  },
  async ({ reservoirName }) => {
    let rows;
    if (reservoirName.toUpperCase() === "ALL") {
      rows = db.prepare("SELECT * FROM reservoir_october_telemetry").all();
    } else {
      rows = db
        .prepare("SELECT * FROM reservoir_october_telemetry WHERE UPPER(reservoir_name) LIKE UPPER(?)")
        .all(`%${reservoirName}%`);
    }

    // Compute exact deterministic deficit % in SQL/JS (Never let LLMs do mental division if avoidable!)
    const enriched = rows.map((r) => ({
      ...r,
      computed_deficit_pct: Number(
        (((r.ten_yr_avg_oct_live_tmc - r.current_oct_live_tmc) / r.ten_yr_avg_oct_live_tmc) * 100).toFixed(2)
      )
    }));

    return {
      content: [{ type: "text", text: JSON.stringify(enriched, null, 2) }]
    };
  }
);

// Start MCP Server over stdio JSON-RPC transport (note: never console.log to stdout in stdio MCP servers!)
const transport = new StdioServerTransport();
await server.connect(transport);
console.error("[MCP Server] ksndmc-reservoir-mcp running on stdio");
