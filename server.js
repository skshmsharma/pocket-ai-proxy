/**
 * Pocket AI Proxy Server
 *
 * A lightweight HTTP server that bridges the Nokia C2-00 MIDlet
 * to the Google Gemini API. The phone sends plain HTTP requests,
 * this proxy forwards them to the HTTPS Gemini endpoint.
 *
 * Usage:
 *   set GEMINI_API_KEY=your_api_key_here
 *   npm start
 *
 * The server listens on port 3000 (or PORT env var).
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
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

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

    console.log(`[${new Date().toLocaleTimeString()}] Question: ${question}`);

    try {
        const answer = await callGemini(question.trim());
        console.log(`[${new Date().toLocaleTimeString()}] Answer: ${answer.substring(0, 80)}...`);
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
    res.send('Pocket AI Proxy is running!');
});

/**
 * Call the Gemini API and return the text response.
 */
function callGemini(prompt) {
    return new Promise((resolve, reject) => {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${GEMINI_API_KEY}`;

        const payload = JSON.stringify({
            contents: [{
                parts: [{
                    text: `You are a helpful AI assistant running on a Nokia C2-00 feature phone. Keep your responses concise (under 200 words) since the screen is very small (128x160 pixels). Be friendly and helpful.\n\nUser: ${prompt}`
                }]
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

app.listen(PORT, '0.0.0.0', () => {
    console.log(`\n  Pocket AI Proxy Server`);
    console.log(`  =====================`);
    console.log(`  Listening on http://0.0.0.0:${PORT}`);
    console.log(`  Gemini API key: ${GEMINI_API_KEY.substring(0, 8)}...`);
    console.log(`\n  Configure your Nokia C2-00 MIDlet with:`);
    console.log(`  Server URL → http://<your-ip>:${PORT}`);
    console.log(`\n  Endpoints:`);
    console.log(`    POST /ask     — Send a question`);
    console.log(`    GET  /health  — Health check\n`);
});
