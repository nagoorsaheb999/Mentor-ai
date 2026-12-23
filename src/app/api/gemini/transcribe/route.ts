import { NextRequest, NextResponse } from 'next/server';
import {
  authenticateRequest,
  GEMINI_API_BASE,
  GEMINI_CHAT_MODEL,
  GEMINI_TRANSCRIBE_MODEL,
  getGeminiApiKey,
} from '@/lib/gemini';

export async function POST(req: NextRequest) {
  const user = authenticateRequest(req);
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const formData = await req.formData();
    const audioFile = formData.get('audio');
    if (!audioFile || !(audioFile instanceof Blob)) {
      return NextResponse.json({ error: 'Audio file is required' }, { status: 400 });
    }

    const arrayBuffer = await audioFile.arrayBuffer();
    if (arrayBuffer.byteLength === 0) {
      return NextResponse.json({ text: '' });
    }

    const base64Audio = Buffer.from(arrayBuffer).toString('base64');
    const rawMime = audioFile.type || 'audio/webm';
    const mimeType = rawMime.split(';')[0].trim() || 'audio/webm';
    const context = (formData.get('context') as string | null)?.trim() || '';
    const apiKey = getGeminiApiKey();

    const promptText = context
      ? `Transcribe ONLY clearly spoken English words from the candidate in this audio into clean, well-punctuated text. Remove filler noises ("uh", "um", "ah") and repeated stutters. If the audio contains only silence, breathing, or background noise, return an empty string "". Do NOT guess or hallucinate words. Interview context: "${context.slice(0, 250)}". Return ONLY the transcript text.`
      : 'Transcribe ONLY clearly spoken English words in this audio into clean, well-punctuated text. Remove filler noises ("uh", "um", "ah") and repeated stutters. If the audio contains only silence, breathing, or background noise, return an empty string "". Do NOT guess or hallucinate words. Return ONLY the transcript text.';

    const callModel = async (modelName: string) => {
      const url = `${GEMINI_API_BASE}/models/${modelName}:generateContent?key=${encodeURIComponent(apiKey)}`;
      return fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: promptText },
                {
                  inlineData: {
                    mimeType,
                    data: base64Audio,
                  },
                },
              ],
            },
          ],
          generationConfig: {
            temperature: 0.1,
            maxOutputTokens: 500,
            ...(modelName === GEMINI_CHAT_MODEL ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
          },
        }),
      });
    };

    let res = await callModel(GEMINI_TRANSCRIBE_MODEL);
    if (!res.ok) {
      res = await callModel(GEMINI_CHAT_MODEL);
    }

    if (!res.ok) {
      const errText = await res.text();
      console.error('Gemini transcribe error:', res.status, errText);
      return NextResponse.json({ error: 'Transcription failed', details: errText }, { status: 502 });
    }

    const data = await res.json();
    const text =
      data?.candidates?.[0]?.content?.parts
        ?.map((p: { text?: string }) => p.text || '')
        .join('')
        .trim() || '';

    return NextResponse.json({ text });
  } catch (error) {
    console.error('Gemini transcribe route error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
