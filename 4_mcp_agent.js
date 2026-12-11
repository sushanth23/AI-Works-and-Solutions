// 4_mcp_agent.js
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { GoogleGenAI } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const GEN_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

async function runAgent(userPrompt) {
  // 1. Connect to our MCP Server over stdio JSON-RPC
  const transport = new StdioClientTransport({
    command: "node",
    args: ["3_mcp_server.js"],
    env: { ...process.env }
  });

  const mcpClient = new Client({ name: "ksndmc-audit-agent", version: "1.0.0" });
  await mcpClient.connect(transport);

  // 2. Dynamically discover tools from the MCP Server!
  const { tools: mcpTools } = await mcpClient.listTools();
  console.log(`\n[MCP Client] Discovered ${mcpTools.length} tools:`, mcpTools.map((t) => t.name));

  // Convert MCP JSON Schema tools -> Gemini FunctionDeclarations
  const geminiTools = [
    {
      functionDeclarations: mcpTools.map((t) => ({
        name: t.name,
        description: t.description,
        parametersJsonSchema: t.inputSchema
      }))
    }
  ];

  // 3. AGENTIC LOOP (Observe -> Think -> Call MCP Tool -> Repeat)
  const history = [{ role: "user", parts: [{ text: userPrompt }] }];
  let step = 1;

  while (step <= 6) {
    const response = await ai.models.generateContent({
      model: GEN_MODEL,
      contents: history,
      config: {
        systemInstruction:
          "You are the Chief Hydrological Compliance Agent for Karnataka (KSNDMC). " +
          "Always check BOTH the official Rabi Drought Policy thresholds (via search_drought_policy) " +
          "AND live reservoir telemetry (via get_reservoir_telemetry) before making any Drought Trigger-1 determination. " +
          "Cite exact Chunk IDs, exact TMC figures, and exact computed deficit percentages.",
        tools: geminiTools,
        temperature: 0.1
      }
    });

    const candidateContent = response.candidates[0].content;
    history.push(candidateContent);

    // Did Gemini request one or more MCP tool calls?
    const toolCalls = response.functionCalls || [];
    if (toolCalls.length === 0) {
      console.log("\n================ FINAL AGENTIC VERDICT ================\n");
      console.log(response.text);
      break;
    }

    // Execute every requested tool call via MCP JSON-RPC!
    const toolResponseParts = [];
    for (const call of toolCalls) {
      console.log(`\n[Agent Step ${step}] Calling MCP Tool -> ${call.name}(${JSON.stringify(call.args)})`);
      const mcpResult = await mcpClient.callTool({
        name: call.name,
        arguments: call.args
      });

      const resultText = mcpResult.content[0].text;
      console.log(`   <- MCP Returned (${resultText.length} chars)`);

      toolResponseParts.push({
        functionResponse: {
          name: call.name,
          response: { result: resultText }
        }
      });
    }

    history.push({ role: "user", parts: toolResponseParts });
    step++;
  }

  await mcpClient.close();
}

const prompt =
  process.argv[2] ||
  "Compare KRS (Mandya) and Kabini (Mysuru) right now: which one legally qualifies for Rabi Drought Trigger-1, which one does not, and what must happen next in Trigger-2?";

runAgent(prompt);
