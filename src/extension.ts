import * as vscode from 'vscode';
import { GroqService } from './groqService';
import { FileAnalyzer } from './fileAnalyzer';

export function activate(context: vscode.ExtensionContext) {
    console.log('AI Coding Assistant is now active!');

    // Get API key from settings
    const config = vscode.workspace.getConfiguration('aiAssistant');
    const apiKey = config.get<string>('groqApiKey');

    // Initialize file analyzer
    const fileAnalyzer = new FileAnalyzer();

    // Helper function to show file picker
    async function showFilePicker(): Promise<string[]> {
        const options: vscode.OpenDialogOptions = {
            canSelectMany: true,
            canSelectFiles: true,
            canSelectFolders: true,
            openLabel: 'Select Files for Context'
        };

        try {
            const uris = await vscode.window.showOpenDialog(options);
            if (uris && uris.length > 0) {
                return uris.map(uri => vscode.workspace.asRelativePath(uri));
            }
        } catch (error) {
            console.error('Error showing file picker:', error);
        }
        return [];
    }

    // FEATURE 1: Generate Code Command
    let generateCommand = vscode.commands.registerCommand('aiAssistant.generateCode', async () => {
        if (!apiKey) {
            vscode.window.showErrorMessage('Please set your Groq API key in settings');
            return;
        }

        let prompt = await vscode.window.showInputBox({
            prompt: 'What code would you like to generate?',
            placeHolder: 'e.g., Create a function to sort an array'
        });

        if (!prompt) return;

        // Check if prompt contains [INCLUDE:] directives
        if (fileAnalyzer.hasIncludeDirectives(prompt)) {
            const includeDirectives = fileAnalyzer.extractIncludeDirectives(prompt);
            const fileContexts = await fileAnalyzer.analyzeIncludedFiles(includeDirectives);
            
            if (fileContexts.length > 0) {
                prompt = fileAnalyzer.generateContextPrompt(fileContexts, prompt);
            }
        }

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
            
            chatPanel.webview.onDidReceiveMessage(async (message) => {
                switch (message.command) {
                    case 'sendMessage':
                        try {
                            const groq = new GroqService(apiKey);
                            let enhancedMessage = message.text;

                            // Check if message contains [INCLUDE:] directives or if context was added via button
                            
                            if (fileAnalyzer.hasIncludeDirectives(message.text)) {
                                const includeDirectives = fileAnalyzer.extractIncludeDirectives(message.text);
                                const fileContexts = await fileAnalyzer.analyzeIncludedFiles(includeDirectives);
                                
                                if (fileContexts.length > 0) {
                                    enhancedMessage = fileAnalyzer.generateContextPrompt(fileContexts, message.text);
                                }
                            } else if (message.context) {
                                // Use context from the Add Context button
                                console.log('Using context from button:', message.context);
                                const filePaths = message.context.split(', ');
                                const fileContexts = await fileAnalyzer.analyzeIncludedFiles(filePaths);
                                
                                if (fileContexts.length > 0) {
                                    enhancedMessage = fileAnalyzer.generateContextPrompt(fileContexts, message.text);
                                    console.log('Enhanced message with context');
                                } else {
                                    console.log('No file contexts found for:', filePaths);
                                }
                            }

                            // Stream the response
                            await groq.generateCodeStream(enhancedMessage, (chunk) => {
                                chatPanel?.webview.postMessage({
                                    command: 'streamChunk',
                                    chunk: chunk
                                });
                            });
                        } catch (error) {
                            chatPanel?.webview.postMessage({
                                command: 'error',
                                error: error instanceof Error ? error.message : String(error)
                            });
                        }
                        break;
                    case 'addContext':
                        try {
                            const selectedFiles = await showFilePicker();
                            console.log(selectedFiles);
                            if (selectedFiles.length > 0) {
                                chatPanel?.webview.postMessage({
                                    command: 'setContext',
                                    context: selectedFiles.join(', ')
                                });
                            }
                        } catch (error) {
                            console.error('Error adding context:', error instanceof Error ? error.message : String(error));
                        }
                        break;
                }
            });

            chatPanel.onDidDispose(() => {
                chatPanel = undefined;
            });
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
            vscode.window.showWarningMessage('No active editor found');
            return;
        }

        const selection = editor.selection;
        const code = editor.document.getText(selection);
        
        if (!code.trim()) {
            vscode.window.showWarningMessage('Please select some code to explain');
            return;
        }

        // Include current file path for context
        const currentFile = vscode.workspace.asRelativePath(editor.document.uri);
        const prompt = `Please explain this code from ${currentFile}:\n\n${code}`;

        vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: 'Explaining code...',
            cancellable: false
        }, async () => {
            try {
                const groq = new GroqService(apiKey);
                const explanation = await groq.explainCode(prompt);

                // Show explanation in a new document
                const doc = await vscode.workspace.openTextDocument({
                    content: `# Code Explanation\n\n## Code:\n\`\`\`\n${code}\n\`\`\`\n\n## Explanation:\n${explanation}`,
                    language: 'markdown'
                });
                await vscode.window.showTextDocument(doc);
            } catch (error) {
                vscode.window.showErrorMessage('Failed to explain code: ' + error);
            }
        });
    });

    // FEATURE 5: Analyze Project Command
    const analyzeProjectCommand = vscode.commands.registerCommand('aiAssistant.analyzeProject', async () => {
        if (!apiKey) {
            vscode.window.showErrorMessage('Please set your Groq API key in settings');
            return;
        }

        const prompt = await vscode.window.showInputBox({
            prompt: 'What would you like me to analyze about your project?',
            placeHolder: 'e.g., Analyze the architecture, find code smells, suggest improvements'
        });

        if (!prompt) return;

        // Check if prompt contains [INCLUDE:] directives
        if (fileAnalyzer.hasIncludeDirectives(prompt)) {
            const includeDirectives = fileAnalyzer.extractIncludeDirectives(prompt);
            const fileContexts = await fileAnalyzer.analyzeIncludedFiles(includeDirectives);
            
            if (fileContexts.length > 0) {
                const enhancedPrompt = fileAnalyzer.generateContextPrompt(fileContexts, prompt);
                
                vscode.window.withProgress({
                    location: vscode.ProgressLocation.Notification,
                    title: 'Analyzing project...',
                    cancellable: false
                }, async () => {
                    try {
                        const groq = new GroqService(apiKey);
                        const analysis = await groq.generateCode(enhancedPrompt);

                        // Show analysis in a new document
                        const doc = await vscode.workspace.openTextDocument({
                            content: `# Project Analysis\n\n## Request:\n${prompt}\n\n## Analysis:\n${analysis}`,
                            language: 'markdown'
                        });
                        await vscode.window.showTextDocument(doc);
                    } catch (error) {
                        vscode.window.showErrorMessage('Failed to analyze project: ' + error);
                    }
                });
            }
        } else {
            // No file context provided, proceed with general analysis
            vscode.window.withProgress({
                location: vscode.ProgressLocation.Notification,
                title: 'Analyzing project...',
                cancellable: false
            }, async () => {
                try {
                    const groq = new GroqService(apiKey);
                    const analysis = await groq.generateCode(prompt);

                    // Show analysis in a new document
                    const doc = await vscode.workspace.openTextDocument({
                        content: `# Project Analysis\n\n## Request:\n${prompt}\n\n## Analysis:\n${analysis}`,
                        language: 'markdown'
                    });
                    await vscode.window.showTextDocument(doc);
                } catch (error) {
                    vscode.window.showErrorMessage('Failed to analyze project: ' + error);
                }
            });
        }
    });

    // Register all commands
    context.subscriptions.push(
        generateCommand,
        openChatCommand,
        explainCommand,
        analyzeProjectCommand,
        completionProvider
    );
}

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
                    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
                    margin: 0;
                    padding: 20px;
                    background-color: var(--vscode-editor-background);
                    color: var(--vscode-editor-foreground);
                }
                .chat-container {
                    max-width: 800px;
                    margin: 0 auto;
                    height: 100vh;
                    display: flex;
                    flex-direction: column;
                }
                .header {
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                    margin-bottom: 20px;
                    padding-bottom: 10px;
                    border-bottom: 1px solid var(--vscode-panel-border);
                }
                .context-button {
                    background-color: var(--vscode-button-background);
                    color: var(--vscode-button-foreground);
                    border: none;
                    padding: 8px 16px;
                    border-radius: 4px;
                    cursor: pointer;
                    font-size: 12px;
                    display: flex;
                    align-items: center;
                    gap: 5px;
                }
                .context-button:hover {
                    background-color: var(--vscode-button-hoverBackground);
                }
                .context-info {
                    font-size: 12px;
                    color: var(--vscode-descriptionForeground);
                    margin-top: 5px;
                }
                .messages {
                    flex: 1;
                    overflow-y: auto;
                    border: 1px solid var(--vscode-panel-border);
                    border-radius: 4px;
                    padding: 15px;
                    margin-bottom: 20px;
                    background-color: var(--vscode-input-background);
                }
                .message {
                    margin-bottom: 15px;
                    padding: 10px;
                    border-radius: 4px;
                }
                .user-message {
                    background-color: var(--vscode-button-background);
                    color: var(--vscode-button-foreground);
                    margin-left: 20%;
                }
                .ai-message {
                    background-color: var(--vscode-editor-background);
                    border: 1px solid var(--vscode-panel-border);
                    margin-right: 20%;
                }
                .input-container {
                    display: flex;
                    gap: 10px;
                    margin-top: 0;
                    padding-top: 15px;
                    padding-bottom: 25px;
                }
                .message-input {
                    flex: 1;
                    padding: 10px;
                    border: 1px solid var(--vscode-panel-border);
                    border-radius: 4px;
                    background-color: var(--vscode-input-background);
                    color: var(--vscode-input-foreground);
                    font-family: inherit;
                }
                .send-button {
                    background-color: var(--vscode-button-background);
                    color: var(--vscode-button-foreground);
                    border: none;
                    padding: 10px 20px;
                    border-radius: 4px;
                    cursor: pointer;
                }
                .send-button:hover {
                    background-color: var(--vscode-button-hoverBackground);
                }
                .send-button:disabled {
                    background-color: var(--vscode-button-secondaryBackground);
                    cursor: not-allowed;
                }
                pre {
                    background-color: var(--vscode-textBlockQuote-background);
                    padding: 10px;
                    border-radius: 4px;
                    overflow-x: auto;
                    white-space: pre-wrap;
                }
                code {
                    background-color: var(--vscode-textBlockQuote-background);
                    padding: 2px 4px;
                    border-radius: 2px;
                }
            </style>
        </head>
        <body>
            <div class="chat-container">
                <div class="header">
                    <h2>AI Assistant Chat</h2>
                    <button class="context-button" onclick="addContext()">
                        📁 Add Context
                    </button>
                </div>
                <div class="context-info" id="contextInfo"></div>
                <div class="messages" id="messages"></div>
                <div class="input-container">
                    <input type="text" class="message-input" id="messageInput" placeholder="Type your message..." onkeypress="handleKeyPress(event)">
                    <button class="send-button" id="sendButton" onclick="sendMessage()">Send</button>
                </div>
            </div>

            <script>
                const vscode = acquireVsCodeApi();
                let currentContext = '';

                function addMessage(text, isUser = false) {
                    const messagesDiv = document.getElementById('messages');
                    const messageDiv = document.createElement('div');
                    messageDiv.className = \`message \${isUser ? 'user-message' : 'ai-message'}\`;
                    messageDiv.innerHTML = text;
                    messagesDiv.appendChild(messageDiv);
                    messagesDiv.scrollTop = messagesDiv.scrollHeight;
                }

                function streamChunk(chunk) {
                    const messagesDiv = document.getElementById('messages');
                    let lastMessage = messagesDiv.lastElementChild;
                    
                    if (!lastMessage || lastMessage.classList.contains('user-message')) {
                        lastMessage = document.createElement('div');
                        lastMessage.className = 'message ai-message';
                        messagesDiv.appendChild(lastMessage);
                    }
                    
                    lastMessage.innerHTML += chunk;
                    messagesDiv.scrollTop = messagesDiv.scrollHeight;
                }

                function sendMessage() {
                    const input = document.getElementById('messageInput');
                    const text = input.value.trim();
                    
                    if (!text) return;
                    
                    addMessage(text, true);
                    input.value = '';
                    
                    const message = {
                        command: 'sendMessage',
                        text: text
                    };
                    
                    if (currentContext) {
                        message.context = currentContext;
                        console.log('Sending message with context:', currentContext);
                    } else {
                        console.log('No context available');
                    }
                    
                    vscode.postMessage(message);
                    
                    // Disable send button while processing
                    const sendButton = document.getElementById('sendButton');
                    sendButton.disabled = true;
                    sendButton.textContent = 'Sending...';
                    
                    // Re-enable after a delay
                    setTimeout(() => {
                        sendButton.disabled = false;
                        sendButton.textContent = 'Send';
                    }, 1000);
                }

                function handleKeyPress(event) {
                    if (event.key === 'Enter') {
                        sendMessage();
                    }
                }

                function addContext() {
                    vscode.postMessage({ command: 'addContext' });
                }

                function setContext(context) {
                    currentContext = context;
                    const contextInfo = document.getElementById('contextInfo');
                    contextInfo.textContent = 'Context added: ' + context;
                    console.log('Context set to:', context);
                }

                // Listen for messages from the extension
                window.addEventListener('message', event => {
                    const message = event.data;
                    switch (message.command) {
                        case 'streamChunk':
                            streamChunk(message.chunk);
                            break;
                        case 'setContext':
                            setContext(message.context);
                            break;
                        case 'error':
                            addMessage('Error: ' + message.error);
                            break;
                    }
                });

                // Add welcome message
                addMessage('Hello! How can I assist you today?');
            </script>
        </body>
        </html>
    `;
}

export function deactivate() {}
