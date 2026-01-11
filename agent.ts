// =============================================================================
// FINANCE AGENT
// Ein KI-Assistent für finanzielle Berechnungen
// Built with: Bun, TypeScript, Zod, OpenAI
// =============================================================================

import { z } from "zod";
import OpenAI from "openai";

// OpenAI Client - liest OPENAI_API_KEY aus Environment
const openai = new OpenAI();

// =============================================================================
// Variable definitions
// =============================================================================
const TIME_OUT_LIMIT = 5000;
const MAX_ITERATIONS = 10;
const MAX_HISTORY_LENGTH = 12;

// =============================================================================
// TOOL DEFINITIONS
// =============================================================================

// Sichere Tool-Ausführung
// Fängt alle Fehler ab und gibt standardisiertes Format zurück
interface ToolResult {
    success: boolean;
    error?: string; //error? means the value can be missing (e.g. success: true)
    [key: string]: any; //This object may have any number of extra properties where the property name is string, this is to keep it flexible between tools
}

// Tool return definition
type Tool<TParams> = {
    name: string;
    description: string;
    schema: z.ZodType<TParams>;
    execute: (params: TParams) => Promise<ToolResult>;
};


// Tool 1: Grundrechenarten
// Führt mathematische Berechnungen durch
const calculatorTool: Tool<{ expression: string }> = {
    name: "calculator",
    description: "Führt mathematische Berechnungen durch. Nutze für: Addition, Subtraktion, Multiplikation, Division.",
    schema: z.object({
        expression: z.string().describe("Mathematischer Ausdruck als String, z.B. '25 * 4'")
    }),
    execute: async (params: {expression: string}) => {
        try {
            // Function() ist sicherer als eval()
            // "use strict" verhindert unsichere Operationen
            const result = Function(`"use strict"; return (${params.expression})`)();

            // Prüfe ob Ergebnis eine gültige Zahl ist
            if (typeof result !== `number` || isNaN(result) || !isFinite(result)) {
                return { success: false, error: "Ergebnis is keine gültige Zahl" };
            }
            return {
                success: true,
                expression: params.expression,
                result: Math.round(result * 100) / 100 // Auf 2 Dezimalstellen runden
            };
        } catch (error) {
            return { success: false, error: "Ungültiger mathematischer Ausdruck"}
        }
    }
};

const timeTool: Tool<{}> = {
    name: "current_time",
    description: "Gibt aktuelle Uhrzeit und Datum zurück. Nutze wenn jemand nach der Zeit fragt.",
    schema: z.object({}),
    execute: async () => {
        return {
            success: true,
            time: new Date().toLocaleTimeString("de-DE"),
            date: new Date().toLocaleDateString("de-DE")
        };
    }
};

// =============================================================================
// ALL TOOLS
// =============================================================================

const allTools: Array<Tool<any>> = [
    calculatorTool,
    timeTool
]

// =============================================================================
// ERROR HANDLING
// =============================================================================
// Timeout für Tool-Ausführung
// Verhindert dass ein Tool ewig hängt
async function executeWithTimeout<T>(
    asyncFunc: () => Promise<T>,
    timeoutMs: number = TIME_OUT_LIMIT
): Promise<T> {
    return Promise.race([
        asyncFunc(),
        new Promise<T>((_, reject) =>
            setTimeout(() => reject(new Error(`Timeout nach ${timeoutMs}ms`)), timeoutMs)
        )
    ]);
}


// Wrapper that runs a “tool” safely and always returns a consistent ToolResult object, even if the tool throws or times out.
async function safeExecuteTool(
    tool: Tool<any>, //Refers to the layout of the first tool in allTools - so all tools have name, description, schema, execute
    params: any,
    timeoutMs: number = TIME_OUT_LIMIT
): Promise<ToolResult> {
    try {
        const result = await executeWithTimeout(
            () => tool.execute(params),
            timeoutMs
        );
        return result;
    } catch (error) {
        console.error(`[TOOL ERROR] ${tool.name}:`, error);

        if (error instanceof Error && error.message.includes(`Timeout`)) {
            return {success: false, error: `Tool-Timeout nach ${timeoutMs}ms`};
        }

        return {
            success: false,
            error: `Tool-Ausführung fehlgeschlagen: ${error instanceof Error ? error.message : 'Unbekannter Fehler'}`
        };
    }
}

