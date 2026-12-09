# Harsh Chess

A small website for playing chess against Gemini. The board validates every move in the browser; the Node server keeps the Gemini API key private and rejects moves that are not legal.

## Run locally

1. Copy `.env.example` to `.env` and put your Google AI Studio key in `GEMINI_API_KEY`.
2. Run `npm start` and open `http://localhost:3000`.

Run `npm install` once to install Stockfish.js. The chess rules library is loaded from jsDelivr in the browser.

## Deploy on Render

1. Push this folder to a GitHub repository.
2. In Render, create a **Blueprint** from that repository; Render will read `render.yaml` and start the Node website.
3. In the Render service's **Environment** settings, add `GEMINI_API_KEY` with your Google AI Studio key, then redeploy.

The app uses the `PORT` value supplied by Render. Keep the API key in Render's environment settings; never add it to `script.js` or commit `.env`.

The model defaults to `gemini-3.5-flash-lite` with `low` thinking and a small output budget for faster API replies. If Gemini returns an overload, quota, key, or network error, the website switches to Stockfish.js for the rest of that browser tab and stops sending Gemini requests. Stockfish runs in the browser using its 1.7 MB lite single-threaded WASM engine; no chess position is sent to another service. The five-second display is a response target, not a hard timeout: actual Gemini latency depends on Google's service and network.

Stockfish.js 19.0.1 is distributed under GPL-3.0. Its browser engine files are served from the installed npm package. See the [Stockfish.js source and license](https://github.com/nmrugg/stockfish.js).
