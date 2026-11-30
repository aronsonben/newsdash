# NewsDash

A modern single page application built with Vite, React, and TypeScript. Powered by Google Gemini 3.1 Flash with Google Search grounding for AI-enhanced news discovery.

## Features

- Vite + React + TypeScript
- React Router for SPA routing
- ESLint + Prettier configured for TS/React
- **Google Gemini 3.1 Flash with Google Search grounding** for real-time web-grounded AI responses
- Vercel for hosting, deployment & serverless functions
- Typed API client with environment-based configuration
- Minimal, clean UI with a header and chat panel

## AI Provider Setup

### Google Gemini (Recommended)

1. Get your API key from [Google AI Studio](https://aistudio.google.com/apikey)
2. Add to `.env.local`:
   ```sh
   VITE_GEMINI_API_KEY=your_api_key_here
   ```

The Gemini client uses the **gemini-3.1-flash-lite** model with Google Search grounding enabled, allowing it to search the web and provide up-to-date information with citations.


## Roadmap

A broad list of features that I hope to implement at somepoint soon or in the future.

- Topic Tracker - keep an eye on specific climate-related topics and keywords to track latest news updates over time
- Historical Context - improve the AI response to build on existing knowledge about past events on certain topics
- Custom & Flexible Sources - allow users to pick & choose their own news sources to include, including support for smaller publications
- Prompt Customization per City and Region
- Multi-LLM Use