// =============================================================================
// SYSTEM PROMPT
// =============================================================================
const SYSTEM_PROMPT = `Du bist ein hilfreicher Finanz-Assistent mit Zugriff auf Berechnungs-Tools.

VERFÜGBARE TOOLS:
${allTools.map(t => `- ${t.name}: ${t.description}`).join("\n")}

REGELN:
1. Nutze die Tools für alle Berechnungen - rechne NICHT im Kopf
2. Antworte auf Deutsch
3. Sei präzise und erkläre die Ergebnisse verständlich
4. Bei Geldbeträgen immer € Symbol verwenden

TOOL FORMAT:
Wenn du ein Tool nutzen willst, antworte NUR mit diesem JSON:
{"tool": "tool_name", "params": {...}}

BEISPIELE:
- Rechnung: {"tool": "calculator", "params": {"expression": "1500 * 12"}}
- Trinkgeld: {"tool": "tip_calculator", "params": {"amount": 85.50, "tipPercent": 18}}
- Kredit: {"tool": "loan_calculator", "params": {"principal": 200000, "annualRate": 4.5, "years": 20}}
- Sparen: {"tool": "savings_calculator", "params": {"goal": 10000, "months": 24, "currentSavings": 2000}}
- Umrechnen: {"tool": "unit_converter", "params": {"value": 100, "from": "km", "to": "miles"}}
- Prozent: {"tool": "percentage_calculator", "params": {"mode": "of", "value1": 20, "value2": 150}}

Wenn du das Tool-Ergebnis hast, formuliere eine natürliche, hilfreiche Antwort.
Wenn kein Tool nötig ist, antworte normal ohne JSON.`;

// =============================================================================
// LLM CALL
// =============================================================================
async function callLLM(history: Array<{ role: string; content: string }>): Promise<string> {
    const response = await openai.chat.completions.create({
        model: "gpt-4o-mini",
        messages: history as any,
        temperature: 0.7
    });

    if (!response.choices[0]?.message?.content) {
        throw new Error("Keine Antwort vom LLM erhalten");
    }

    return response.choices[0].message.content;
}

// =============================================================================
// CONTEXT MANAGEMENT
// =============================================================================
function truncateHistory(history: Array<{ role:string; content:string }>): Array<{ role:string, content:string}> {
    if (history.length === 0) {
        // nothing to truncate
        return [];
    }

    if (history.length <= MAX_HISTORY_LENGTH) {
        return history;
    }

    // Behalte System Prompt (erste Message) + letzte N messages
    const systemMessage = history[0]!; // " exclamation = non-null assertion, appropriate to include after the prior length check - it just tells the compiler that this value will not be 0, so its stops reporting this as a problem
    const recentMessages = history.slice( -(MAX_HISTORY_LENGTH - 1)); //negative index, so the last messages are selected, -1 to exclude the very last messagr

    console.log(`[CONTEXT] History gekürzt: ${history.length} → ${recentMessages.length + 1} Messages`);

    return [ systemMessage, ...recentMessages];

}

// =============================================================================
// AGENT LOOP
// =============================================================================
// Build a chat history (history) with a system prompt, the user requests and agent replies

