# KRS Water Compliance & Drought Advisory Lab

**Zero-Framework Multimodal RAG & Model Context Protocol (MCP) Microservice Architecture**

An enterprise reference implementation demonstrating how to build an auditable, zero-hallucination **Retrieval-Augmented Generation (RAG)** pipeline, an automated evaluation suite, and a decoupled **Model Context Protocol (MCP / JSON-RPC 2.0)** agentic microservice stack from first principles—without relying on black-box orchestration wrappers (no LangChain/LlamaIndex).

Built with a **Java / Distributed Systems Solution Architect** mindset, every module maps modern AI engineering primitives directly to proven enterprise patterns: typed DTO contracts, batch I/O, deterministic Top-K vector math, Strategy-pattern dispatch, dynamic service discovery, and process-isolated RPC boundaries.

---

## Business Problem & Domain Context

Evaluating regional drought triggers requires cross-referencing **two fundamentally disconnected data sources**:
1. **Static Unstructured Regulatory Policy:** Scanned government manuals (*Amendment to Rabi Drought Declaration*) containing multi-column tables, cropping situations, and hydrological thresholds (e.g., Surface Irrigated Command Areas Trigger-1 requiring a >= 30% 10-year live storage deficit).
2. **Dynamic Live Reservoir Telemetry:** Real-time water storage readings (in TMC) and historical 10-year baselines for Karnataka reservoirs such as **Krishna Raja Sagara (KRS)** and **Kabini**.

This repository separates **Offline Multimodal Vector ETL** from **Online MCP Microservice Tool Orchestration** so every compliance decision is deterministically grounded and auditable.

---

## System Architecture

```mermaid
flowchart TB
    subgraph PhaseA["PHASE A: Offline Multimodal ETL Pipeline"]
        PDF["Scanned Policy PDF<br/>(Raw Binary Bytes)"] -->|Base64 inlineData| OCR["Stage 1: Gemini Vision OCR<br/>+ Strict responseSchema DTO"]
        OCR --> MD["extracted_manual.md<br/>(Clean Structured Markdown)"]
        MD --> CHUNK["Stage 2: Sliding-Window Chunker<br/>(600-char window / 100-char overlap)"]
        CHUNK -->|Single HTTP Batch<br/>Eliminates N+1 Trap| EMB["Stage 3: gemini-embedding-001<br/>(3072-Dim Float Vectors)"]
        EMB --> VDB[("Vector Store JSON<br/>{ chunkId, text, vector[3072] }")]
    end

    subgraph PhaseB["PHASE B: Online Agentic Runtime (Process-Isolated JSON-RPC 2.0)"]
        USER(["User / Downstream Service"]) -->|Compliance Query| AGENT["Stage 8: MCP Agent Client<br/>(Zero Hardcoded Schemas or DB Paths)"]
        AGENT <-->|"1. Dynamic Discovery: listTools()<br/>2. Parallel RPC: Promise.all(callTool)"| MCP["Stage 8: Standalone MCP Server<br/>(karnataka-water-mcp-service)"]
        AGENT <-->|"Stateless Multi-Turn Loop<br/>(temperature: 0.0 + Guardrails)"| LLM["Gemini 3.5 Flash-Lite<br/>Reasoning & Tool Planner"]
        MCP -->|Stage 4/5: dotProduct Top-3| VDB
        MCP -->|DAO Lookup| TELEMETRY[("Live Dam Telemetry Store<br/>(KRS: 34.7% | Kabini: 10.8%)")]
    end
```

---

## Enterprise Pattern Mapping (AI Engineering <-> Java Distributed Systems)

| AI Engineering Component | Implementation in Repo | Enterprise Java / Distributed Equivalent |
| :--- | :--- | :--- |
| **Multimodal Payload** | Buffer.toString("base64") + inlineData | Files.readAllBytes() -> Base64 Blob multipart REST DTO |
| **Structured Outputs** | responseMimeType: "application/json" + responseSchema | XSD Schema / Jackson @JsonProperty with @NotNull validation |
| **Batch Embeddings** | Single embedContent({ contents: texts[] }) call | JDBC PreparedStatement.executeBatch() (eliminates N+1 round-trips) |
| **Vector Search** | dotProduct(qVec, item.vector) + .sort() + .slice(0, 3) | Stream.map(score).sorted(Comparator.reverseOrder()).limit(3) |
| **RAG Guardrails** | systemInstruction + { foundInPolicy, citedChunkIds } | @Service enforcing audit lineage & deterministic false on policy misses |
| **Function Calling** | functionDeclarations + 2-hop functionResponse | Java Interface signature reflection (KrsTelemetryDao) + VPC callback |
| **Agent Tool Dispatch** | toolRegistry[call.name](call.args) | Map<String, Function<JsonObject, Object>> Strategy Registry |
| **MCP Microservice** | McpServer + Client.listTools() + Promise.all() | Spring Boot Microservice + OpenAPI /v3/api-docs + CompletableFuture.allOf() |

