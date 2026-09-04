import { GoogleGenAI } from '@google/genai';
import * as dotenv from 'dotenv';

dotenv.config();

export class LLMOrchestrator {
  private ai: GoogleGenAI;
  private chatSession: any;

  constructor(apiKey?: string) {
    const key = apiKey || process.env.GEMINI_API_KEY;
    if (!key) {
      console.warn("[LLMOrchestrator] Warning: No API Key provided. LLM routing will fail.");
    }
    this.ai = new GoogleGenAI({ apiKey: key });
  }

  public startConversation(systemInstruction: string) {
    this.chatSession = this.ai.chats.create({
      model: 'gemini-2.5-flash',
      config: {
        systemInstruction,
        temperature: 0.2
      }
    });
  }

  public async sendMessage(message: string): Promise<string> {
    if (!this.chatSession) {
      this.startConversation("You are HydroClaw, an advanced Hydrology AI assistant.");
    }
    try {
      const response = await this.chatSession.sendMessage({ message });
      return response.text;
    } catch (e) {
      console.error("[LLMOrchestrator] Failed to call LLM API", e);
      return "Error: Could not connect to LLM. Please check your API key.";
    }
  }

  // Uses JSON schema to force the LLM to classify the intent based on available registry skills
  public async classifyIntent(taskDescription: string, registry: any[]): Promise<{ skill: string, params: any }> {
    const prompt = `
    You are the HydroClaw Task Router.
    Classify the user's intent into one of the following available skills:
    ${JSON.stringify(registry, null, 2)}
    
    User Task: "${taskDescription}"
    
    Respond STRICTLY in JSON format with two keys: "skill" (the exact namespace of the skill) and "params" (a JSON object of parameters extracted from the task). If no skill matches, use "skill": "unknown".
    `;

    try {
      const response = await this.ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: prompt,
        config: {
          responseMimeType: 'application/json'
        }
      });
      
      return JSON.parse(response.text);
    } catch (e) {
      console.error("[LLMOrchestrator] Intent classification failed", e);
      return { skill: 'unknown', params: {} };
    }
  }
}
