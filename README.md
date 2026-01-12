# 💰 Finance Agent 

An AI-powered finance agent who understand natural language and can perform calculations.
Built as a modular foundation that will grow with additional tools and capabilities over time.

![TypeScript](https://img.shields.io/badge/TypeScript-007ACC?style=flat&logo=typescript&logoColor=white)
![OpenAI](https://img.shields.io/badge/OpenAI-412991?style=flat&logo=openai&logoColor=white)
![Bun](https://img.shields.io/badge/Bun-000000?style=flat&logo=bun&logoColor=white)

## ✨ Features

- **6 finance tools** with natural language processing
- **3-layer** error handling for robust execution
- **Zod schema** validation for safe parameters
- **Context management** for longer conversations

## 🛠️ Available Tools
| Tool                    | Description                            |
|-------------------------|-----------------------------------------|
| `time`                  | Report current time and date            |
| `calculator`            | Basic arithmetic and complex expressions |
| `tip_calculator` | Calculate tip and total amount |
| `loan_calculator` | Calculate monthly loan payments |
| `savings_calculator` | Calculate monthly savings for goals |
| `unit_converter` | Convert length, weight, temperature |
| `percentage_calculator` | All kinds of percentage calculations |

## 🚀 Quick Start

### Requirements

- [Bun](https://bun.sh) installed
- OpenAI API Key

### Installation

```bash
# Clone repository
git clone https://github.com/DEIN-USERNAME/finance-agent.git
cd finance-agent

# Install dependencies
bun install

# Configure environment
cp .env.example .env
# Then edit .env and add OPENAI_API_KEY

# Start
bun run agent.ts
```
## 💬 Example Queries

```
"What is 1500 * 12?"
"Calculate the tip for 85 euros"
"What is the monthly payment for a €200,000 loan at 4% over 25 years?"
"I want to save €10,000 in 2 years. How much per month?"
"Convert 100 km to miles"
"By what percentage did the price increase from €80 to €100?"
```

## 🏗️ Architecture

```
User Input (natural language)
        ↓
    Agent Loop
        ↓
    LLM (GPT-4o-mini)
        ↓
   Tool Call? ──No──→ Final Answer
        ↓ Yes
   ┌─────────────────────────────┐
   │   3-Layer Error Handling   │
   │   1. Tool exists?          │
   │   2. Parameters valid?     │
   │      (Zod)                 │
   │   3. Execution OK?         │
   └─────────────────────────────┘
        ↓
   Tool Result
        ↓
   Back to LLM
        ↓
   Natural Response
```

## 🔧 Tech Stack

- **Runtime:** Bun
- **Language:** TypeScript
- **Validation:** Zod
- **LLM:** OpenAI GPT-4o-mini
- **Deployment:** Railway

## 📁 Project Structure

```
finance-agent/
├── agent.ts        # Main code (tools, agent loop, tests)
├── package.json    # Dependencies
├── .env.example    # Environment template
├── .env            # Environment (not in Git!)
├── .gitignore      # Git ignore rules
└── README.md       # This file
```

## 🧪 Tests

The agent comes with 12 built-in tests:

```bash
bun run agent.ts
```

Tests cover:
- Basic arithmetic
- Tip calculations
- Loan calculations
- Savings goal calculations
- Unit conversions
- Percentage calculations
- Combined queries