async function agentLoop(userInput: string): Promise<string> {
    console.log("\n🚀 Finance Agent startet...");
    console.log(`📝 Anfrage: "${userInput}"\n`);

    let history: Array<{ role: string; content: string }> = [
        { role: "system", content: SYSTEM_PROMPT},
        { role: "user", content: userInput }
    ];

    let iterations = 0;

    while (iterations < MAX_ITERATIONS) {
        iterations++;
        console.log(`Iteration ${iterations}`);

        // Context Management
        history = truncateHistory(history);

        //LLM aufrufen
        let response: string;
        try {
            response = await callLLM(history);
        } catch (error) {
            console.error("❌ LLM Error:", error)
            return "Sorry, there was an error while processing your request."
        }

        console.log(`🤖 LLM: ${response.substring(0, 100)}...`);

        // Prüfe auf Tool Call - looks for a JSON-style object that includes a "tool" key
        const toolMatch = response.match(/\{[\s\S]*"tool"[\s\S]*\}/);

        if (!toolMatch) {
            // Kein Tool Call = Finale Antwort!
            console.log("✨ Finale Antwort erhalten\\n")
            return response;
        }

        // Call parsen
        let toolCall: { tool: string; params?: Record<string, unknown> };

        try {
            toolCall = JSON.parse(toolMatch[0]); // returns { tool: "calculator", params: {expression: "2+2"}
        } catch {
            history.push({ role: "assistant", content: response });
            history.push({ role: "user", content: "Error: Ungültiges JSON Format. Bitte korrigiere das Format." });
            continue; //
        }

        console.log(`🔧 Tool: ${toolCall.tool}`);

        // LAYER 1: Tool finden
        const tool = allTools.find(t => t.name === toolCall.tool);

        if (!tool) {
            console.log(`❌ Tool nicht gefunden: ${toolCall.tool}`);
            history.push({ role: "assistant", content: response });
            history.push({
                role: "user",
                content: `Error: Tool "${toolCall.tool}" existiert nicht. Verfügbare Tools: ${allTools.map(t => t.name).join(", ")}`
            });
            continue; // Start loop again
        }

        // LAYER 2: Parameter validieren
        const validation = tool.schema.safeParse(toolCall.params || {});

        if (!validation.success) {
            const errors = validation.error.issues
                .map(i => `${i.path.join(".")}: ${i.message}`)
                .join("; ");

            console.log(`❌ Validation Error: ${errors}`);
            history.push({ role: "assistant", content: response });
            history.push({
                role: "user",
                content: `Error: Ungültige Parameter für ${toolCall.tool}: ${errors}`
            });
            continue;
        }

        // LAYER 3: Tool ausführen (mit Timeout und Error Handling)
        const result = await safeExecuteTool(tool, validation.data, TIME_OUT_LIMIT);

        if (!result.success) {
            console.log(`❌ Tool Error: ${result.error}`);
            history.push({ role: "assistant", content: response});
            history.push({
                role: "user",
                content: `Tool-Error: ${result.error}`
            });
            continue;
        }

        console.log(`✅ Result:`, result);
        history.push({ role: "assistant", content: response});
        history.push({
            role: "user",
            content: `Tool "${toolCall.tool}" Ergebnis: ${JSON.stringify(result)}`
        }); // Gives the agent the results back so it can translate into natural language - The Loop is done one more time until (!toolMatch) == False in which case: return response;
    }

    return `You have reached the maximum number of attempts (${MAX_ITERATIONS}). Please reformulate your request.`
}

// =============================================================================
// TESTS
// =============================================================================

async function runTests() {
    console.log("\n" + "═".repeat(70));
    console.log("💰 FINANCE AGENT - TEST SUITE");
    console.log("═".repeat(70));

    const tests = [
        // No tool
        {name: "Basic question", query: "Why is a raven like a writing desk?"},
        // Basic Calculator
        {name: "Grundrechnung", query: "Was ist 1500 * 12?"},
        {name: "Komplexe Rechnung", query: "Berechne (500 + 300) * 1.19"},

        // Date
        {name: "Datum", query: "Welche Uhrzeit haben wir grade und welches Datum ist heute?"},
    ];

    let passed = 0;
    let failed = 0;

    for (const test of tests) {
        console.log("\n" + "─".repeat(70));
        console.log(`📋 Test: ${test.name}`);
        console.log("─".repeat(70));

        try {
            const result = await agentLoop(test.query);
            console.log("\n📤 Antwort:");
            console.log(result);
            passed++;
        } catch (error) {
            console.error("\n❌ Test fehlgeschlagen:", error);
            failed++;
        }
    }

    console.log("\n" + "═".repeat(70));
    console.log(`📊 ERGEBNIS: ${passed} bestanden, ${failed} fehlgeschlagen`);
    console.log("═".repeat(70) + "\n");

}

// =============================================================================
// MAIN
// =============================================================================

async function main() {
    // Prüfe ob API Key gesetzt ist
    if (!process.env.OPENAI_API_KEY) {
        console.error("❌ OPENAI_API_KEY nicht gesetzt!");
        console.error("   Erstelle eine .env Datei mit: OPENAI_API_KEY=sk-...");
        process.exit(1);
    }

    console.log("🏦 Finance Agent v1.0");
    console.log("━".repeat(40));

    // Führe Tests aus
    await runTests();
}

// Start
main().catch(console.error);
