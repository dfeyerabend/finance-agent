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

// Tool 1: Time Tool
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

// Tool 2: Grundrechenarten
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

// Tool 3: Trinkgeld-Rechner
// Berechnet Trinkgeld und Gesamtbetrag für Restaurant-Rechnungen
const tipCalculatorTool: Tool<{ amount: number; tipPercent: number }> = {
    name: "tip_calculator",
    description: "Berechnet Trinkgeld und Gesamtbetrag. Nutze für Restaurant-Rechnungen. Parameter: amount (Rechnungsbetrag), tipPercent (Trinkgeld in %, default 15)",
    schema: z.object({
        amount: z.number().positive().describe("Rechnungsbetrag in Euro"),
        tipPercent: z.number().min(0).max(100).default(15).describe("Trinkgeld in Prozent (0-100, default: 15)")
    }),
    execute: async (params: { amount: number; tipPercent: number }) => {
        const tipAmount = params.amount * (params.tipPercent / 100);
        const totalAmount = params.amount + tipAmount;

        return {
            success: true,
            originalAmount: params.amount,
            tipPercent: params.tipPercent,
            tipAmount: Math.round(tipAmount * 100) / 100,
            totalAmount: Math.round(totalAmount * 100) / 100
        };
    }
};

// Tool 4: Kredit-Rechner
// Berechnet monatliche Rate für ein Darlehen
const loanCalculatorTool: Tool<{ principal: number; annualRate: number; years: number }> = {
    name: "loan_calculator",
    description: "Berechnet die monatliche Rate für einen Kredit/Darlehen. Parameter: principal (Kreditsumme), annualRate (Jahreszins in %), years (Laufzeit in Jahren)",
    schema: z.object({
        principal: z.number().positive().describe("Kreditsumme in Euro"),
        annualRate: z.number().min(0).max(50).describe("Jahreszins in Prozent (z.B. 5 für 5%)"),
        years: z.number().int().positive().max(50).describe("Laufzeit in Jahren")
    }),
    execute: async (params: { principal: number; annualRate: number; years: number }) => {
        const monthlyRate = params.annualRate / 100 / 12;  // Monatlicher Zinssatz
        const numPayments = params.years * 12;              // Anzahl der Zahlungen

        // Formel für Annuitätendarlehen
        // M = P * [r(1+r)^n] / [(1+r)^n - 1]
        let monthlyPayment: number;

        if (monthlyRate === 0) {
            // Sonderfall: 0% Zinsen
            monthlyPayment = params.principal / numPayments;
        } else {
            const factor = Math.pow(1 + monthlyRate, numPayments);
            monthlyPayment = params.principal * (monthlyRate * factor) / (factor - 1);
        }

        const totalPayment = monthlyPayment * numPayments;
        const totalInterest = totalPayment - params.principal;

        return {
            success: true,
            principal: params.principal,
            annualRate: params.annualRate,
            years: params.years,
            monthlyPayment: Math.round(monthlyPayment * 100) / 100,
            totalPayment: Math.round(totalPayment * 100) / 100,
            totalInterest: Math.round(totalInterest * 100) / 100
        };
    }
};

// Tool 5: Sparziel-Rechner
// Berechnet wie viel monatlich gespart werden muss
const savingsCalculatorTool: Tool<{ goal: number; months: number; currentSavings: number }> = {
    name: "savings_calculator",
    description: "Berechnet wie viel monatlich gespart werden muss um ein Ziel zu erreichen. Parameter: goal (Zielbetrag), months (Anzahl Monate), currentSavings (bereits gespart, default 0)",
    schema: z.object({
        goal: z.number().positive().describe("Sparziel in Euro"),
        months: z.number().int().positive().max(600).describe("Anzahl der Monate"),
        currentSavings: z.number().min(0).default(0).describe("Bereits angespartes Geld (default: 0)")
    }),
    execute: async (params: { goal: number; months: number; currentSavings: number }) => {
        const remaining = params.goal - params.currentSavings;

        if (remaining <= 0) {
            return {
                success: true,
                message: "Glückwunsch! Du hast dein Sparziel bereits erreicht!",
                goal: params.goal,
                currentSavings: params.currentSavings,
                monthlyRequired: 0,
                alreadyReached: true
            };
        }

        const monthlyRequired = remaining / params.months;
        const weeklyRequired = monthlyRequired / 4.33;  // Durchschnittliche Wochen pro Monat
        const dailyRequired = monthlyRequired / 30;

        return {
            success: true,
            goal: params.goal,
            currentSavings: params.currentSavings,
            remaining: Math.round(remaining * 100) / 100,
            months: params.months,
            monthlyRequired: Math.round(monthlyRequired * 100) / 100,
            weeklyRequired: Math.round(weeklyRequired * 100) / 100,
            dailyRequired: Math.round(dailyRequired * 100) / 100
        };
    }
};

