import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  authenticateRequest,
  GEMINI_API_BASE,
  GEMINI_CHAT_MODEL,
  getGeminiApiKey,
} from '@/lib/gemini';

const feedbackReqSchema = z.object({
  transcriptText: z.string().min(1),
  interviewType: z.string(),
  jobRole: z.string(),
});

export async function POST(req: NextRequest) {
  const user = authenticateRequest(req);
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const parsed = feedbackReqSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid feedback request' }, { status: 400 });
    }

    const { transcriptText, interviewType, jobRole } = parsed.data;
    const apiKey = getGeminiApiKey();

    const prompt = `You are an expert technical and behavioral interview evaluator.
Evaluate the following ${interviewType} interview transcript for a ${jobRole} candidate.

TRANSCRIPT:
${transcriptText}

Return a valid JSON object with this EXACT schema (scores must be integers from 0 to 100):
{
  "overallScore": <number 0-100>,
  "communicationScore": <number 0-100>,
  "technicalScore": <number 0-100>,
  "problemSolvingScore": <number 0-100>,
  "confidenceScore": <number 0-100>,
  "strengths": ["<strength 1>", "<strength 2>", "<strength 3>"],
  "weaknesses": ["<weakness 1>", "<weakness 2>"],
  "recommendations": ["<recommendation 1>", "<recommendation 2>", "<recommendation 3>"],
  "questionBreakdown": [
    {
      "question": "<interviewer question>",
      "answer": "<summary of candidate answer>",
      "score": <number 0-100>,
      "feedback": "<specific constructive feedback>"
    }
  ]
}`;

    const geminiUrl = `${GEMINI_API_BASE}/models/${GEMINI_CHAT_MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const res = await fetch(geminiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.3,
          responseMimeType: 'application/json',
        },
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      console.error('Gemini feedback error:', res.status, errText);
      return NextResponse.json({ error: 'Feedback generation failed' }, { status: res.status || 502 });
    }

    const data = await res.json();
    const rawText =
      data?.candidates?.[0]?.content?.parts
        ?.map((p: { text?: string }) => p.text || '')
        .join('') || '{}';

    const cleaned = rawText.replace(/```json/gi, '').replace(/```/g, '').trim();
    const feedback = JSON.parse(cleaned);

    return NextResponse.json({ feedback });
  } catch (error) {
    console.error('Gemini feedback route error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
