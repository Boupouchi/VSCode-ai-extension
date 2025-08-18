import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';

export interface FileContext {
    path: string;
    content: string;
    language: string;
    imports: string[];
    exports: string[];
    functions: string[];
    classes: string[];
}

export interface ProjectContext {
    files: FileContext[];
    relationships: Map<string, string[]>;
    patterns: string[];
}

export class FileAnalyzer {
    private workspaceRoot: string;

    constructor() {
        this.workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath || '';
    }

    /**
     * Extract [INCLUDE: path] directives from a prompt
     */
    public extractIncludeDirectives(prompt: string): string[] {
        const includeRegex = /\[INCLUDE:\s*([^\]]+)\]/g;
        const matches = prompt.match(includeRegex);
        if (!matches) return [];

        return matches.map(match => {
            const pathMatch = match.match(/\[INCLUDE:\s*([^\]]+)\]/);
            return pathMatch ? pathMatch[1].trim() : '';
        }).filter(Boolean);
    }

    /**
     * Check if a prompt contains [INCLUDE:] directives
     */
    public hasIncludeDirectives(prompt: string): boolean {
        return /\[INCLUDE:\s*[^\]]+\]/.test(prompt);
    }

    /**
     * Generate a context request prompt when no files are included
     */
    public getContextRequestPrompt(originalPrompt: string): string {
        return `${originalPrompt}\n\nTo provide better assistance, please specify which files I should reference using the [INCLUDE: path/to/file.js] syntax.`;
    }

    /**
     * Analyze files specified in [INCLUDE:] directives
     */
    public async analyzeIncludedFiles(filePaths: string[]): Promise<FileContext[]> {
        const contexts: FileContext[] = [];

        for (const filePath of filePaths) {
            try {
                const context = await this.analyzeFile(filePath);
                if (context) {
                    contexts.push(context);
                }
            } catch (error) {
                console.warn(`Failed to analyze file ${filePath}:`, error);
            }
        }

        return contexts;
    }

    /**
     * Analyze a single file
     */
    public async analyzeFile(filePath: string): Promise<FileContext | null> {
        try {
            const resolvedPath = this.resolvePath(filePath);
            if (!resolvedPath || !fs.existsSync(resolvedPath)) {
                return null;
            }

            const content = fs.readFileSync(resolvedPath, 'utf-8');
            const language = this.detectLanguage(resolvedPath);
            
            return {
                path: filePath,
                content,
                language,
                imports: this.extractImports(content, language),
                exports: this.extractExports(content, language),
                functions: this.extractFunctions(content, language),
                classes: this.extractClasses(content, language)
            };
        } catch (error) {
            console.error(`Error analyzing file ${filePath}:`, error);
            return null;
        }
    }

    /**
     * Resolve relative paths to absolute paths
     */
    private resolvePath(filePath: string): string | null {
        if (path.isAbsolute(filePath)) {
            return filePath;
        }

        if (this.workspaceRoot) {
            return path.resolve(this.workspaceRoot, filePath);
        }

        return null;
    }

    /**
     * Detect programming language from file extension
     */
    private detectLanguage(filePath: string): string {
        const ext = path.extname(filePath).toLowerCase();
        const languageMap: { [key: string]: string } = {
            '.js': 'javascript',
            '.ts': 'typescript',
            '.jsx': 'javascript',
            '.tsx': 'typescript',
            '.py': 'python',
            '.java': 'java',
            '.cpp': 'cpp',
            '.c': 'c',
            '.cs': 'csharp',
            '.go': 'go',
            '.rs': 'rust',
            '.php': 'php',
            '.rb': 'ruby',
            '.swift': 'swift',
            '.kt': 'kotlin',
            '.scala': 'scala',
            '.html': 'html',
            '.css': 'css',
            '.scss': 'scss',
            '.sass': 'sass',
            '.less': 'less',
            '.json': 'json',
            '.xml': 'xml',
            '.yaml': 'yaml',
            '.yml': 'yaml',
            '.toml': 'toml',
            '.ini': 'ini',
            '.conf': 'conf',
            '.sh': 'bash',
            '.bash': 'bash',
            '.zsh': 'bash',
            '.fish': 'bash',
            '.ps1': 'powershell',
            '.bat': 'batch',
            '.cmd': 'batch',
            '.sql': 'sql',
            '.r': 'r',
            '.m': 'matlab',
            '.scm': 'scheme',
            '.lisp': 'lisp',
            '.clj': 'clojure',
            '.hs': 'haskell',
            '.ml': 'ocaml',
            '.fs': 'fsharp',
            '.d': 'd',
            '.nim': 'nim',
            '.v': 'verilog',
            '.sv': 'systemverilog',
            '.vhdl': 'vhdl',
            '.asm': 'assembly',
            '.s': 'assembly',
            '.ll': 'llvm',
            '.bc': 'llvm',
            '.wat': 'webassembly',
            '.wasm': 'webassembly'
        };

        return languageMap[ext] || 'text';
    }

    /**
     * Extract import statements from code
     */
    private extractImports(content: string, language: string): string[] {
        const imports: string[] = [];
        
        switch (language) {
            case 'javascript':
            case 'typescript':
                const jsImportRegex = /import\s+(?:(?:\{[^}]*\}|\*\s+as\s+\w+|\w+)(?:\s*,\s*(?:\{[^}]*\}|\*\s+as\s+\w+|\w+))*\s+from\s+)?['"`]([^'"`]+)['"`]/g;
                let match;
                while ((match = jsImportRegex.exec(content)) !== null) {
                    if (match[1]) imports.push(match[1]);
                }
                break;
                
            case 'python':
                const pyImportRegex = /(?:from\s+([\w.]+)\s+import|import\s+([\w.]+))/g;
                while ((match = pyImportRegex.exec(content)) !== null) {
                    if (match[1]) imports.push(match[1]);
                    if (match[2]) imports.push(match[2]);
                }
                break;
                
            case 'java':
                const javaImportRegex = /import\s+([\w.]+);/g;
                while ((match = javaImportRegex.exec(content)) !== null) {
                    if (match[1]) imports.push(match[1]);
                }
                break;
        }
        
        return imports;
    }

    /**
     * Extract export statements from code
     */
    private extractExports(content: string, language: string): string[] {
        const exports: string[] = [];
        
        switch (language) {
            case 'javascript':
            case 'typescript':
                const jsExportRegex = /export\s+(?:default\s+)?(?:function\s+(\w+)|class\s+(\w+)|const\s+(\w+)|let\s+(\w+)|var\s+(\w+)|(\w+))/g;
                let match;
                while ((match = jsExportRegex.exec(content)) !== null) {
                    for (let i = 1; i < match.length; i++) {
                        if (match[i]) exports.push(match[i]);
                    }
                }
                break;
                
            case 'python':
                const pyExportRegex = /__all__\s*=\s*\[([^\]]+)\]/g;
                while ((match = pyExportRegex.exec(content)) !== null) {
                    if (match[1]) {
                        const items = match[1].split(',').map(item => item.trim().replace(/['"]/g, ''));
                        exports.push(...items);
                    }
                }
                break;
        }
        
        return exports;
    }

    /**
     * Extract function definitions from code
     */
    private extractFunctions(content: string, language: string): string[] {
        const functions: string[] = [];
        
        switch (language) {
            case 'javascript':
            case 'typescript':
                const jsFuncRegex = /(?:function\s+(\w+)|(?:const|let|var)\s+(\w+)\s*=\s*(?:async\s+)?function|(?:const|let|var)\s+(\w+)\s*=\s*(?:async\s+)?\([^)]*\)\s*=>)/g;
                let match;
                while ((match = jsFuncRegex.exec(content)) !== null) {
                    for (let i = 1; i < match.length; i++) {
                        if (match[i]) functions.push(match[i]);
                    }
                }
                break;
                
            case 'python':
                const pyFuncRegex = /def\s+(\w+)\s*\(/g;
                while ((match = pyFuncRegex.exec(content)) !== null) {
                    if (match[1]) functions.push(match[1]);
                }
                break;
                
            case 'java':
                const javaFuncRegex = /(?:public|private|protected|static)?\s*(?:final\s+)?(?:[\w<>[\]]+\s+)?(\w+)\s*\([^)]*\)/g;
                while ((match = javaFuncRegex.exec(content)) !== null) {
                    if (match[1] && !['if', 'for', 'while', 'switch', 'catch'].includes(match[1])) {
                        functions.push(match[1]);
                    }
                }
                break;
        }
        
        return functions;
    }

    /**
     * Extract class definitions from code
     */
    private extractClasses(content: string, language: string): string[] {
        const classes: string[] = [];
        
        switch (language) {
            case 'javascript':
            case 'typescript':
                const jsClassRegex = /class\s+(\w+)/g;
                let match;
                while ((match = jsClassRegex.exec(content)) !== null) {
                    if (match[1]) classes.push(match[1]);
                }
                break;
                
            case 'python':
                const pyClassRegex = /class\s+(\w+)/g;
                while ((match = pyClassRegex.exec(content)) !== null) {
                    if (match[1]) classes.push(match[1]);
                }
                break;
                
            case 'java':
                const javaClassRegex = /(?:public\s+)?class\s+(\w+)/g;
                while ((match = javaClassRegex.exec(content)) !== null) {
                    if (match[1]) classes.push(match[1]);
                }
                break;
        }
        
        return classes;
    }

    /**
     * Analyze relationships between files
     */
    public analyzeFileRelationships(files: FileContext[]): Map<string, string[]> {
        const relationships = new Map<string, string[]>();
        
        for (const file of files) {
            const relatedFiles: string[] = [];
            
            for (const importPath of file.imports) {
                const relatedFile = this.findRelatedFile(importPath, files);
                if (relatedFile) {
                    relatedFiles.push(relatedFile);
                }
            }
            
            relationships.set(file.path, relatedFiles);
        }
        
        return relationships;
    }

    /**
     * Find a file that matches an import path
     */
    private findRelatedFile(importPath: string, files: FileContext[]): string | null {
        // Simple matching - could be enhanced with more sophisticated path resolution
        for (const file of files) {
            const fileName = path.basename(file.path, path.extname(file.path));
            if (importPath.includes(fileName) || fileName.includes(importPath.split('/').pop() || '')) {
                return file.path;
            }
        }
        return null;
    }

    /**
     * Extract common patterns from the codebase
     */
    public extractProjectPatterns(files: FileContext[]): string[] {
        const patterns: string[] = [];
        
        // Analyze coding style patterns
        const hasAsyncAwait = files.some(f => f.content.includes('async') && f.content.includes('await'));
        const hasPromises = files.some(f => f.content.includes('Promise'));
        const hasClasses = files.some(f => f.classes.length > 0);
        const hasFunctions = files.some(f => f.functions.length > 0);
        
        if (hasAsyncAwait) patterns.push('Uses async/await pattern');
        if (hasPromises) patterns.push('Uses Promise-based operations');
        if (hasClasses) patterns.push('Object-oriented design with classes');
        if (hasFunctions) patterns.push('Functional programming approach');
        
        return patterns;
    }

    /**
     * Generate a comprehensive context prompt for the AI
     */
    public generateContextPrompt(files: FileContext[], originalPrompt: string): string {
        let contextPrompt = `Based on the following project files, please answer: ${originalPrompt}\n\n`;
        
        contextPrompt += `**Project Context:**\n`;
        
        for (const file of files) {
            contextPrompt += `\n**File: ${file.path}**\n`;
            contextPrompt += `Language: ${file.language}\n`;
            
            if (file.functions.length > 0) {
                contextPrompt += `Functions: ${file.functions.join(', ')}\n`;
            }
            
            if (file.classes.length > 0) {
                contextPrompt += `Classes: ${file.classes.join(', ')}\n`;
            }
            
            if (file.imports.length > 0) {
                contextPrompt += `Imports: ${file.imports.join(', ')}\n`;
            }
            
            contextPrompt += `\n**Content:**\n\`\`\`${file.language}\n${file.content}\n\`\`\`\n`;
        }
        
        return contextPrompt;
    }

    /**
     * Check if the provided context is sufficient for the request
     */
    public isContextSufficient(files: FileContext[], prompt: string): boolean {
        // Simple heuristic - could be enhanced with more sophisticated analysis
        const promptKeywords = prompt.toLowerCase().split(/\s+/);
        const fileKeywords = files.flatMap(f => [
            ...f.functions.map(func => func.toLowerCase()),
            ...f.classes.map(cls => cls.toLowerCase()),
            ...f.imports.map(imp => imp.toLowerCase())
        ]);
        
        const relevantKeywords = promptKeywords.filter(keyword => 
            fileKeywords.some(fileKeyword => fileKeyword.includes(keyword))
        );
        
        return relevantKeywords.length > 0 || files.length > 0;
    }
}
