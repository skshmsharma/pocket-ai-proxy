/**
 * Pocket AI Server
 *
 * A lightweight server that:
 * 1. Serves a web chat UI for Opera Mini on Nokia C2-00
 * 2. Bridges API requests to the Google Gemini API
 *
 * The chat page uses ZERO JavaScript — pure HTML forms
 * with server-side rendering, perfect for Opera Mini.
 *
 * Usage:
 *   set GEMINI_API_KEY=your_api_key_here
 *   npm start
 */

const express = require('express');
const https = require('https');
const app = express();

const PORT = process.env.PORT || 3000;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;

if (!GEMINI_API_KEY) {
    console.error('ERROR: GEMINI_API_KEY environment variable is required.');
    console.error('Get a free key at: https://aistudio.google.com/apikey');
    process.exit(1);
}

// Parse both URL-encoded and JSON bodies
app.use(express.urlencoded({ extended: true, limit: '50kb' }));
app.use(express.json());

// ============================================================
// WEB CHAT UI (for Opera Mini on Nokia C2-00)
// ============================================================

/**
 * GET / — Serve the chat page
 */
app.get('/', (req, res) => {
    res.type('html').send(renderPage([], null));
});

/**
 * POST /chat — Handle chat form submission
 */
app.post('/chat', async (req, res) => {
    const question = (req.body.question || '').trim();
    let history = [];

    // Parse existing conversation history
    try {
        if (req.body.history) {
            history = JSON.parse(req.body.history);
        }
    } catch (e) {
        history = [];
    }

    if (!question) {
        return res.type('html').send(renderPage(history, 'Please type a question.'));
    }

    // Add user message to history
    history.push({ role: 'user', text: question });

    console.log(`[${new Date().toLocaleTimeString()}] Web Chat: ${question}`);

    try {
        const answer = await callGeminiWithHistory(history);
        history.push({ role: 'ai', text: answer });
        console.log(`[${new Date().toLocaleTimeString()}] AI Reply: ${answer.substring(0, 80)}...`);
        res.type('html').send(renderPage(history, null));
    } catch (err) {
        console.error('Gemini API error:', err.message);
        // Remove the user message we just added since we failed
        history.pop();
        res.type('html').send(renderPage(history, 'AI is temporarily unavailable. Please try again.'));
    }
});

/**
 * POST /clear — Clear conversation and start fresh
 */
app.post('/clear', (req, res) => {
    res.type('html').send(renderPage([], null));
});

/**
 * Render the chat page HTML.
 * Zero JavaScript. Works in Opera Mini.
 */
function renderPage(messages, error) {
    // Keep only last 6 messages (3 exchanges) to keep page small for GPRS
    const recentMessages = messages.slice(-6);
    // But pass full history (up to 10) for AI context
    const historyForAI = messages.slice(-10);

    let messagesHtml = '';

    if (recentMessages.length === 0) {
        messagesHtml = `
            <div style="text-align:center;color:#888;padding:20px 5px;font-size:13px;">
                Hello! I'm your AI assistant.<br>
                Type a question below to start.
            </div>`;
    } else {
        for (const msg of recentMessages) {
            if (msg.role === 'user') {
                messagesHtml += `
                    <div style="background:#1a3a5c;color:#e0e0e0;padding:6px 8px;margin:4px 0;border-radius:4px;font-size:13px;">
                        <b>You:</b> ${escapeHtml(msg.text)}
                    </div>`;
            } else {
                messagesHtml += `
                    <div style="background:#1a1a2e;color:#c8e6ff;padding:6px 8px;margin:4px 0;border-radius:4px;font-size:13px;border-left:3px solid #4a9eff;">
                        <b>AI:</b> ${escapeHtml(msg.text)}
                    </div>`;
            }
        }
    }

    let errorHtml = '';
    if (error) {
        errorHtml = `
            <div style="background:#5c1a1a;color:#ffaaaa;padding:6px 8px;margin:4px 0;border-radius:4px;font-size:12px;">
                ${escapeHtml(error)}
            </div>`;
    }

    const historyJson = escapeHtml(JSON.stringify(historyForAI));

    return `<!DOCTYPE html>
<html>
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>Pocket AI</title>
</head>
<body style="margin:0;padding:0;background:#0d1117;color:#e0e0e0;font-family:Arial,sans-serif;font-size:14px;">

<div style="background:#161b22;padding:8px 10px;text-align:center;border-bottom:2px solid #4a9eff;">
    <b style="color:#4a9eff;font-size:16px;">&#9733; Pocket AI</b>
</div>

<div style="padding:6px 8px;max-height:none;">
${messagesHtml}
${errorHtml}
</div>

<div style="background:#161b22;padding:8px;border-top:1px solid #333;">
    <form method="POST" action="/chat">
        <input type="hidden" name="history" value="${historyJson}">
        <input type="text" name="question" placeholder="Ask me anything..."
            style="width:100%;padding:8px;font-size:14px;background:#0d1117;color:#e0e0e0;border:1px solid #4a9eff;border-radius:4px;box-sizing:border-box;margin-bottom:6px;"
            autocomplete="off">
        <div style="display:flex;gap:6px;">
            <button type="submit"
                style="flex:1;padding:8px;font-size:14px;background:#4a9eff;color:#fff;border:none;border-radius:4px;font-weight:bold;cursor:pointer;">
                Send
            </button>
        </div>
    </form>
    ${messages.length > 0 ? `
    <form method="POST" action="/clear" style="margin-top:6px;">
        <button type="submit"
            style="width:100%;padding:6px;font-size:12px;background:#333;color:#aaa;border:none;border-radius:4px;cursor:pointer;">
            New Chat
        </button>
    </form>` : ''}
</div>

</body>
</html>`;
}