// Tool 6: Einheiten-Umrechner
// Konvertiert zwischen verschiedenen Einheiten
const unitConverterTool: Tool<{ value: number; from: string; to: string }> = {
    name: "unit_converter",
    description: "Konvertiert zwischen Einheiten. Unterstützt: Länge (km, m, cm, mm, miles, feet, inches), Gewicht (kg, g, mg, lb, oz), Temperatur (celsius, fahrenheit, kelvin)",
    schema: z.object({
        value: z.number().describe("Der Wert der umgerechnet werden soll"),
        from: z.string().describe("Ausgangseinheit (z.B. 'km', 'celsius', 'kg')"),
        to: z.string().describe("Zieleinheit (z.B. 'miles', 'fahrenheit', 'lb')")
    }),
    execute: async (params: { value: number; from: string; to: string }) => {
        const from = params.from.toLowerCase();
        const to = params.to.toLowerCase();

        // Längen-Konvertierung (alles zu Metern, dann zur Zieleinheit)
        const lengthToMeters: Record<string, number> = {
            km: 1000, m: 1, cm: 0.01, mm: 0.001,
            miles: 1609.34, feet: 0.3048, ft: 0.3048, inches: 0.0254, inch: 0.0254, in: 0.0254
        };

        // Gewicht-Konvertierung (alles zu Gramm, dann zur Zieleinheit)
        const weightToGrams: Record<string, number> = {
            kg: 1000, g: 1, mg: 0.001,
            lb: 453.592, lbs: 453.592, oz: 28.3495
        };

        // Temperatur-Konvertierung
        if (['celsius', 'fahrenheit', 'kelvin', 'c', 'f', 'k'].includes(from) &&
            ['celsius', 'fahrenheit', 'kelvin', 'c', 'f', 'k'].includes(to)) {

            // Normalize to full names
            const fromUnit = from === 'c' ? 'celsius' : from === 'f' ? 'fahrenheit' : from === 'k' ? 'kelvin' : from;
            const toUnit = to === 'c' ? 'celsius' : to === 'f' ? 'fahrenheit' : to === 'k' ? 'kelvin' : to;

            // Convert to Celsius first
            let celsius: number;
            if (fromUnit === 'celsius') celsius = params.value;
            else if (fromUnit === 'fahrenheit') celsius = (params.value - 32) * 5/9;
            else celsius = params.value - 273.15;  // kelvin

            // Convert from Celsius to target
            let result: number;
            if (toUnit === 'celsius') result = celsius;
            else if (toUnit === 'fahrenheit') result = celsius * 9/5 + 32;
            else result = celsius + 273.15;  // kelvin

            return {
                success: true,
                original: `${params.value} ${from}`,
                converted: `${Math.round(result * 100) / 100} ${to}`,
                value: Math.round(result * 100) / 100
            };
        }

        // Längen-Konvertierung
        if (lengthToMeters[from] && lengthToMeters[to]) {
            const meters = params.value * lengthToMeters[from];
            const result = meters / lengthToMeters[to];

            return {
                success: true,
                original: `${params.value} ${from}`,
                converted: `${Math.round(result * 10000) / 10000} ${to}`,
                value: Math.round(result * 10000) / 10000
            };
        }

        // Gewicht-Konvertierung
        if (weightToGrams[from] && weightToGrams[to]) {
            const grams = params.value * weightToGrams[from];
            const result = grams / weightToGrams[to];

            return {
                success: true,
                original: `${params.value} ${from}`,
                converted: `${Math.round(result * 10000) / 10000} ${to}`,
                value: Math.round(result * 10000) / 10000
            };
        }

        return {
            success: false,
            error: `Konvertierung von '${from}' zu '${to}' nicht unterstützt. Unterstützte Einheiten: km, m, cm, mm, miles, feet, inches (Länge), kg, g, mg, lb, oz (Gewicht), celsius, fahrenheit, kelvin (Temperatur)`
        };
    }
};

