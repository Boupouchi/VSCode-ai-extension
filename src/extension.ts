import * as vscode from 'vscode';
import { GroqService } from './groqService';

export function activate(context: vscode.ExtensionContext) {
    console.log('AI Coding Assistant is now active!');

    // Get API key from settings
    const config = vscode.workspace.getConfiguration('aiAssistant');
    const apiKey = config.get<string>('groqApiKey');

    // FEATURE 1: Generate Code Command
    let generateCommand = vscode.commands.registerCommand('aiAssistant.generateCode', async () => {
        if (!apiKey) {
            vscode.window.showErrorMessage('Please set your Groq API key in settings');
            return;
        }

        const prompt = await vscode.window.showInputBox({
            prompt: 'What code would you like to generate?',
            placeHolder: 'e.g., Create a function to sort an array'
        });

        if (!prompt) return;

        vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: 'Generating code with Qwen...',
            cancellable: false
        }, async () => {
            try {
                const groq = new GroqService(apiKey);
                const generatedCode = await groq.generateCode(prompt);

                const editor = vscode.window.activeTextEditor;
                if (editor) {
                    editor.edit(editBuilder => {
                        editBuilder.insert(editor.selection.active, generatedCode);
                    });
                }
            } catch (error) {
                vscode.window.showErrorMessage('Failed to generate code: ' + error);
            }
        });
    });

    // FEATURE 2: Code Completion Provider
    const completionProvider = vscode.languages.registerCompletionItemProvider(
        ['javascript', 'typescript', 'python', 'java', 'cpp', 'csharp'],
        {
            async provideCompletionItems(document, position) {
                if (!apiKey) return [];

                const linePrefix = document.lineAt(position).text.substr(0, position.character);
                
                // Only trigger if there's meaningful content
                if (linePrefix.trim().length < 3) return [];

                try {
                    const groq = new GroqService(apiKey);
                    const suggestions = await groq.generateCode(`Complete this code: ${linePrefix}`);
                    
                    const completionItem = new vscode.CompletionItem(suggestions);
                    completionItem.insertText = suggestions;
                    completionItem.kind = vscode.CompletionItemKind.Snippet;
                    completionItem.detail = 'AI suggestion';
                    
                    return [completionItem];
                } catch (error) {
                    console.error('Completion error:', error);
                    return [];
                }
            }
        },
        '.' // Trigger completion on dot
    );

    // FEATURE 3: Chat Interface with Streaming
    let chatPanel: vscode.WebviewPanel | undefined;

    const openChatCommand = vscode.commands.registerCommand('aiAssistant.openChat', () => {
        if (!apiKey) {
            vscode.window.showErrorMessage('Please set your Groq API key in settings');
            return;
        }

        if (chatPanel) {
            chatPanel.reveal(vscode.ViewColumn.Two);
        } else {
            chatPanel = vscode.window.createWebviewPanel(
                'aiChat',
                'AI Assistant Chat',
                vscode.ViewColumn.Two,
                {
                    enableScripts: true,
                    retainContextWhenHidden: true
                }
            );
            
            chatPanel.webview.html = getChatWebviewContent();
            
            // Handle messages from webview
            chatPanel.webview.onDidReceiveMessage(async message => {
                if (message.command === 'sendMessage') {
                    try {
                        const groq = new GroqService(apiKey);
                        
                        // Send initial message to indicate streaming started
                        chatPanel?.webview.postMessage({
                            command: 'streamStart'
                        });

                        let fullResponse = '';
                        
                        // Use streaming for chat
                        await groq.generateCodeStream(message.text, (chunk) => {
                            fullResponse += chunk;
                            chatPanel?.webview.postMessage({
                                command: 'streamChunk',
                                text: chunk
                            });
                        });

                        // Send final message to indicate streaming completed
                        chatPanel?.webview.postMessage({
                            command: 'streamEnd',
                            text: fullResponse
                        });
                    } catch (error) {
                        chatPanel?.webview.postMessage({
                            command: 'receiveMessage',
                            text: 'Error: ' + error
                        });
                    }
                }
            });

            chatPanel.onDidDispose(() => {
                chatPanel = undefined;
            }, null, context.subscriptions);
        }
    });

    // FEATURE 4: Explain Code Command
    const explainCommand = vscode.commands.registerCommand('aiAssistant.explainCode', async () => {
        if (!apiKey) {
            vscode.window.showErrorMessage('Please set your Groq API key in settings');
            return;
        }

        const editor = vscode.window.activeTextEditor;
        if (!editor) {
            vscode.window.showErrorMessage('No active editor');
            return;
        }

        const selection = editor.selection;
        const selectedText = editor.document.getText(selection);

        if (!selectedText) {
            vscode.window.showErrorMessage('Please select some code to explain');
            return;
        }

        vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: 'Explaining code...',
            cancellable: false
        }, async () => {
            try {
                const groq = new GroqService(apiKey);
                const explanation = await groq.explainCode(selectedText);

                // Show explanation in output channel
                const outputChannel = vscode.window.createOutputChannel('AI Code Explanation');
                outputChannel.clear();
                outputChannel.appendLine('Code Explanation:');
                outputChannel.appendLine('================');
                outputChannel.appendLine(explanation);
                outputChannel.show();
            } catch (error) {
                vscode.window.showErrorMessage('Failed to explain code: ' + error);
            }
        });
    });

    // Register all disposables
    context.subscriptions.push(generateCommand);
    context.subscriptions.push(completionProvider);
    context.subscriptions.push(openChatCommand);
    context.subscriptions.push(explainCommand);
}

