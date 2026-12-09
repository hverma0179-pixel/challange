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

The model defaults to `gemini-3.8-flash` with `high` thinking. You can change `GEMINI_MODEL` in Render's environment settings if needed. Gemini is a general model, so high thinking does not guarantee grandmaster chess strength. Free-tier quotas and model availability are controlled by Google.
