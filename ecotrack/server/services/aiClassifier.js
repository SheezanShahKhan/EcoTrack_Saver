import { httpError } from '../utils/helpers.js';
export const CATEGORIES = ['Plastic', 'Paper', 'Metal', 'Glass', 'Organic', 'E-waste', 'Mixed Waste'];
const KEYWORDS = {
  Plastic: ['plastic', 'bottle', 'bag', 'jug', 'packet', 'container', 'bucket', 'cup'],
  Paper: ['paper', 'carton', 'cardboard', 'envelope', 'newspaper', 'book', 'tissue', 'box'],
  Metal: ['can', 'tin', 'metal', 'aluminum', 'steel', 'nail', 'screw'],
  Glass: ['glass', 'jar', 'goblet', 'vase', 'beer bottle', 'wine'],
  Organic: ['banana', 'apple', 'orange', 'fruit', 'vegetable', 'food', 'leaf', 'compost', 'broccoli', 'lemon', 'pineapple', 'strawberry', 'mushroom'],
  'E-waste': ['computer', 'laptop', 'phone', 'keyboard', 'mouse', 'monitor', 'television', 'screen', 'cable', 'battery', 'remote', 'printer', 'radio', 'modem'],
};

export const aiStatus = () => ({
  provider: process.env.AI_PROVIDER === 'http' && process.env.AI_API_URL ? 'http' : 'demo',
  configured: process.env.AI_PROVIDER === 'http' && !!process.env.AI_API_URL,
});

export function demoResult() {
  const category = CATEGORIES[Math.floor(Math.random() * CATEGORIES.length)];
  return { category, confidence: null, mode: 'demo', notice: 'DEMO MODE: sample result, not a real AI prediction. Please choose the correct category yourself.' };
}

export async function classifyImage(file, { allowDemo = false } = {}) {
  const { configured } = aiStatus();
  if (!configured) {
    if (process.env.AI_PROVIDER === 'http') throw httpError(503, 'AI_API_URL is not set');
    return demoResult();
  }
  let labels;
  try {
    const r = await fetch(process.env.AI_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': file.mimetype, ...(process.env.AI_API_KEY ? { Authorization: `Bearer ${process.env.AI_API_KEY}` } : {}) },
      body: file.buffer, signal: AbortSignal.timeout(20000),
    });
    if (!r.ok) throw new Error(`AI service responded ${r.status}`);
    labels = await r.json();
    if (!Array.isArray(labels)) throw new Error('Unexpected AI response shape');
  } catch (e) {
    if (allowDemo) return { ...demoResult(), fallbackReason: e.message };
    const err = httpError(502, `AI service unavailable (${e.message}). You can retry or use demo mode.`);
    err.demoAvailable = true; throw err;
  }
  labels.sort((a, b) => b.score - a.score);
  for (const { label, score } of labels) {
    const l = String(label).toLowerCase();
    const cat = Object.keys(KEYWORDS).find((c) => KEYWORDS[c].some((k) => l.includes(k)));
    if (cat) return { category: cat, confidence: score, mode: 'live', rawLabel: label };
  }
  return { category: 'Mixed Waste', confidence: null, mode: 'live', notice: 'The model labels did not match a waste category.' };
}
