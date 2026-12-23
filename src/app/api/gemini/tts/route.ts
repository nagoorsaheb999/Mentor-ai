import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  authenticateRequest,
  GEMINI_API_BASE,
  GEMINI_TTS_MODEL,
  getGeminiApiKey,
  pcmToWav,
} from '@/lib/gemini';

const ttsSchema = z.object({
  text: z.string().min(1).max(2000),
  voiceName: z.string().optional(),
});

export async function POST(req: NextRequest) {
  const user = authenticateRequest(req);
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const parsed = ttsSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid TTS payload' }, { status: 400 });
    }

    const { text, voiceName = 'Charon' } = parsed.data;
    const apiKey = getGeminiApiKey();

    const geminiUrl = `${GEMINI_API_BASE}/models/${GEMINI_TTS_MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const res = await fetch(geminiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            parts: [{ text }],
          },
        ],
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName,
              },
            },
          },
        },
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      console.error('Gemini TTS error:', res.status, errText);
      return NextResponse.json({ error: 'TTS generation failed' }, { status: res.status || 502 });
    }

    const data = await res.json();
    const inlineData = data?.candidates?.[0]?.content?.parts?.[0]?.inlineData;
    const base64Audio: string | undefined = inlineData?.data;
    const mimeType: string = inlineData?.mimeType || 'audio/L16;codec=pcm;rate=24000';

    if (!base64Audio) {
      return NextResponse.json({ error: 'No audio returned by Gemini TTS' }, { status: 502 });
    }

    const rawBuffer = Buffer.from(base64Audio, 'base64');

    // Parse sample rate if present in mimeType (e.g. "audio/L16;codec=pcm;rate=24000")
    const rateMatch = mimeType.match(/rate=(\d+)/);
    const sampleRate = rateMatch ? parseInt(rateMatch[1], 10) : 24000;

    const wavBuffer = mimeType.includes('pcm') || mimeType.includes('L16')
      ? pcmToWav(rawBuffer, sampleRate, 1, 16)
      : rawBuffer;

    return new Response(new Uint8Array(wavBuffer), {
      status: 200,
      headers: {
        'Content-Type': 'audio/wav',
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    console.error('Gemini TTS route error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