// Tool 7: Prozent-Rechner
// Verschiedene Prozentberechnungen
const percentageCalculatorTool: Tool<{ mode: 'of' | 'change' | 'what'; value1: number; value2: number }> = {
    name: "percentage_calculator",
    description: "Berechnet Prozente. Modi: 'of' (X% von Y), 'change' (Prozentuale Änderung von X zu Y), 'what' (X ist wieviel % von Y)",
    schema: z.object({
        mode: z.enum(['of', 'change', 'what']).describe("Berechnungsmodus: 'of', 'change', oder 'what'"),
        value1: z.number().describe("Erster Wert"),
        value2: z.number().describe("Zweiter Wert")
    }),
    execute: async (params: { mode: 'of' | 'change' | 'what'; value1: number; value2: number }) => {
        switch (params.mode) {
            case 'of':
                // X% von Y
                const ofResult = (params.value1 / 100) * params.value2;
                return {
                    success: true,
                    calculation: `${params.value1}% von ${params.value2}`,
                    result: Math.round(ofResult * 100) / 100
                };

            case 'change':
                // Prozentuale Änderung von X zu Y
                if (params.value1 === 0) {
                    return { success: false, error: "Division durch Null: Startwert darf nicht 0 sein" };
                }
                const changeResult = ((params.value2 - params.value1) / params.value1) * 100;
                return {
                    success: true,
                    calculation: `Änderung von ${params.value1} zu ${params.value2}`,
                    result: Math.round(changeResult * 100) / 100,
                    direction: changeResult >= 0 ? "Zunahme" : "Abnahme"
                };

            case 'what':
                // X ist wieviel % von Y?
                if (params.value2 === 0) {
                    return { success: false, error: "Division durch Null: Bezugswert darf nicht 0 sein" };
                }
                const whatResult = (params.value1 / params.value2) * 100;
                return {
                    success: true,
                    calculation: `${params.value1} ist X% von ${params.value2}`,
                    result: Math.round(whatResult * 100) / 100
                };

            default:
                return { success: false, error: "Ungültiger Modus" };
        }
    }
};

// =============================================================================
// ALL TOOLS
// =============================================================================

const allTools: Array<Tool<any>> = [
    timeTool,
    calculatorTool,
    tipCalculatorTool,
    loanCalculatorTool,
    savingsCalculatorTool,
    unitConverterTool,
    percentageCalculatorTool
];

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

        // Date
        {name: "Datum", query: "Welche Uhrzeit haben wir grade und welches Datum ist heute?"},

        // Basic Calculator
        {name: "Grundrechnung", query: "Was ist 1500 * 12?"},
        {name: "Komplexe Rechnung", query: "Berechne (500 + 300) * 1.19"},

        // Tip Calculator
        { name: "Trinkgeld Standard", query: "Ich habe eine Rechnung von 85 Euro. Wie viel Trinkgeld sollte ich geben?" },
        { name: "Trinkgeld Custom", query: "Berechne 20% Trinkgeld für eine Rechnung von 120 Euro" },

        // Loan Calculator
        { name: "Kredit", query: "Ich möchte 200.000 Euro Kredit aufnehmen bei 4% Zinsen für 25 Jahre. Wie hoch ist die monatliche Rate?" },

        // Savings Calculator
        { name: "Sparziel", query: "Ich möchte in 2 Jahren 10.000 Euro sparen. Ich habe bereits 2000 Euro. Wie viel muss ich monatlich sparen?" },

        // Unit Converter
        { name: "Länge", query: "Wie viel sind 100 Kilometer in Meilen?" },
        { name: "Temperatur", query: "Rechne 30 Grad Celsius in Fahrenheit um" },
        { name: "Gewicht", query: "Wie viel sind 75 kg in Pfund?" },

        // Percentage Calculator
        { name: "Prozent von", query: "Was sind 15% von 200?" },
        { name: "Prozentuale Änderung", query: "Um wie viel Prozent ist der Preis gestiegen wenn er von 80 auf 100 Euro ging?" },

        // Kombiniert
        { name: "Kombiniert", query: "Ich verdiene 3500 Euro im Monat. Wie viel sind das im Jahr und wie viel davon sind 42% Steuern?" }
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
