import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  authenticateRequest,
  GEMINI_API_BASE,
  GEMINI_CHAT_MODEL,
  getGeminiApiKey,
} from '@/lib/gemini';

const mockTestSchema = z.object({
  topic: z.string().min(2).max(120),
  difficulty: z.enum(['Beginner', 'Intermediate', 'Advanced']).default('Intermediate'),
  jobRole: z.string().optional(),
});

export async function POST(req: NextRequest) {
  const user = authenticateRequest(req);
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const parsed = mockTestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid mock test request' }, { status: 400 });
    }

    const { topic, difficulty, jobRole } = parsed.data;
    const apiKey = getGeminiApiKey();

    const prompt = `You are a senior technical interviewer creating a practice MCQ mock test for a student${jobRole ? ` preparing for a ${jobRole} role` : ''}.

Topic: ${topic}
Difficulty: ${difficulty}

Generate EXACTLY 20 unique, high-quality multiple-choice questions covering different subtopics within "${topic}".
Each question must have:
- "id": integer from 1 to 20
- "subtopic": short 1-3 word subtopic label
- "question": clear, concise technical question
- "options": array of EXACTLY 4 distinct answer strings (do not prefix with A/B/C/D)
- "correctIndex": integer (0, 1, 2, or 3) indicating the correct option
- "explanation": concise 1-2 sentence explanation helping the student understand why the answer is correct

Return ONLY valid JSON with this exact schema:
{
  "questions": [
    {
      "id": 1,
      "subtopic": "...",
      "question": "...",
      "options": ["...", "...", "...", "..."],
      "correctIndex": 0,
      "explanation": "..."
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
          temperature: 0.5,
          maxOutputTokens: 8192,
          responseMimeType: 'application/json',
          thinkingConfig: {
            thinkingBudget: 0,
          },
        },
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      console.error('Gemini mock-test error:', res.status, errText);
      return NextResponse.json({ error: 'Failed to generate mock test' }, { status: res.status || 502 });
    }

    const data = await res.json();
    const rawText =
      data?.candidates?.[0]?.content?.parts
        ?.map((p: { text?: string }) => p.text || '')
        .join('') || '{}';

    const cleaned = rawText.replace(/```json/gi, '').replace(/```/g, '').trim();
    const parsedJson = JSON.parse(cleaned);
    const questions = Array.isArray(parsedJson?.questions) ? parsedJson.questions.slice(0, 20) : [];

    if (questions.length === 0) {
      return NextResponse.json({ error: 'No questions generated. Please try again.' }, { status: 502 });
    }

    return NextResponse.json({ topic, difficulty, questions });
  } catch (error) {
    console.error('Mock test route error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
