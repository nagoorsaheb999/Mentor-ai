import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  authenticateRequest,
  GEMINI_API_BASE,
  GEMINI_CHAT_MODEL,
  getGeminiApiKey,
} from '@/lib/gemini';

const chatSchema = z.object({
  systemPrompt: z.string().min(1),
  messages: z.array(
    z.object({
      role: z.enum(['user', 'assistant', 'model']),
      content: z.string(),
    })
  ),
});

export async function POST(req: NextRequest) {
  const user = authenticateRequest(req);
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const parsed = chatSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid request payload' }, { status: 400 });
    }

    const { systemPrompt, messages } = parsed.data;
    const apiKey = getGeminiApiKey();

    // Gemini requires at least one user turn in contents; for initial greeting, pass a kickoff turn.
    const contents =
      messages.length > 0
        ? messages.map((m) => ({
            role: m.role === 'assistant' || m.role === 'model' ? 'model' : 'user',
            parts: [{ text: m.content }],
          }))
        : [
            {
              role: 'user',
              parts: [{ text: 'Hello, I am ready to begin the interview.' }],
            },
          ];

    const geminiUrl = `${GEMINI_API_BASE}/models/${GEMINI_CHAT_MODEL}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`;

    const upstreamRes = await fetch(geminiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: systemPrompt }],
        },
        contents,
        generationConfig: {
          temperature: 0.7,
          maxOutputTokens: 300,
          thinkingConfig: {
            thinkingBudget: 0,
          },
        },
      }),
    });

    if (!upstreamRes.ok || !upstreamRes.body) {
      const errText = await upstreamRes.text();
      console.error('Gemini chat error:', upstreamRes.status, errText);
      return NextResponse.json(
        { error: 'Gemini chat request failed', details: errText },
        { status: upstreamRes.status || 502 }
      );
    }

    // Stream plain SSE chunks { delta } to the client for real-time transcript updates
    const encoder = new TextEncoder();
    const decoder = new TextDecoder();

    const stream = new ReadableStream({
      async start(controller) {
        const reader = upstreamRes.body!.getReader();
        let buffer = '';

        try {
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;

            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop() || '';

            for (const line of lines) {
              const trimmed = line.trim();
              if (!trimmed.startsWith('data:')) continue;
              const jsonStr = trimmed.slice(5).trim();
              if (!jsonStr || jsonStr === '[DONE]') continue;

              try {
                const parsedChunk = JSON.parse(jsonStr);
                const textDelta =
                  parsedChunk?.candidates?.[0]?.content?.parts
                    ?.map((p: { text?: string }) => p.text || '')
                    .join('') || '';
                if (textDelta) {
                  controller.enqueue(
                    encoder.encode(`data: ${JSON.stringify({ delta: textDelta })}\n\n`)
                  );
                }
              } catch {
                // Ignore partial JSON lines until next chunk
              }
            }
          }

          controller.enqueue(encoder.encode('data: [DONE]\n\n'));
          controller.close();
        } catch (err) {
          console.error('Stream read error:', err);
          controller.error(err);
        }
      },
    });

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      },
    });
  } catch (error) {
    console.error('Gemini chat route error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