// Enhanced chat webview with streaming support
function getChatWebviewContent(): string {
    return `
        <!DOCTYPE html>
        <html lang="en">
        <head>
            <meta charset="UTF-8">
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
            <title>AI Assistant Chat</title>
            <style>
                body {
                    font-family: var(--vscode-font-family);
                    padding: 10px;
                    color: var(--vscode-foreground);
                    background-color: var(--vscode-editor-background);
                }
                #chat-container {
                    display: flex;
                    flex-direction: column;
                    height: 100vh;
                }
                #messages {
                    flex: 1;
                    overflow-y: auto;
                    border: 1px solid var(--vscode-panel-border);
                    padding: 10px;
                    margin-bottom: 10px;
                }
                .message {
                    margin: 5px 0;
                    padding: 8px;
                    border-radius: 4px;
                }
                .user-message {
                    background-color: var(--vscode-button-background);
                    color: var(--vscode-button-foreground);
                    text-align: right;
                }
                .ai-message {
                    background-color: var(--vscode-editor-inactiveSelectionBackground);
                    white-space: pre-wrap;
                }
                .ai-message.streaming::after {
                    content: '▋';
                    animation: blink 1s infinite;
                }
                @keyframes blink {
                    0%, 50% { opacity: 1; }
                    51%, 100% { opacity: 0; }
                }
                #input-container {
                    display: flex;
                    gap: 10px;
                }
                #message-input {
                    flex: 1;
                    padding: 8px;
                    background-color: var(--vscode-input-background);
                    color: var(--vscode-input-foreground);
                    border: 1px solid var(--vscode-input-border);
                }
                button {
                    padding: 8px 16px;
                    background-color: var(--vscode-button-background);
                    color: var(--vscode-button-foreground);
                    border: none;
                    cursor: pointer;
                }
                button:hover {
                    background-color: var(--vscode-button-hoverBackground);
                }
                button:disabled {
                    opacity: 0.5;
                    cursor: not-allowed;
                }
            </style>
        </head>
        <body>
            <div id="chat-container">
                <div id="messages"></div>
                <div id="input-container">
                    <input type="text" id="message-input" placeholder="Ask AI Assistant..." />
                    <button id="send-button" onclick="sendMessage()">Send</button>
                </div>
            </div>
            
            <script>
                const vscode = acquireVsCodeApi();
                const messagesDiv = document.getElementById('messages');
                const messageInput = document.getElementById('message-input');
                const sendButton = document.getElementById('send-button');
                let currentStreamingDiv = null;
                
                function sendMessage() {
                    const message = messageInput.value.trim();
                    if (!message) return;
                    
                    // Disable input during processing
                    messageInput.disabled = true;
                    sendButton.disabled = true;
                    
                    // Add user message to chat
                    addMessage(message, 'user');
                    
                    // Send to extension
                    vscode.postMessage({
                        command: 'sendMessage',
                        text: message
                    });
                    
                    messageInput.value = '';
                }
                
                function addMessage(text, sender) {
                    const messageDiv = document.createElement('div');
                    messageDiv.className = 'message ' + (sender === 'user' ? 'user-message' : 'ai-message');
                    messageDiv.textContent = text;
                    messagesDiv.appendChild(messageDiv);
                    messagesDiv.scrollTop = messagesDiv.scrollHeight;
                    return messageDiv;
                }
                
                // Handle messages from extension
                window.addEventListener('message', event => {
                    const message = event.data;
                    
                    switch(message.command) {
                        case 'streamStart':
                            currentStreamingDiv = addMessage('', 'ai');
                            currentStreamingDiv.classList.add('streaming');
                            break;
                            
                        case 'streamChunk':
                            if (currentStreamingDiv) {
                                currentStreamingDiv.textContent += message.text;
                                messagesDiv.scrollTop = messagesDiv.scrollHeight;
                            }
                            break;
                            
                        case 'streamEnd':
                            if (currentStreamingDiv) {
                                currentStreamingDiv.classList.remove('streaming');
                                currentStreamingDiv = null;
                            }
                            // Re-enable input
                            messageInput.disabled = false;
                            sendButton.disabled = false;
                            messageInput.focus();
                            break;
                            
                        case 'receiveMessage':
                            addMessage(message.text, 'ai');
                            // Re-enable input
                            messageInput.disabled = false;
                            sendButton.disabled = false;
                            messageInput.focus();
                            break;
                    }
                });
                
                // Send message on Enter
                messageInput.addEventListener('keypress', (e) => {
                    if (e.key === 'Enter' && !messageInput.disabled) {
                        sendMessage();
                    }
                });
            </script>
        </body>
        </html>
    `;
}

export function deactivate() {}
