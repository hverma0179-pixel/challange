# Harsh Chess

A small website for playing chess against Gemini. The board validates every move in the browser; the Node server keeps the Gemini API key private and rejects moves that are not legal.

## Run locally

1. Copy `.env.example` to `.env` and put your Google AI Studio key in `GEMINI_API_KEY`.
2. Run `npm start` and open `http://localhost:3000`.

No npm packages are needed. The chess rules library is loaded from jsDelivr in the browser.

## Deploy on Render

1. Push this folder to a GitHub repository.
2. In Render, create a **Blueprint** from that repository; Render will read `render.yaml` and start the Node website.
3. In the Render service's **Environment** settings, add `GEMINI_API_KEY` with your Google AI Studio key, then redeploy.

The app uses the `PORT` value supplied by Render. Keep the API key in Render's environment settings; never add it to `script.js` or commit `.env`.

The model defaults to `gemini-4-hydrogen` with `low` thinking for faster moves. Gemini does all move selection and returns a short strategic plan; the next API request includes that plan for continuity. The browser only validates and plays the returned move. The prompt asks Gemini to check forcing moves, hanging pieces, king safety, material, center control, development, and the opponent's best reply. The five-second display is a response target, not a hard timeout: actual API latency depends on Google's service and network. Free-tier quotas and model availability are controlled by Google.
