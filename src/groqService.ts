import Groq from 'groq-sdk';

export class GroqService {
    private groq: Groq;

    constructor(apiKey: string) {
        this.groq = new Groq({
            apiKey: apiKey,
        });
    }

    async generateCode(prompt: string): Promise<string> {
        try {
            const completion = await this.groq.chat.completions.create({
                messages: [
                    {
                        role: "system",
                        content: "You are a helpful coding assistant. IMPORTANT: Never use <think> tags or show your internal reasoning. Respond directly and concisely. Provide practical, actionable code and explanations. Always start your response immediately without any thinking tags or internal dialogue."
                    },
                    { role: "user", content: prompt }
                ],
                model: "qwen/qwen3-32b",
                temperature: 0.1,
                max_tokens: 4000,
            });

            const response = completion.choices[0]?.message?.content || '';
            return this.filterThinkingTags(response);
        } catch (error) {
            throw new Error(`Failed to generate code: ${error}`);
        }
    }

    async generateCodeStream(prompt: string, onChunk: (chunk: string) => void): Promise<void> {
        try {
            const stream = await this.groq.chat.completions.create({
                messages: [
                    {
                        role: "system",
                        content: "You are a helpful coding assistant. IMPORTANT: Never use <think> tags or show your internal reasoning. Respond directly and concisely. Provide practical, actionable code and explanations. Always start your response immediately without any thinking tags or internal dialogue."
                    },
                    { role: "user", content: prompt }
                ],
                model: "qwen/qwen3-32b",
                temperature: 0.1,
                max_tokens: 4000,
                stream: true,
            });

            let fullResponse = '';
            let lastFilteredResponse = '';

            for await (const chunk of stream) {
                const content = chunk.choices[0]?.delta?.content || '';
                fullResponse += content;
                
                // Filter the full response to remove thinking tags
                const filteredResponse = this.filterThinkingTags(fullResponse);
                
                // Only send new content that hasn't been sent before
                if (filteredResponse.length > lastFilteredResponse.length) {
                    const newContent = filteredResponse.substring(lastFilteredResponse.length);
                    onChunk(newContent);
                    lastFilteredResponse = filteredResponse;
                }
            }
        } catch (error) {
            throw new Error(`Failed to generate code stream: ${error}`);
        }
    }

    async explainCode(code: string): Promise<string> {
        try {
            const completion = await this.groq.chat.completions.create({
                messages: [
                    {
                        role: "system",
                        content: "You are a helpful coding assistant. IMPORTANT: Never use <think> tags or show your internal reasoning. Respond directly and concisely. Provide practical, actionable code and explanations. Always start your response immediately without any thinking tags or internal dialogue."
                    },
                    { role: "user", content: `Please explain this code:\n\n${code}` }
                ],
                model: "qwen/qwen3-32b",
                temperature: 0.1,
                max_tokens: 2000,
            });

            const response = completion.choices[0]?.message?.content || '';
            return this.filterThinkingTags(response);
        } catch (error) {
            throw new Error(`Failed to explain code: ${error}`);
        }
    }

    private filterThinkingTags(text: string): string {
        let filtered = text.replace(/<think>[\s\S]*?<\/think>/g, '');
        filtered = filtered.replace(/<think>[\s\S]*/g, ''); // Remove partial opening tags
        filtered = filtered.replace(/<\/think>/g, ''); // Remove orphaned closing tags
        filtered = filtered.replace(/\n\s*\n/g, '\n'); // Clean up extra whitespace
        return filtered.trim();
    }
}