---

## Repository Modules

### 1. Core End-to-End Suite (Root Directory)
- `1_ingest_pdf.js` — Multimodal PDF extraction, chunking, and batch embedding into `vector_index.json`.
- `2_query_rag.js` — Grounded policy retrieval and schema-constrained RAG query engine.
- `3_mcp_server.js` — Standalone JSON-RPC 2.0 MCP Server exposing RAG & reservoir telemetry tools.
- `4_mcp_agent.js` — Autonomous MCP Client agent evaluating reservoir compliance.
- `5_eval_suite.js` — Automated regression and hallucination guardrail evaluation suite.

### 2. Progressive 8-Stage Deep-Dive Architecture (`practice/`)
- `practice/stage1_ocr.js` — Multimodal PDF binary -> Base64 Vision OCR + strict `Type.ARRAY` DTO extraction.
- `practice/stage2_chunker.js` — Deterministic `600`-char / `100`-char overlap sliding-window chunker.
- `practice/stage3_embed_store.js` — Single-batch `3072`-dim `gemini-embedding-001` persistence (`my_vector_db.json`).
- `practice/stage4_vector_search.js` — Pure `dotProduct` similarity engine ranking Top-3 chunks.
- `practice/stage5_rag_complete.js` — Schema-enforced RAG with `foundInPolicy` boolean guardrail & `citedChunkIds`.
- `practice/stage6_tool_call.js` — Raw 2-hop stateless Function Calling lifecycle.
- `practice/stage7_autonomous_agent.js` — Bounded (`MAX_HOPS = 5`) multi-tool ReAct loop with Strategy registry.
- `practice/stage8_mcp_server.js` & `practice/stage8_mcp_agent.js` — Process-isolated 2-PID MCP Server & Client executing dynamic `listTools()` discovery and 3-way concurrent `Promise.all(callTool)` fan-out in 2 LLM hops.

---

## Quick Start

```bash
git clone https://github.com/sushanth23/AI-Works-and-Solutions.git
cd AI-Works-and-Solutions
npm install
echo "GEMINI_API_KEY=your_api_key_here" > .env

# Run Stage 5 Guardrailed RAG (In-Policy + Out-of-Policy Trap)
cd practice
node --env-file=../.env stage5_rag_complete.js
node --env-file=../.env stage5_rag_complete.js "What is the minimum support price of paddy per quintal?"

# Run Stage 8 Distributed 2-Process MCP Server + Autonomous Agent
node --env-file=../.env stage8_mcp_agent.js
```

---

## Sample Distributed MCP Execution Trace

```text
[AGENT-CLIENT PID 14386] Starting up...
   [MCP-SERVER PID 14387] Online and awaiting JSON-RPC requests!
[AGENT-CLIENT PID 14386] Dynamically discovered 2 tools from MCP Server: [ "searchDroughtPolicyManual", "getLiveDamTelemetry" ]

--- [AGENT HOP 1] Calling Gemini... ---
   [AGENT-CLIENT PID 14386] -> JSON-RPC callTool: getLiveDamTelemetry({"damName":"KRS"})
   [AGENT-CLIENT PID 14386] -> JSON-RPC callTool: getLiveDamTelemetry({"damName":"KABINI"})
   [AGENT-CLIENT PID 14386] -> JSON-RPC callTool: searchDroughtPolicyManual({"searchQuery":"Surface Irrigated reservoir storage Drought Trigger-1 rule threshold"})

--- [AGENT HOP 2] Calling Gemini... ---
=== FINAL MCP AGENT VERDICT (Completed in 2 hops) ===
- Policy Rule: Surface Irrigated Command Areas (Situation 2) — Deficit >= 30% w.r.t. 10-year average [CHUNK-12]
- KRS Dam:    28.4 TMC live vs. 43.5 TMC 10-yr avg -> 34.7% deficit (>= 30%) -> TRIGGERS DROUGHT
- KABINI Dam: 14.1 TMC live vs. 15.8 TMC 10-yr avg -> 10.8% deficit (< 30%)  -> NO TRIGGER
```
