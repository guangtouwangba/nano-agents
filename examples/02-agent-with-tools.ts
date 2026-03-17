/**
 * Example 02 — Agent with Tools
 *
 * Demonstrates the `tool()` helper for defining typed function-call tools.
 * The agent is given two tools:
 *   - `calculator` — real arithmetic via plain JS
 *   - `get_weather`  — mocked weather data (no API key required)
 *
 * The model decides when and how to call each tool; the framework handles
 * the call-execute-respond loop automatically up to `maxTurns`.
 *
 * Run:
 *   OPENAI_API_KEY=sk-... tsx examples/02-agent-with-tools.ts
 */

import { Agent, tool } from '../src';

// ─── Tool 1: Calculator ───────────────────────────────────────────────────────
//
// `tool()` is a thin typed wrapper around the Tool interface.
// `parameters` uses a JSON Schema object subset — define `properties` and
// mark required fields so the model knows exactly what arguments to pass.

const calculator = tool<{ expression: string }, number>({
  name: 'calculator',
  description:
    'Evaluates a mathematical expression and returns the numeric result. ' +
    'Supports +, -, *, /, parentheses, and exponentiation (**). ' +
    'Example: "42 * 17" → 714.',
  parameters: {
    type: 'object',
    properties: {
      expression: {
        type: 'string',
        description: 'A valid JavaScript arithmetic expression, e.g. "3 * (4 + 2)".',
      },
    },
    required: ['expression'],
  },
  // `execute` is called by the framework after the model emits a tool_call.
  // The return value is serialised to JSON and fed back as a tool message.
  execute({ expression }) {
    // NOTE: using Function() for demo purposes — sanitise in production.
    const result = Function(`'use strict'; return (${expression})`)() as number;
    return result;
  },
});

// ─── Tool 2: Weather (mocked) ─────────────────────────────────────────────────
//
// Marking params and return types explicitly helps TypeScript catch mismatches
// inside `execute`, even though the runtime data is mocked here.

interface WeatherParams {
  city: string;
  units?: 'celsius' | 'fahrenheit';
}

interface WeatherResult {
  city: string;
  temperature: number;
  units: string;
  condition: string;
  humidity: number;
}

const MOCK_WEATHER: Record<string, { temperature: number; condition: string; humidity: number }> = {
  tokyo:    { temperature: 18, condition: 'Partly cloudy', humidity: 62 },
  london:   { temperature: 11, condition: 'Overcast',      humidity: 80 },
  new_york: { temperature: 22, condition: 'Sunny',         humidity: 45 },
  sydney:   { temperature: 26, condition: 'Clear',         humidity: 55 },
};

const getWeather = tool<WeatherParams, WeatherResult>({
  name: 'get_weather',
  description:
    'Returns the current weather for a given city. ' +
    'Data is mocked for demo purposes.',
  parameters: {
    type: 'object',
    properties: {
      city: {
        type: 'string',
        description: 'The city name, e.g. "Tokyo" or "London".',
      },
      units: {
        type: 'string',
        description: 'Temperature units. Defaults to celsius.',
        enum: ['celsius', 'fahrenheit'],
        default: 'celsius',
      },
    },
    required: ['city'],
  },
  execute({ city, units = 'celsius' }) {
    const key = city.toLowerCase().replace(/\s+/g, '_');
    const data = MOCK_WEATHER[key] ?? { temperature: 20, condition: 'Unknown', humidity: 50 };

    const temperature =
      units === 'fahrenheit' ? Math.round(data.temperature * 9 / 5 + 32) : data.temperature;

    return { city, temperature, units, condition: data.condition, humidity: data.humidity };
  },
});

// ─── Agent ────────────────────────────────────────────────────────────────────

const agent = new Agent({
  name: 'assistant',
  model: 'gpt-4o',
  instructions:
    'You are a helpful assistant that can do arithmetic and check the weather. ' +
    'Always show your working when doing calculations.',
  tools: [calculator, getWeather],
  // Allow up to 6 tool-call rounds before the agent is forced to respond.
  maxTurns: 6,
});

// ─── Run ──────────────────────────────────────────────────────────────────────

const result = await agent.run(
  'What is 42 * 17? Also, what is the weather in Tokyo?',
);

console.log(result.output);
