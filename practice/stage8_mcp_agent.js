// practice/stage8_mcp_agent.js
import { GoogleGenAI } from "@google/genai";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

if (!process.env.GEMINI_API_KEY) {
  throw new Error("Missing GEMINI_API_KEY! Run with: node --env-file=../.env stage8_mcp_agent.js");
}
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

async function runMcpAgent(userGoal) {
  console.log(`[AGENT-CLIENT PID ${process.pid}] Starting up...`);

  // 1. Spawn & connect to the standalone MCP Server microservice over JSON-RPC stdio
  const transport = new StdioClientTransport({
    command: "node",
    args: ["stage8_mcp_server.js"],
    env: { ...process.env } // Pass GEMINI_API_KEY through to the child server process
  });

  const mcpClient = new Client(
    { name: "krs-gemini-agent-client", version: "1.0.0" },
    { capabilities: {} }
  );

  await mcpClient.connect(transport);

  try {
    // 2. DYNAMIC SERVICE DISCOVERY (Like Swagger/OpenAPI GET /v3/api-docs!)
    // Notice we did NOT hardcode ANY tool schemas in this file!
    const { tools: mcpTools } = await mcpClient.listTools();
    console.log(
      `[AGENT-CLIENT PID ${process.pid}] Dynamically discovered ${mcpTools.length} tools from MCP Server:`,
      mcpTools.map((t) => t.name)
    );

    // Adapt MCP's JSON Schema format (`inputSchema`) to Gemini's `parametersJsonSchema`
    const geminiFunctionDeclarations = mcpTools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      parametersJsonSchema: tool.inputSchema
    }));

    // 3. THE AUTONOMOUS AGENT LOOP (Now routing tool calls across JSON-RPC!)
    const history = [{ role: "user", parts: [{ text: userGoal }] }];
    const MAX_HOPS = 5;

    for (let hop = 1; hop <= MAX_HOPS; hop++) {
      console.log(`\n--- [AGENT HOP ${hop}] Calling Gemini... ---`);

      const response = await ai.models.generateContent({
        model: "gemini-3.5-flash-lite",
        contents: history,
        config: {
          temperature: 0.0,
          systemInstruction:
            "You are a Karnataka Water Resources Compliance Agent. " +
            "NEVER guess policy thresholds or live dam numbers. Always use discovered MCP tools " +
            "to verify official policy rules (citing chunkId) and live dam readings.",
          tools: [{ functionDeclarations: geminiFunctionDeclarations }]
        }
      });

      const calls = response.functionCalls;
      if (!calls || calls.length === 0) {
        console.log(`\n=== FINAL MCP AGENT VERDICT (Completed in ${hop} hops) ===\n`);
        console.log(response.text);
        return;
      }

      history.push(response.candidates[0].content);

      // Execute all requested tool calls CONCURRENTLY across JSON-RPC via Promise.all!
      // (Java equivalent: CompletableFuture.allOf(...))
      const responseParts = await Promise.all(
        calls.map(async (call) => {
          console.log(
            `   [AGENT-CLIENT PID ${process.pid}] -> JSON-RPC callTool: ${call.name}(${JSON.stringify(call.args)})`
          );

          const mcpResult = await mcpClient.callTool({
            name: call.name,
            arguments: call.args
          });

          // Parse the JSON payload string returned inside MCP's text content block
          const parsedPayload = JSON.parse(mcpResult.content[0].text);

          return {
            functionResponse: {
              name: call.name,
              response: { result: parsedPayload }
            }
          };
        })
      );

      history.push({ role: "user", parts: responseParts });
    }
  } finally {
    // Cleanly close the JSON-RPC connection (Java: try-with-resources AutoCloseable!)
    await mcpClient.close();
  }
}

const goal =
  process.argv[2] ||
  "Check both KRS and KABINI dams today against the official Surface Irrigated reservoir storage Drought Trigger-1 rule. Tell me which dam triggers drought, cite the exact policy chunkId, and show the numbers.";

runMcpAgent(goal);
