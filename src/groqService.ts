import Groq from 'groq-sdk';

export class GroqService {
    private client: Groq;

    constructor(apiKey: string) {
        this.client = new Groq({
            apiKey: apiKey
        });
    }

    async generateCode(prompt: string): Promise<string> {
        try {
            const completion = await this.client.chat.completions.create({
                model: "qwen/qwen3-32b",
                messages: [
                    {
                        role: "user",
                        content: prompt
                    }
                ],
                temperature: 0.6,
                max_tokens: 4096,
                top_p: 0.95,
                stream: false // Set to false for simpler implementation
            });

            return completion.choices[0]?.message?.content || '';
        } catch (error) {
            console.error('Groq API error:', error);
            throw error;
        }
    }

    async generateCodeStream(prompt: string, onChunk: (chunk: string) => void): Promise<void> {
        try {
            const stream = await this.client.chat.completions.create({
                model: "qwen/qwen3-32b",
                messages: [
                    {
                        role: "user",
                        content: prompt
                    }
                ],
                temperature: 0.6,
                max_tokens: 4096,
                top_p: 0.95,
                stream: true
            });

            for await (const chunk of stream) {
                const content = chunk.choices[0]?.delta?.content || '';
                if (content) {
                    onChunk(content);
                }
            }
        } catch (error) {
            console.error('Groq API error:', error);
            throw error;
        }
    }

    async explainCode(code: string): Promise<string> {
        try {
            const completion = await this.client.chat.completions.create({
                model: "qwen/qwen3-32b",
                messages: [
                    {
                        role: "system",
                        content: "You are a helpful coding assistant. Explain the following code clearly and concisely."
                    },
                    {
                        role: "user",
                        content: code
                    }
                ],
                temperature: 0.3,
                max_tokens: 2048,
                top_p: 0.95
            });

            return completion.choices[0]?.message?.content || '';
        } catch (error) {
            console.error('Groq API error:', error);
            throw error;
        }
    }
}