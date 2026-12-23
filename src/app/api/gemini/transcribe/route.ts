import { NextRequest, NextResponse } from 'next/server';
import {
  authenticateRequest,
  GEMINI_API_BASE,
  GEMINI_CHAT_MODEL,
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
    const apiKey = getGeminiApiKey();

    const geminiUrl = `${GEMINI_API_BASE}/models/${GEMINI_CHAT_MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const res = await fetch(geminiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              {
                text: 'Transcribe the spoken English in this audio accurately into clean, natural, well-punctuated text. Remove filler noises (such as "uh", "um", "ah") and accidental word stutters or immediate repetitions. Return ONLY the clean transcript text with no extra commentary or labels. If there is no clear speech, return an empty string.',
              },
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
          thinkingConfig: {
            thinkingBudget: 0,
          },
        },
      }),
    });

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
