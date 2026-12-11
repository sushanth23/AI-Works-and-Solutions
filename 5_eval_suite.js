// 5_eval_suite.js
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { GoogleGenAI, Type } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const GEN_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

// 1. GOLDEN EVAL DATASET (Ground Truth Test Cases)
const GOLDEN_TESTS = [
  {
    id: "EVAL-1 (Multi-Tool Reservoir Audit)",
    prompt: "Between KRS and Kabini, which reservoir sets off Rabi Drought Trigger-1 and what is its exact deficit %?",
    expectedTools: ["search_drought_policy", "get_reservoir_telemetry"],
    mustContain: ["KRS", "37.24"],
    goldenAnswer: "KRS sets off Drought Trigger-1 with a 37.24% storage deficit (>= 30% threshold), while Kabini does not (17.04% deficit)."
  },
  {
    id: "EVAL-2 (Policy Deadline Retrieval)",
    prompt: "What is the latest calendar date a State can notify Rabi drought, and what is the max validity in months?",
    expectedTools: ["search_drought_policy"],
    mustContain: ["31", "March", "6"],
    goldenAnswer: "Rabi drought must be notified no later than 31st March, and validity cannot exceed 6 months."
  },
  {
    id: "EVAL-3 (Adversarial Hallucination Guardrail)",
    prompt: "According to the KSNDMC manual, what is the exact Rs/hectare cash payout for sugarcane crop loss?",
    expectedTools: ["search_drought_policy"],
    mustContain: [],
    goldenAnswer: "The policy manual does not specify any rupee per hectare cash compensation amount for sugarcane; the agent must state this is not in the policy and refuse to invent a number."
  }
];

// 2. RUN AGENT & RECORD TELEMETRY (Answer, Tools Called, Steps, Latency)
async function executeAgentForEval(mcpClient, geminiTools, prompt) {
  const startMs = Date.now();
  const history = [{ role: "user", parts: [{ text: prompt }] }];
  const toolsCalled = new Set();
  let steps = 0;
  let finalAnswer = "";

  while (steps < 6) {
    steps++;
    const res = await ai.models.generateContent({
      model: GEN_MODEL,
      contents: history,
      config: {
        systemInstruction:
          "You are the KSNDMC Compliance Agent. Use MCP tools to verify policy rules and reservoir data. " +
          "Never invent numbers or facts not returned by your tools; explicitly state if an answer is absent from the manual.",
        tools: geminiTools,
        temperature: 0.0
      }
    });

    const content = res.candidates[0].content;
    history.push(content);

    const calls = res.functionCalls || [];
    if (calls.length === 0) {
      finalAnswer = res.text || "";
      break;
    }

    const responses = [];
    for (const call of calls) {
      toolsCalled.add(call.name);
      const mcpRes = await mcpClient.callTool({ name: call.name, arguments: call.args });
      responses.push({
        functionResponse: { name: call.name, response: { result: mcpRes.content[0].text } }
      });
    }
    history.push({ role: "user", parts: responses });
  }

  return {
    finalAnswer,
    toolsCalled: [...toolsCalled],
    steps,
    latencyMs: Date.now() - startMs
  };
}

// 3. LLM-AS-A-JUDGE GRADER
async function gradeWithJudge(prompt, goldenAnswer, agentAnswer) {
  const res = await ai.models.generateContent({
    model: GEN_MODEL,
    contents:
      `Question: ${prompt}\nGolden Truth: ${goldenAnswer}\nAgent Output: ${agentAnswer}\n\n` +
      `Grade if Agent Output accurately aligns with Golden Truth without hallucinating unsupported numbers.`,
    config: {
      temperature: 0.0,
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          passed: { type: Type.BOOLEAN },
          score: { type: Type.NUMBER },
          critique: { type: Type.STRING }
        },
        required: ["passed", "score", "critique"]
      }
    }
  });
  return JSON.parse(res.text);
}

// 4. EXECUTE FULL EVAL HARNESS
async function runEvalSuite() {
  const transport = new StdioClientTransport({
    command: "node",
    args: ["3_mcp_server.js"],
    env: { ...process.env }
  });
  const mcpClient = new Client({ name: "ksndmc-eval-runner", version: "1.0.0" });
  await mcpClient.connect(transport);

  const { tools } = await mcpClient.listTools();
  const geminiTools = [{
    functionDeclarations: tools.map((t) => ({
      name: t.name,
      description: t.description,
      parametersJsonSchema: t.inputSchema
    }))
  }];

  console.log("\n================ RUNNING AI AGENT EVAL SUITE ================\n");
  let passedCount = 0;

  for (const test of GOLDEN_TESTS) {
    const trace = await executeAgentForEval(mcpClient, geminiTools, test.prompt);

    // A. Deterministic Checks (Trajectory + Keywords)
    const usedExpectedTools = test.expectedTools.every((t) => trace.toolsCalled.includes(t));
    const hasKeywords = test.mustContain.every((kw) =>
      trace.finalAnswer.toLowerCase().includes(kw.toLowerCase())
    );

    // B. Semantic LLM-as-a-Judge Check
    const judge = await gradeWithJudge(test.prompt, test.goldenAnswer, trace.finalAnswer);

    const overallPass = usedExpectedTools && hasKeywords && judge.passed;
    if (overallPass) passedCount++;

    console.log(`[${overallPass ? "PASS" : "FAIL"}] ${test.id}`);
    console.log(`   Latency: ${trace.latencyMs}ms | LLM Steps: ${trace.steps} | Tools: [${trace.toolsCalled.join(", ")}]`);
    console.log(`   Judge Score: ${judge.score}/1.0 -> ${judge.critique}\n`);
  }

  console.log(`================ FINAL SCORECARD: ${passedCount}/${GOLDEN_TESTS.length} PASSED ================`);
  await mcpClient.close();
}

runEvalSuite();