/**
 * Escape HTML characters to prevent XSS
 */
function escapeHtml(text) {
    return String(text)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

// ============================================================
// API ENDPOINT (backward compatible with MIDlet)
// ============================================================

/**
 * POST /ask
 * Body: { question: "..." } or question=...
 * Returns plain text response from Gemini.
 */
app.post('/ask', async (req, res) => {
    const question = req.body.question;

    if (!question || question.trim().length === 0) {
        return res.status(400).send('Please provide a question.');
    }

    console.log(`[${new Date().toLocaleTimeString()}] API Question: ${question}`);

    try {
        const answer = await callGemini(question.trim());
        console.log(`[${new Date().toLocaleTimeString()}] API Answer: ${answer.substring(0, 80)}...`);
        res.type('text/plain').send(answer);
    } catch (err) {
        console.error('Gemini API error:', err.message);
        res.status(500).send('AI is temporarily unavailable. Please try again.');
    }
});

/**
 * GET /health — Simple health check endpoint.
 */
app.get('/health', (req, res) => {
    res.send('Pocket AI is running!');
});

// ============================================================
// GEMINI API INTEGRATION
// ============================================================

/**
 * Call Gemini with full conversation history for context.
 */
function callGeminiWithHistory(messages) {
    // Build the conversation context
    let contextParts = messages.map(m => {
        return m.role === 'user' ? `User: ${m.text}` : `AI: ${m.text}`;
    }).join('\n');

    const prompt = `You are Pocket AI, a helpful assistant accessed via Opera Mini on a Nokia C2-00 feature phone. Keep responses concise (under 150 words) since the user has a very small screen and slow GPRS connection. Be friendly, clear, and direct.\n\nConversation:\n${contextParts}\n\nAI:`;

    return callGeminiRaw(prompt);
}

/**
 * Call Gemini with a single prompt (for /ask endpoint).
 */
function callGemini(prompt) {
    const fullPrompt = `You are a helpful AI assistant running on a Nokia C2-00 feature phone. Keep your responses concise (under 200 words) since the screen is very small (128x160 pixels). Be friendly and helpful.\n\nUser: ${prompt}`;
    return callGeminiRaw(fullPrompt);
}

/**
 * Raw Gemini API call — shared by both chat and API endpoints.
 */
function callGeminiRaw(prompt) {
    return new Promise((resolve, reject) => {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${GEMINI_API_KEY}`;

        const payload = JSON.stringify({
            contents: [{
                parts: [{ text: prompt }]
            }],
            generationConfig: {
                maxOutputTokens: 256,
                temperature: 0.7
            }
        });

        const urlObj = new URL(url);
        const options = {
            hostname: urlObj.hostname,
            path: urlObj.pathname + urlObj.search,
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(payload)
            }
        };

        const req = https.request(options, (res) => {
            let data = '';
            res.on('data', chunk => data += chunk);
            res.on('end', () => {
                try {
                    const json = JSON.parse(data);
                    if (json.candidates && json.candidates[0] &&
                        json.candidates[0].content && json.candidates[0].content.parts) {
                        const text = json.candidates[0].content.parts[0].text;
                        resolve(text || 'No response from AI.');
                    } else if (json.error) {
                        reject(new Error(json.error.message || 'API error'));
                    } else {
                        resolve('No response from AI.');
                    }
                } catch (e) {
                    reject(new Error('Failed to parse API response'));
                }
            });
        });

        req.on('error', reject);
        req.write(payload);
        req.end();
    });
}

// ============================================================
// START SERVER
// ============================================================

app.listen(PORT, '0.0.0.0', () => {
    console.log(`\n  Pocket AI Server`);
    console.log(`  ================`);
    console.log(`  Listening on http://0.0.0.0:${PORT}`);
    console.log(`  Gemini API key: ${GEMINI_API_KEY.substring(0, 8)}...`);
    console.log(`\n  Web Chat:  http://localhost:${PORT}/`);
    console.log(`  API:       POST http://localhost:${PORT}/ask`);
    console.log(`  Health:    GET  http://localhost:${PORT}/health\n`);
});
