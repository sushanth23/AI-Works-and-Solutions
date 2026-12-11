// practice/stage1_ocr.js
import fs from "fs";
import { GoogleGenAI, Type } from "@google/genai";

// Java equivalent: GeminiClient ai = new GeminiClient(System.getenv("GEMINI_API_KEY"));
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

async function parsePdfToMarkdown() {
  // 1. Read raw binary bytes from disk (Java: byte[] pdfBytes = Files.readAllBytes(path);)
  const pdfBytes = fs.readFileSync("../Amendment to Rabi Drought Declaration.pdf");
  console.log("Raw PDF byte[] length:", pdfBytes.length, "bytes");

  // 2. TODO (YOUR TURN - 1 line!):
  // Convert `pdfBytes` into a base64 string (Hint: call .toString("base64") on pdfBytes)
  const pdfBase64 = pdfBytes.toString("base64");
  console.log("Base64 String length: ", pdfBase64.length, "chars");

  // 3. Call the LLM Service with a 2-part payload: [FilePart, TextPromptPart]
  const response = await ai.models.generateContent({
    model: "gemini-3.5-flash-lite",
    contents: [
      { inlineData: { mimeType: "application/pdf", data: pdfBase64 } },
      "Extract Table 1 (Categories of Rabi cropping Situations)."
    ],
    config: {
      temperature: 0.0, // 0.0 = deterministic (least random), 1.0+ = creative
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.ARRAY, // Java: List<CroppingSituationDTO>
        items: {
          type: Type.OBJECT, // Java: class CroppingSituationDTO
          properties: {
            situationNumber: { type: Type.INTEGER },
            name: { type: Type.STRING },
            croppingSeason: { type: Type.STRING }            
          },
          required: ["situationNumber", "name", "croppingSeason"]
        }
      }
    }
  });

  // Because response.text is now guaranteed valid JSON, we can deserialize it into real JS objects!
  const dtoList = JSON.parse(response.text); // Java: objectMapper.readValue(json, List.class)
  console.log(dtoList);

  // 4. Inspect the Response DTO
  console.log("Finish Reason:", response.candidates[0].finishReason);
  console.log("\n--- EXTRACTED TABLE 1 ---\n" + response.text);
}

parsePdfToMarkdown();
